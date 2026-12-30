const api = require('../../lib/api');
const permissions = require('../../lib/permissions');
const geo = require('../../lib/geo');
const markerStyle = require('./marker-style');
const pointModel = require('./point-model');
const filters = require('./filters');
const markerIcons = require('./marker-icons');
const foregroundLocation = require('./foreground-location');

const SEARCH_FOCUS_SCALE = 15;
const ERROR_DURATION_MS = 4200;
const MARKER_REFRESH_DELAY_MS = 60;
const LOCATION_MARKER_ID = 0; // 业务点位从 1 编号。

function locationErrorMessage(error) {
  const message = String(error && (error.errMsg || error.message) || '');
  const code = error && error.errno;
  if (code === 112 || /not declared.*privacy|privacy.*banned/i.test(message)) {
    return '小程序尚未开通前台定位，请联系管理员';
  }
  if (code === 104 || /privacy|隐私/i.test(message)) {
    return '未同意小程序隐私保护指引，无法定位';
  }
  if (code === 103 || /auth|denied|deny|permission|拒绝|授权|权限/i.test(message)) {
    return '请在微信小程序设置中允许位置信息，并检查系统定位权限';
  }
  return '无法获取当前位置，请检查系统定位是否开启';
}

function hideKeyboard() {
  if (typeof wx !== 'undefined' && wx && typeof wx.hideKeyboard === 'function') {
    try { wx.hideKeyboard(); } catch (error) { /* 忽略键盘未打开 */ }
  }
}

function statusCodeOf(error) {
  if (!error) return 0;
  const code = error.statusCode || error.status ||
    (error.response && (error.response.statusCode || error.response.status));
  return Number(code) || 0;
}

function extractPointList(payload) {
  if (Array.isArray(payload)) return payload;
  if (payload && Array.isArray(payload.points)) return payload.points;
  if (payload && Array.isArray(payload.data)) return payload.data;
  if (payload && payload.data && Array.isArray(payload.data.points)) return payload.data.points;
  return [];
}

function canUseMode(mode) {
  try {
    if (permissions && typeof permissions.canUseMode === 'function') {
      return !!permissions.canUseMode(mode);
    }
  } catch (error) {
    return false;
  }
  return false;
}

function canUseAcceptanceMode() {
  return canUseMode('acceptance');
}

function canUseConstructionMode() {
  return canUseMode('construction');
}

function canPerform(mode, action) {
  try {
    if (permissions && typeof permissions.can === 'function') {
      return !!permissions.can(mode, action);
    }
  } catch (error) {
    return false;
  }
  return false;
}

function canCreatePoint(mode) {
  if (!canPerform(mode, 'create')) return false;
  // iOS RoleCapabilities.canCreate 还要求关键字段可写；没有字段接口时按 can() 处理。
  if (!permissions || typeof permissions.writableFields !== 'function') return true;
  let fields = [];
  try {
    fields = permissions.writableFields(mode, 'create');
  } catch (error) {
    return false;
  }
  if (!Array.isArray(fields)) return false;
  const required = ['name', 'lng', 'lat'];
  if (mode === 'construction') required.push('color');
  return required.every(function (field) { return fields.indexOf(field) >= 0; });
}

Page({
  data: {
    view: 'map',
    mode: 'construction',
    modes: [{ key: 'construction', label: '施工' }],
    showAcceptance: false,
    canCreate: false,
    searchText: '',
    searchPlaceholder: '搜索点位、上报人或状态',
    searchResults: [],
    filterOpen: false,
    filterSections: [],
    activeFilterCount: 0,
    markers: [],
    latitude: geo.DEFAULT_CENTER.lat,
    longitude: geo.DEFAULT_CENTER.lng,
    scale: geo.DEFAULT_SCALE,
    locationActive: false,
    isLoading: false,
    isRefreshing: false,
    hasLoaded: false,
    listRows: [],
    emptyTitle: '暂无点位',
    errorMessage: ''
  },

  onLoad: function () {
    this._destroyed = false;
    this._pageVisible = false;
    this._points = [];
    this._visiblePoints = [];
    this._filterState = filters.emptySelection();
    this._statuses = pointModel.normalizeStatuses(null);
    this._settings = {
      colors: {},
      rules: [],
      display: pointModel.normalizeMapDisplay(null),
      batches: []
    };
    this._modes = [{ key: 'construction', label: '施工' }];
    this._canAcceptance = false;
    this._canConstruction = false;
    this._user = {};
    this._markerPointIds = [];
    this._markerTimer = null;
    this._errorTimer = null;
    this._refreshGeneration = 0;
    this._hasShown = false;
    this._initialRefreshStarted = false;
    this._hasUserMovedMap = false;
    this._viewportRegion = null;
    this._viewportRegionName = null;
    this._appliedDefaultZoom = null;
    this._labelsVisible = true;

    this._markerCache = new markerIcons.MarkerIconCache({
      onUpdate: this.scheduleMarkerRefresh.bind(this)
    });

    if (!this.ensureSession()) return;

    const preferredMode = this.resolveInitialMode();
    const mode = this.readConfig(preferredMode);
    filters.ensureFilterOwner(this._user && this._user.id);
    this._filterState = filters.loadFilters(mode);

    this.setData({
      mode: mode,
      modes: this._modes,
      showAcceptance: this._canAcceptance,
      canCreate: canCreatePoint(mode),
      activeFilterCount: filters.activeFilterCount(this._filterState)
    });

    this.applyInitialViewport();
    this.applyPoints(mode);
    this.refresh();
    this._initialRefreshStarted = true;
  },

  onReady: function () {
    if (typeof wx !== 'undefined' && wx && typeof wx.createMapContext === 'function') {
      try {
        this._mapContext = wx.createMapContext('point-map', this);
      } catch (error) {
        this._mapContext = null;
      }
    }
  },

  recenterMap: function (latitude, longitude) {
    // moveToLocation 也需要位置授权，仅在主动开启定位并收到首个结果时用它。
    // https://developers.weixin.qq.com/miniprogram/dev/api/media/map/MapContext.moveToLocation.html
    if (!this._locationRun || !this._mapContext || typeof this._mapContext.moveToLocation !== 'function') return;
    try {
      this._mapContext.moveToLocation({ latitude: latitude, longitude: longitude });
    } catch (error) {
      // 旧基础库不支持指定坐标时依赖 latitude/longitude 数据绑定。
    }
  },

  onShow: function () {
    if (!this.ensureSession()) return;
    this._pageVisible = true;

    const app = getApp();
    const globalData = app && app.globalData ? app.globalData : {};
    const preferredMode = pointModel.normalizeMode(globalData.mode) || this.data.mode;
    const mode = this.readConfig(preferredMode);
    const filterOwnerChanged = filters.ensureFilterOwner(this._user && this._user.id);
    const needsInitialState = !this._initialRefreshStarted;
    if (mode !== this.data.mode || filterOwnerChanged) this.stopLocationTracking();
    if (mode !== this.data.mode || filterOwnerChanged || needsInitialState) {
      // 设置页/其它入口切换了模式或账号：按新模式恢复各自持久化的筛选。
      this._filterState = filters.loadFilters(mode);
    }

    const regionName = this.userRegionName();
    const defaultZoom = this._settings.display.default_zoom;
    const shouldReapplyRegion = regionName !== this._viewportRegionName;
    const shouldReapplyZoom = !this._hasUserMovedMap && defaultZoom !== this._appliedDefaultZoom;

    this.setData({
      mode: mode,
      modes: this._modes,
      showAcceptance: this._canAcceptance,
      canCreate: canCreatePoint(mode),
      activeFilterCount: filters.activeFilterCount(this._filterState)
    });

    if (shouldReapplyRegion || shouldReapplyZoom) {
      this.applyInitialViewport();
    }

    // 重新读取 bootstrap 后，状态文案/图标配置可能变化，刷新现有行。
    this.applyPoints(mode);
    this.consumeFocusPoint();

    if (this._hasShown || !this._initialRefreshStarted) {
      // 从详情/表单返回时刷新，保证新增、编辑、删除后立即可见。
      this.refresh();
    }
    this._hasShown = true;
  },

  onHide: function () {
    this._pageVisible = false;
    this.stopLocationTracking();
  },

  onUnload: function () {
    this._destroyed = true;
    this._pageVisible = false;
    this.stopLocationTracking();
    if (this._markerTimer) {
      clearTimeout(this._markerTimer);
      this._markerTimer = null;
    }
    if (this._errorTimer) {
      clearTimeout(this._errorTimer);
      this._errorTimer = null;
    }
    if (this._markerCache) this._markerCache.clear();
  },

  ensureSession: function () {
    const app = getApp();
    if (!app) return false;
    if (typeof app.requireSession === 'function') {
      try {
        return app.requireSession() !== false;
      } catch (error) {
        return false;
      }
    }
    return true;
  },

  resolveInitialMode: function () {
    const app = getApp();
    const globalData = app && app.globalData ? app.globalData : {};
    // 用户上次选择的模式优先，其次 app 全局默认（构造默认值），最后施工。
    const storedMode = pointModel.normalizeMode(filters.loadStoredMode(''));
    if (storedMode) return storedMode;
    const appMode = pointModel.normalizeMode(globalData.mode);
    return appMode || 'construction';
  },

  readConfig: function (preferredMode) {
    const app = getApp();
    const globalData = app && app.globalData ? app.globalData : {};
    const bootstrap = globalData.bootstrap || null;
    const settings = bootstrap && bootstrap.settings ? bootstrap.settings : {};

    this._statuses = pointModel.normalizeStatuses(bootstrap && bootstrap.statuses);
    this._settings = {
      colors: settings.marker_colors || settings.markerColors || {},
      rules: Array.isArray(settings.marker_rules)
        ? settings.marker_rules
        : (Array.isArray(settings.markerRules) ? settings.markerRules : []),
      display: pointModel.normalizeMapDisplay(settings.map_display || settings.mapDisplay),
      batches: pointModel.normalizeStringList(settings.batches)
    };
    this._canAcceptance = canUseAcceptanceMode();
    this._canConstruction = canUseConstructionMode();
    this._user = globalData.user || {};

    const requested = pointModel.normalizeMode(preferredMode) || 'construction';
    let mode = requested;
    if (mode === 'acceptance' && !this._canAcceptance) {
      mode = this._canConstruction ? 'construction' : 'acceptance';
    } else if (mode === 'construction' && !this._canConstruction) {
      mode = this._canAcceptance ? 'acceptance' : 'construction';
    }

    this._modes = [];
    if (this._canConstruction) this._modes.push({ key: 'construction', label: '施工' });
    if (this._canAcceptance) this._modes.push({ key: 'acceptance', label: '验收' });
    // 权限尚未加载时仍渲染施工入口，服务器会做最终边界校验。
    if (this._modes.length === 0) {
      this._modes.push({ key: 'construction', label: '施工' });
      mode = 'construction';
    }

    if (globalData.mode !== mode) {
      globalData.mode = mode;
    }
    // 与 app.js 的 MODE_KEY 对齐，冷启动恢复上次施工/验收模式。
    filters.persistMode(mode);
    return mode;
  },

  userRegionName: function () {
    const user = this._user || {};
    const value = user.default_region !== undefined ? user.default_region : user.defaultRegion;
    return String(value === undefined || value === null ? '' : value).trim();
  },

  applyInitialViewport: function () {
    const app = getApp();
    const globalData = app && app.globalData ? app.globalData : {};
    const regionName = this.userRegionName();
    const display = this._settings && this._settings.display
      ? this._settings.display
      : pointModel.normalizeMapDisplay(null);

    const viewport = geo.resolveInitialViewport(regionName, display.default_zoom, {
      regionCenters: globalData.regionCenters,
      regionCatalog: globalData.regionConfig || globalData.regions,
      resolveRegionCenter: typeof globalData.getRegionCenter === 'function'
        ? function (name) { return globalData.getRegionCenter(name); }
        : null
    });

    this._viewportRegionName = regionName;
    this._appliedDefaultZoom = viewport.scale;
    this._viewportRegion = geo.regionForViewport(viewport.latitude, viewport.longitude, viewport.scale);
    this._labelsVisible = this.shouldShowLabels(viewport.scale);

    this.setData({
      latitude: viewport.latitude,
      longitude: viewport.longitude,
      scale: viewport.scale
    });
  },

  shouldShowLabels: function (scale) {
    const display = this._settings && this._settings.display
      ? this._settings.display
      : pointModel.normalizeMapDisplay(null);
    if (display.always_show_labels) return true;
    return Number(scale) > Number(display.label_hide_zoom_threshold);
  },

  shouldCull: function () {
    const display = this._settings && this._settings.display
      ? this._settings.display
      : pointModel.normalizeMapDisplay(null);
    const threshold = Number(display.viewport_culling_threshold);
    return isFinite(threshold) && this._visiblePoints.length > threshold;
  },

  refresh: function () {
    const self = this;
    const mode = this.data.mode;
    this._refreshGeneration += 1;
    const generation = this._refreshGeneration;
    const path = '/api/points?' + filters.buildQuery(this._filterState, mode);

    this.setData({ isLoading: true });

    return Promise.resolve()
      .then(function () {
        return api.request(path, { method: 'GET', auth: true });
      })
      .then(function (payload) {
        if (self._destroyed || generation !== self._refreshGeneration || mode !== self.data.mode) return;
        const list = extractPointList(payload);
        self._points = list.map(pointModel.normalizePoint).filter(pointModel.isMappable);
        self.applyPoints(mode);
        self.setData({ isLoading: false, hasLoaded: true, errorMessage: '' });
      })
      .catch(function (error) {
        if (self._destroyed || generation !== self._refreshGeneration || mode !== self.data.mode) return;
        self.setData({ isLoading: false });
        if (statusCodeOf(error) === 401) {
          self.stopLocationTracking();
          self.showError('登录已过期，请重新登录');
          const app = getApp();
          if (app && typeof app.handleSessionExpired === 'function') {
            app.handleSessionExpired();
          }
          return;
        }
        const message = error && (error.message || error.errMsg || error.error);
        self.showError(message || '点位加载失败');
      });
  },

  applyPoints: function (mode) {
    const activeMode = pointModel.normalizeMode(mode) || this.data.mode;
    const searchText = this.data.searchText;
    const statuses = this._statuses || pointModel.normalizeStatuses(null);
    const colors = this._settings && this._settings.colors ? this._settings.colors : {};
    const rules = this._settings && this._settings.rules ? this._settings.rules : [];

    const visible = pointModel.filterPoints(this._points, searchText, activeMode, statuses);
    this._visiblePoints = visible;

    // 地图模式不需要列表行，避免每次搜索输入都 setData 一份隐藏列表。
    const rows = this.data.view === 'list'
      ? visible.map(function (point) {
        return pointModel.toListRow(point, activeMode, statuses, colors, rules);
      })
      : [];

    let results = [];
    if (this.data.view === 'map' && searchText) {
      results = pointModel.searchResults(this._points, searchText, activeMode, statuses, 50)
        .map(function (point) {
          return pointModel.toSearchResult(point, activeMode, statuses);
        });
    }

    this.setData({
      listRows: rows,
      searchResults: results,
      emptyTitle: String(searchText || '').trim() ? '没有匹配的点位' : '暂无点位'
    });
    this.scheduleMarkerRefresh();
  },

  scheduleMarkerRefresh: function () {
    if (this._destroyed || this.data.view !== 'map') return;
    if (this._markerTimer) clearTimeout(this._markerTimer);
    const self = this;
    this._markerTimer = setTimeout(function () {
      self._markerTimer = null;
      if (!self._destroyed) self.rebuildMarkers();
    }, MARKER_REFRESH_DELAY_MS);
  },

  rebuildMarkers: function () {
    if (this._destroyed) return;
    const points = geo.filterPointsInViewport(
      this._visiblePoints || [],
      this._viewportRegion,
      this._settings && this._settings.display
    );
    const colors = this._settings && this._settings.colors ? this._settings.colors : {};
    const rules = this._settings && this._settings.rules ? this._settings.rules : [];
    const mode = this.data.mode;
    const showLabels = this.shouldShowLabels(this.data.scale);
    const markerPointIds = [];
    const markers = [];
    const self = this;

    points.forEach(function (point) {
      const coordinate = geo.wgs84ToGcj02(point.lng, point.lat);
      if (!isFinite(coordinate.lat) || !isFinite(coordinate.lng)) return;

      const key = markerStyle.markerKey(point, mode, rules);
      const style = markerStyle.resolveMarkerStyle(key, colors);
      const markerId = markerPointIds.length + 1;
      markerPointIds.push(point.id);

      const marker = {
        id: markerId,
        latitude: coordinate.lat,
        longitude: coordinate.lng,
        iconPath: self._markerCache.get(style, key),
        width: markerIcons.MARKER_WIDTH,
        height: markerIcons.MARKER_HEIGHT,
        anchor: { x: 0.5, y: 1 },
        zIndex: 1,
        'aria-label': point.name
      };

      if (showLabels) {
        marker.label = {
          content: point.name,
          color: '#1C1C1E',
          fontSize: 11,
          bgColor: '#FFFFFF',
          borderRadius: 9,
          padding: 4,
          anchorX: 0.5,
          anchorY: 0,
          textAlign: 'center'
        };
      }
      markers.push(marker);
    });

    if (this._locationMarker) markers.push(this._locationMarker);
    this._markerPointIds = markerPointIds;
    this.setData({ markers: markers });
  },

  onMapTap: function () {
    hideKeyboard();
  },

  onRegionChange: function (event) {
    const detail = event && event.detail ? event.detail : {};
    const phase = detail.type || (event && (event.type === 'begin' || event.type === 'end') ? event.type : '');
    if (phase && phase !== 'end') return;

    if (detail.causedBy === 'drag' || detail.causedBy === 'scale' || detail.causedBy === 'gesture') {
      this._hasUserMovedMap = true;
    }

    let nextScale = this.data.scale;
    if (isFinite(Number(detail.scale))) {
      nextScale = geo.normalizeScale(detail.scale, this.data.scale);
    } else if (detail.region) {
      nextScale = geo.scaleFromRegion(detail.region);
    }

    const region = geo.normalizeRegion(detail.region);
    if (region) this._viewportRegion = region;

    const labelsVisible = this.shouldShowLabels(nextScale);
    const labelVisibilityChanged = labelsVisible !== this._labelsVisible;
    this._labelsVisible = labelsVisible;

    if (nextScale !== this.data.scale) {
      this.setData({ scale: nextScale });
    }

    if (labelVisibilityChanged || (region && this.shouldCull())) {
      this.scheduleMarkerRefresh();
    }
  },

  switchTab: function (event) {
    const view = event.currentTarget.dataset.view;
    if (view !== 'map' && view !== 'list') return;
    if (view === this.data.view) return;
    if (view === 'list') this.stopLocationTracking();
    hideKeyboard();
    this.setData({
      view: view,
      searchPlaceholder: view === 'map' ? '搜索点位、上报人或状态' : '名称、上报人、备注或状态'
    });
    this.applyPoints(this.data.mode);
    if (view === 'map') this.scheduleMarkerRefresh();
  },

  onSearchInput: function (event) {
    const text = event && event.detail ? (event.detail.value || '') : '';
    this.setData({ searchText: text });
    this.applyPoints(this.data.mode);
  },

  onSearchConfirm: function () {
    hideKeyboard();
    if (this.data.view === 'map' && this.data.searchResults.length > 0) {
      this.focusPointById(this.data.searchResults[0].id);
    }
  },

  clearSearch: function () {
    this.setData({ searchText: '' });
    this.applyPoints(this.data.mode);
  },

  focusPointById: function (pointId) {
    let point = null;
    for (let index = 0; index < this._points.length; index += 1) {
      if (this._points[index].id === pointId) {
        point = this._points[index];
        break;
      }
    }
    if (!point) return;

    const coordinate = geo.wgs84ToGcj02(point.lng, point.lat);
    if (!isFinite(coordinate.lat) || !isFinite(coordinate.lng)) return;

    this.setData({
      view: 'map',
      searchText: '',
      searchResults: [],
      latitude: coordinate.lat,
      longitude: coordinate.lng,
      scale: SEARCH_FOCUS_SCALE
    });
    this._viewportRegion = geo.regionForViewport(coordinate.lat, coordinate.lng, SEARCH_FOCUS_SCALE);
    this._labelsVisible = this.shouldShowLabels(SEARCH_FOCUS_SCALE);
    this.applyPoints(this.data.mode);
  },

  onSearchResultTap: function (event) {
    hideKeyboard();
    this.focusPointById(String(event.currentTarget.dataset.id || ''));
  },

  changeMode: function (event) {
    const mode = event.currentTarget.dataset.mode;
    if (mode !== 'acceptance' && mode !== 'construction') return;
    if (mode === this.data.mode) return;
    if (mode === 'acceptance' && !this._canAcceptance) return;
    if (mode === 'construction' && !this._canConstruction) return;
    this.stopLocationTracking();
    hideKeyboard();

    // 与 iOS PointsStore 一致：切走前保存当前模式筛选，切入后恢复该模式筛选。
    filters.persistFilters(this.data.mode, this._filterState);
    filters.persistMode(mode);
    this._filterState = filters.loadFilters(mode);

    const app = getApp();
    if (app && app.globalData) app.globalData.mode = mode;

    this.setData({
      mode: mode,
      canCreate: canCreatePoint(mode),
      activeFilterCount: filters.activeFilterCount(this._filterState),
      filterSections: []
    });
    this.applyPoints(mode);
    this.refresh();
  },

  openFilters: function () {
    hideKeyboard();
    this.setData({
      filterOpen: true,
      filterSections: filters.buildSections(
        this.data.mode,
        this._statuses,
        this._settings.batches,
        this._filterState
      )
    });
  },

  closeFilters: function () {
    this.setData({ filterOpen: false });
  },

  onFilterToggle: function (event) {
    const sectionKey = event.currentTarget.dataset.section;
    const optionKey = event.currentTarget.dataset.key;
    const checked = !!(event.detail && event.detail.value);
    this.setFilterOption(sectionKey, optionKey, checked);
  },

  onFilterRowTap: function (event) {
    const sectionKey = event.currentTarget.dataset.section;
    const optionKey = event.currentTarget.dataset.key;
    let checked = false;
    this.data.filterSections.forEach(function (section) {
      if (section.key !== sectionKey) return;
      section.options.forEach(function (option) {
        if (option.key === optionKey) checked = !option.selected;
      });
    });
    this.setFilterOption(sectionKey, optionKey, checked);
  },

  setFilterOption: function (sectionKey, optionKey, checked) {
    const sections = this.data.filterSections.map(function (section) {
      if (section.key !== sectionKey) return section;
      return Object.assign({}, section, {
        options: section.options.map(function (option) {
          if (option.key !== optionKey) return option;
          return Object.assign({}, option, { selected: checked });
        })
      });
    });
    this.setData({ filterSections: sections });
  },

  clearFilterDraft: function () {
    const sections = this.data.filterSections.map(function (section) {
      return Object.assign({}, section, {
        options: section.options.map(function (option) {
          return Object.assign({}, option, { selected: false });
        })
      });
    });
    this.setData({ filterSections: sections });
  },

  applyFilters: function () {
    const selection = filters.selectionFromSections(this.data.filterSections);
    this._filterState = selection;
    filters.persistFilters(this.data.mode, selection);
    this.setData({
      filterOpen: false,
      activeFilterCount: filters.activeFilterCount(selection)
    });
    this.refresh();
  },

  openPoint: function (event) {
    this.navigateToDetail(String(event.currentTarget.dataset.id || ''));
  },

  onMarkerTap: function (event) {
    const markerId = Number(event && event.detail ? event.detail.markerId : 0);
    if (!isFinite(markerId) || markerId <= 0) return;
    const pointId = this._markerPointIds[markerId - 1];
    if (pointId) this.navigateToDetail(pointId);
  },

  onCalloutTap: function (event) {
    this.onMarkerTap(event);
  },

  navigateToDetail: function (pointId) {
    if (!pointId) return;
    this.stopLocationTracking();
    hideKeyboard();
    wx.navigateTo({
      url: '/pages/detail/index?id=' + encodeURIComponent(pointId) + '&mode=' + this.data.mode
    });
  },

  createPoint: function () {
    if (!this.data.canCreate) return;
    this.stopLocationTracking();
    hideKeyboard();
    wx.navigateTo({
      url: '/pages/form/index?mode=' + this.data.mode
    });
  },

  openSettings: function () {
    this.stopLocationTracking();
    hideKeyboard();
    wx.navigateTo({ url: '/pages/settings/index' });
  },

  locateMe: function () {
    if (this._locationRun) {
      this.stopLocationTracking();
      return;
    }
    if (!this._pageVisible || this._destroyed || this.data.view !== 'map') return;
    hideKeyboard();
    if (!foregroundLocation.supported()) {
      this.showError('当前微信版本不支持前台连续定位');
      return;
    }

    const self = this;
    const run = {
      hasFix: false,
      onFix: function (result) {
        if (self._locationRun !== run || !result) return;
        const latitude = result.latitude;
        const longitude = result.longitude;
        if (!Number.isFinite(latitude) || Math.abs(latitude) > 90
          || !Number.isFinite(longitude) || Math.abs(longitude) > 180) return;

        // 事件与地图均使用 GCJ-02，不能重复转换；业务点仍由 WGS84 转换。
        // https://developers.weixin.qq.com/miniprogram/dev/api/location/wx.onLocationChange.html
        if (!run.hasFix) {
          run.hasFix = true;
          self._hasUserMovedMap = true;
          self._viewportRegion = geo.regionForViewport(latitude, longitude, self.data.scale);
          self.updateLocationMarker(result, true, { latitude: latitude, longitude: longitude });
          self.recenterMap(latitude, longitude);
          self.scheduleMarkerRefresh();
        } else {
          self.updateLocationMarker(result, true, {});
        }
      },
      onError: function (error) {
        if (self._locationRun !== run) return;
        self.stopLocationTracking();
        self.showError(locationErrorMessage(error));
      }
    };
    this._locationRun = run;
    this.setData({ locationActive: true, errorMessage: '' });
    foregroundLocation.start(run);
  },

  stopLocationTracking: function () {
    const run = this._locationRun;
    if (!run) return;
    this._locationRun = null;
    foregroundLocation.stop(run);
    if (this._destroyed) return;
    const updates = { locationActive: false };
    if (run.hasFix) this.updateLocationMarker(this._locationMarker, false, updates);
    else this.setData(updates);
  },

  updateLocationMarker: function (fix, current, updates) {
    const label = current ? '我的位置' : '上次位置';
    const marker = {
      id: LOCATION_MARKER_ID,
      latitude: fix.latitude,
      longitude: fix.longitude,
      iconPath: '/assets/icons/locate.png',
      width: 24,
      height: 24,
      anchor: { x: 0.5, y: 0.5 },
      alpha: current ? 1 : 0.65,
      zIndex: 2,
      'aria-label': label,
      label: {
        content: label, color: current ? '#084C99' : '#44444C', fontSize: 11,
        bgColor: '#FFFFFF', borderRadius: 9, padding: 4, anchorY: 0, textAlign: 'center'
      }
    };
    this._locationMarker = marker;
    const markers = this.data.markers;
    const last = markers.length - 1;
    // 标注重建总把定位点放在末尾；连续更新只给视图层发送这一项。
    if (last >= 0 && markers[last].id === LOCATION_MARKER_ID) updates['markers[' + last + ']'] = marker;
    else updates.markers = markers.concat([marker]);
    this.setData(updates);
  },

  consumeFocusPoint: function () {
    const app = getApp();
    const globalData = app && app.globalData ? app.globalData : null;
    if (!globalData || !globalData.focusPoint) return;

    const focus = globalData.focusPoint;
    globalData.focusPoint = null;

    const latitude = Number(focus.latitude !== undefined ? focus.latitude : focus.lat);
    const longitude = Number(focus.longitude !== undefined ? focus.longitude : focus.lng);
    if (!isFinite(latitude) || !isFinite(longitude)) return;

    // 详情页传回的是 WGS-84，展示前转换为 GCJ-02。
    const coordinate = geo.wgs84ToGcj02(longitude, latitude);
    if (!isFinite(coordinate.lat) || !isFinite(coordinate.lng)) return;

    this.setData({
      view: 'map',
      searchText: '',
      searchResults: [],
      latitude: coordinate.lat,
      longitude: coordinate.lng,
      scale: SEARCH_FOCUS_SCALE
    });
    this._viewportRegion = geo.regionForViewport(coordinate.lat, coordinate.lng, SEARCH_FOCUS_SCALE);
    this._labelsVisible = this.shouldShowLabels(SEARCH_FOCUS_SCALE);
    this.applyPoints(this.data.mode);
  },

  onPullRefresh: function () {
    if (this.data.isRefreshing) return;
    hideKeyboard();
    const self = this;
    this.setData({ isRefreshing: true });
    this.refresh().then(function () {
      if (self._destroyed) return;
      self.setData({ isRefreshing: false });
    }, function () {
      if (self._destroyed) return;
      self.setData({ isRefreshing: false });
    });
  },

  showError: function (message) {
    if (this._errorTimer) {
      clearTimeout(this._errorTimer);
      this._errorTimer = null;
    }
    const self = this;
    this.setData({ errorMessage: String(message || '操作失败') });
    this._errorTimer = setTimeout(function () {
      self._errorTimer = null;
      if (!self._destroyed) self.setData({ errorMessage: '' });
    }, ERROR_DURATION_MS);
  },

  clearError: function () {
    if (this._errorTimer) {
      clearTimeout(this._errorTimer);
      this._errorTimer = null;
    }
    this.setData({ errorMessage: '' });
  },

  onRefreshTap: function () {
    if (this.data.isLoading) return;
    hideKeyboard();
    this.refresh();
  },

  retryRefresh: function () {
    this.clearError();
    this.refresh();
  },

  noop: function () {}
});
