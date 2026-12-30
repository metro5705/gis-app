const api = require('../../lib/api.js');
const permissions = require('../../lib/permissions.js');
const support = require('../shared/point-support.js');
const quantities = require('../shared/construction-quantities.js');
const coords = require('../shared/coords.js');

const WATERMARK_NOT_RECOGNIZED = '未识别到点位名称或有效经纬度，请手动填写';

function watermarkCoordinate(value, limit) {
  if (typeof value !== 'number' && (typeof value !== 'string'
    || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim()))) return NaN;
  const number = Number(value);
  return Number.isFinite(number) && Math.abs(number) <= limit ? number : NaN;
}

function fileLabel(path) {
  const text = String(path || '');
  const slash = text.lastIndexOf('/');
  return slash >= 0 ? text.slice(slash + 1) : text;
}

function ensureOption(options, value, label) {
  const list = Array.isArray(options) ? options.slice() : [];
  if (value === undefined || value === null || value === '') return list;
  if (!list.some(option => option.value === value)) {
    list.push({ value, label: label || value });
  }
  return list;
}

function optionIndex(options, value) {
  const index = (options || []).findIndex(option => option.value === value);
  return index < 0 ? 0 : index;
}

function labelFor(options, value) {
  const found = (options || []).find(option => option.value === value);
  return found ? found.label : String(value === undefined || value === null ? '' : value);
}

function initialDraft(region) {
  return {
    name: '',
    color: 'blue',
    urgency: 'minor',
    reporter: '',
    remark: '',
    batch: '',
    region: region || '',
    acceptance_status: 'pending_acceptance',
    acceptance_issue: '',
    visible_in_acceptance: null,
    visible_in_construction: null
  };
}

Page({
  ...quantities.completionActions(api, permissions, function () { this.goBack(); }),
  data: {
    mode: 'construction',
    pointId: '',
    isCreate: true,
    action: 'create',
    loading: false,
    loadError: '',
    saving: false,
    error: '',
    validationMessage: '',
    draft: initialDraft(''),
    lngText: '',
    latText: '',
    disabled: {},
    writableFields: [],
    canAction: false,
    missingCreate: false,
    colorOptions: [],
    colorIndex: 0,
    colorLabel: '',
    urgencyOptions: [],
    urgencyIndex: 0,
    urgencyLabel: '',
    acceptanceOptions: [],
    acceptanceIndex: 0,
    acceptanceLabel: '',
    batchOptions: [],
    batchIndex: 0,
    batchLabel: '未指定批次',
    regionOptions: [],
    regionIndex: 0,
    regionLabel: '',
    regionPicker: false,
    workloadFields: [],
    materialFields: [],
    completionOpen: false,
    showWorkload: false,
    pendingMedia: [],
    beforeLimit: 3,
    canUploadBefore: false,
    atBeforeLimit: false,
    isParsingWatermark: false,
    isLocating: false,
    showWatermark: true,
    convertGcj: false,
    visibleInAcceptanceChecked: false
  },

  onLoad(options) {
    const app = getApp();
    if (app && typeof app.requireSession === 'function') {
      let allowed = true;
      try {
        allowed = app.requireSession();
      } catch (error) {
        allowed = false;
      }
      if (!allowed) return Promise.resolve();
    }
    const mode = support.normalizeMode(options && options.mode);
    const pointId = support.decodeId(options && options.id);
    if (!support.permissionCanUseMode(permissions, mode)) {
      this.setData({ mode, loading: false, loadError: '当前账号无权访问该模式' });
      return Promise.resolve();
    }
    const isCreate = !pointId;
    const action = isCreate ? 'create' : 'update';
    const canAction = support.permissionCan(permissions, mode, action);
    const writableFields = support.permissionFields(permissions, mode, action);
    const disabled = this.buildDisabled(writableFields, canAction);
    const global = support.globalData();
    const user = global.user || {};
    const defaultRegion = user.default_region || user.defaultRegion || '';
    const caps = support.capabilities();
    const currentLimits = support.limits();
    const requiredFields = ['name', 'lng', 'lat'].concat(
      mode === 'construction' ? ['color'] : []
    );
    const missingCreate = isCreate && canAction
      && requiredFields.some(field => writableFields.indexOf(field) === -1);

    this._alive = true;
    this._gcjOriginal = null;
    this._parsedWorkload = {};

    const draft = initialDraft(defaultRegion);
    const colorOptions = support.statusOptions('construction').map(option => ({
      value: option.key, label: option.label
    }));
    const urgencyOptions = support.urgencyOptions().map(option => ({
      value: option.key, label: option.label
    }));
    const acceptanceOptions = support.statusOptions('acceptance').map(option => ({
      value: option.key, label: option.label
    }));
    const batchOptions = support.batchOptions();

    this.setData({
      mode,
      pointId,
      isCreate,
      action,
      canAction,
      missingCreate,
      writableFields,
      disabled,
      loading: !isCreate,
      draft,
      colorOptions,
      colorIndex: optionIndex(colorOptions, draft.color),
      colorLabel: labelFor(colorOptions, draft.color),
      urgencyOptions,
      urgencyIndex: optionIndex(urgencyOptions, draft.urgency),
      urgencyLabel: labelFor(urgencyOptions, draft.urgency),
      acceptanceOptions,
      acceptanceIndex: optionIndex(acceptanceOptions, draft.acceptance_status),
      acceptanceLabel: labelFor(acceptanceOptions, draft.acceptance_status),
      batchOptions,
      batchIndex: optionIndex(batchOptions, draft.batch),
      batchLabel: labelFor(batchOptions, draft.batch),
      regionLabel: draft.region,
      beforeLimit: support.mediaStageLimit('before', currentLimits),
      canUploadBefore: isCreate && mode === 'construction' && canAction && !missingCreate
        && support.mediaUploadEnabled()
        && support.permissionCanMedia(permissions, mode, 'before', 'upload'),
      showWatermark: support.mediaUploadEnabled() && caps.watermark_parse !== false,
      showWorkload: mode === 'acceptance',
      visibleInAcceptanceChecked: draft.color === 'green',
      workloadFields: support.workloadFieldsWithValues({}),
      materialFields: quantities.materialFields()
    }, () => this.recomputeValidation());
    wx.setNavigationBarTitle({ title: isCreate ? '新增点位' : '编辑点位' });

    if (writableFields.indexOf('region') !== -1) this.loadRegions();

    if (!isCreate) {
      return this.loadPoint();
    }
    return Promise.resolve();
  },

  onUnload() {
    this._alive = false;
  },

  buildDisabled(writableFields, canAction) {
    const writable = key => canAction && writableFields.indexOf(key) !== -1;
    const coordinates = writable('lng') && writable('lat');
    return {
      name: !writable('name'),
      reporter: !writable('reporter'),
      remark: !writable('remark'),
      color: !writable('color'),
      urgency: !writable('urgency'),
      batch: !writable('batch'),
      region: !writable('region'),
      acceptance_status: !writable('acceptance_status'),
      acceptance_issue: !writable('acceptance_issue'),
      acceptance_workload: !writable('acceptance_workload'),
      visible_in_acceptance: !writable('visible_in_acceptance'),
      coordinates: !coordinates
    };
  },

  async loadPoint() {
    this.setData({ loading: true, loadError: '' });
    try {
      const raw = await api.request(
        `/api/points/${encodeURIComponent(this.data.pointId)}?view_mode=${this.data.mode}`,
        { auth: true }
      );
      if (!this._alive) return;
      this.applyPoint(support.normalizePoint(raw));
    } catch (error) {
      if (!this._alive) return;
      const info = support.normalizeError(error);
      this.setData({ loading: false, loadError: info.message || '无法加载点位' });
    }
  },

  applyPoint(point) {
    this._originalPoint = point;
    const draft = {
      name: point.name,
      color: point.color,
      urgency: point.urgency,
      reporter: point.reporter,
      remark: point.remark,
      batch: point.batch,
      region: point.region,
      acceptance_status: point.acceptance_status,
      acceptance_issue: point.acceptance_issue,
      visible_in_acceptance: point.visible_in_acceptance === undefined || point.visible_in_acceptance === null
        ? null
        : Boolean(point.visible_in_acceptance),
      visible_in_construction: point.visible_in_construction === undefined || point.visible_in_construction === null
        ? null
        : Boolean(point.visible_in_construction)
    };
    const colorOptions = ensureOption(this.data.colorOptions, draft.color);
    const urgencyOptions = ensureOption(this.data.urgencyOptions, draft.urgency);
    const acceptanceOptions = ensureOption(this.data.acceptanceOptions, draft.acceptance_status);
    const batchOptions = ensureOption(this.data.batchOptions, draft.batch);
    let regionOptions = this.data.regionOptions.slice();
    if (draft.region && regionOptions.indexOf(draft.region) === -1) {
      regionOptions = regionOptions.concat([draft.region]);
    }

    this.setData({
      loading: false,
      loadError: '',
      draft,
      lngText: support.numberText(point.lng),
      latText: support.numberText(point.lat),
      colorOptions,
      colorIndex: optionIndex(colorOptions, draft.color),
      colorLabel: labelFor(colorOptions, draft.color),
      urgencyOptions,
      urgencyIndex: optionIndex(urgencyOptions, draft.urgency),
      urgencyLabel: labelFor(urgencyOptions, draft.urgency),
      acceptanceOptions,
      acceptanceIndex: optionIndex(acceptanceOptions, draft.acceptance_status),
      acceptanceLabel: labelFor(acceptanceOptions, draft.acceptance_status),
      batchOptions,
      batchIndex: optionIndex(batchOptions, draft.batch),
      batchLabel: labelFor(batchOptions, draft.batch),
      regionOptions,
      regionIndex: Math.max(0, regionOptions.indexOf(draft.region)),
      regionLabel: draft.region,
      regionPicker: regionOptions.length > 0,
      visibleInAcceptanceChecked: draft.visible_in_acceptance === null
        ? draft.color === 'green'
        : draft.visible_in_acceptance,
      workloadFields: support.workloadFieldsWithValues(point.acceptance_workload),
      materialFields: quantities.materialFields(point.construction_materials)
    }, () => this.recomputeValidation());
    wx.setNavigationBarTitle({ title: '编辑点位' });
  },

  async loadRegions() {
    const global = support.globalData();
    const fromBootstrap = support.regionNamesFromConfig(global.regionConfig || global.regions);
    if (fromBootstrap.length) {
      const current = this.data.draft.region;
      const options = current && fromBootstrap.indexOf(current) === -1
        ? fromBootstrap.concat([current])
        : fromBootstrap;
      this.setData({
        regionOptions: options,
        regionIndex: Math.max(0, options.indexOf(current)),
        regionLabel: current,
        regionPicker: true
      });
      return;
    }
    try {
      const config = await api.request('/api/regions', { auth: true });
      if (!this._alive) return;
      const names = support.regionNamesFromConfig(config);
      if (!names.length) {
        this.setData({ regionPicker: false });
        return;
      }
      const current = this.data.draft.region;
      const options = current && names.indexOf(current) === -1 ? names.concat([current]) : names;
      this.setData({
        regionOptions: options,
        regionIndex: Math.max(0, options.indexOf(current)),
        regionLabel: current,
        regionPicker: true
      });
    } catch (error) {
      // Region list is optional; fall back to the free-text input.
      if (this._alive) this.setData({ regionPicker: false });
    }
  },

  onInput(event) {
    const field = event.currentTarget.dataset.field;
    if (!field) return;
    this.setData({
      [`draft.${field}`]: event.detail.value,
      error: ''
    }, () => this.recomputeValidation());
  },

  onLngInput(event) {
    this.setData({ lngText: event.detail.value, error: '' }, () => this.recomputeValidation());
  },

  onLatInput(event) {
    this.setData({ latText: event.detail.value, error: '' }, () => this.recomputeValidation());
  },

  onColorChange(event) {
    const index = Number(event.detail.value);
    const option = this.data.colorOptions[index];
    if (!option) return;
    this.setData({
      colorIndex: index,
      colorLabel: option.label,
      'draft.color': option.value,
      visibleInAcceptanceChecked: this.data.draft.visible_in_acceptance === null
        ? option.value === 'green'
        : this.data.visibleInAcceptanceChecked
    }, () => this.recomputeValidation());
  },

  onUrgencyChange(event) {
    const index = Number(event.detail.value);
    const option = this.data.urgencyOptions[index];
    if (!option) return;
    this.setData({
      urgencyIndex: index,
      urgencyLabel: option.label,
      'draft.urgency': option.value
    });
  },

  onAcceptanceStatusChange(event) {
    const index = Number(event.detail.value);
    const option = this.data.acceptanceOptions[index];
    if (!option) return;
    this.setData({
      acceptanceIndex: index,
      acceptanceLabel: option.label,
      'draft.acceptance_status': option.value
    }, () => this.recomputeValidation());
  },

  onBatchChange(event) {
    const index = Number(event.detail.value);
    const option = this.data.batchOptions[index];
    if (!option) return;
    this.setData({
      batchIndex: index,
      batchLabel: option.label,
      'draft.batch': option.value
    });
  },

  onRegionChange(event) {
    const index = Number(event.detail.value);
    const value = this.data.regionOptions[index];
    if (value === undefined) return;
    this.setData({ regionIndex: index, regionLabel: value, 'draft.region': value });
  },

  onVisibleAcceptanceChange(event) {
    const checked = Boolean(event.detail.value);
    this.setData({
      'draft.visible_in_acceptance': checked,
      visibleInAcceptanceChecked: checked
    });
  },

  onWorkloadInput(event) {
    const index = Number(event.currentTarget.dataset.index);
    if (!Number.isFinite(index)) return;
    this.setData({
      [`workloadFields[${index}].value`]: event.detail.value,
      error: ''
    }, () => this.recomputeValidation());
  },

  onToggleGcj(event) {
    const enabled = Boolean(event.detail.value);
    if (enabled === this.data.convertGcj) return;
    if (!enabled) {
      if (this._gcjOriginal) {
        this.setData({
          lngText: this._gcjOriginal.lngText,
          latText: this._gcjOriginal.latText,
          convertGcj: false
        }, () => this.recomputeValidation());
      } else {
        this.setData({ convertGcj: false });
      }
      this._gcjOriginal = null;
      return;
    }

    const lng = Number(this.data.lngText);
    const lat = Number(this.data.latText);
    if (!this.data.lngText || !this.data.latText
      || !Number.isFinite(lng) || !Number.isFinite(lat)) {
      this.setData({ error: '请输入有效经纬度后再转换', convertGcj: false });
      return;
    }
    this._gcjOriginal = { lngText: this.data.lngText, latText: this.data.latText };
    const converted = coords.gcjToWgs(lat, lng);
    this.setData({
      lngText: support.formatCoord(converted.longitude),
      latText: support.formatCoord(converted.latitude),
      convertGcj: true,
      error: ''
    }, () => this.recomputeValidation());
  },

  onUseLocation() {
    if (this.data.isLocating) return;
    this.setData({ isLocating: true });
    wx.getLocation({
      type: 'wgs84',
      altitude: false,
      isHighAccuracy: true,
      success: result => {
        if (!this._alive) return;
        this._gcjOriginal = null;
        this.setData({
          lngText: support.formatCoord(result.longitude),
          latText: support.formatCoord(result.latitude),
          convertGcj: false,
          isLocating: false,
          error: ''
        }, () => this.recomputeValidation());
      },
      fail: () => {
        if (!this._alive) return;
        this.setData({
          isLocating: false,
          error: '无法获取当前位置，请检查定位权限'
        });
      }
    });
  },

  onMaterialInput(event) {
    const index = event.currentTarget.dataset.index;
    if (this.data.disabled.acceptance_workload || !this.data.materialFields[index]) return;
    this.setData({ [`materialFields[${index}].value`]: event.detail.value }, () => this.recomputeValidation());
  },

  recomputeValidation() {
    const result = support.validatePointDraft({
      name: this.data.draft.name,
      lngText: this.data.lngText,
      latText: this.data.latText,
      workloadFields: this.data.workloadFields,
      mode: this.data.mode
    });
    if (!result.message && this.data.showWorkload && !this.data.disabled.acceptance_workload) {
      result.materials = quantities.parseMaterials(this.data.materialFields, this._originalPoint?.construction_materials);
      if (!result.materials) result.message = quantities.MATERIAL_ERROR;
    }
    this._parsedWorkload = result.workload || {};
    this.setData({ validationMessage: result.message || '' });
    return result;
  },

  onSave() {
    this.save(false);
  },

  async save(forceRequirements) {
    if (this.data.saving || this.data.completionOpen) return;
    if (this.data.isParsingWatermark) {
      this.setData({ error: '正在识别水印照片，请稍候' });
      return;
    }
    const validation = this.recomputeValidation();
    if (validation.message) {
      this.setData({ error: validation.message });
      return;
    }
    if (!this.data.canAction) {
      this.setData({
        error: this.data.isCreate ? '当前角色无权新建该模式点位' : '当前角色无权保存该点位'
      });
      return;
    }
    if (this.data.missingCreate) {
      this.setData({ error: '当前角色缺少新建必填字段权限（名称、经纬度或进度）' });
      return;
    }

    const draft = Object.assign({}, this.data.draft, {
      lng: Number(this.data.lngText),
      lat: Number(this.data.latText),
      acceptance_workload: validation.workload || {}
    });
    const payload = support.buildPointPayload({
      draft,
      writableFields: this.data.writableFields,
      mode: this.data.mode,
      action: this.data.action,
      forceRequirements: forceRequirements === true
    });
    if (this.data.mode === 'construction') delete payload.acceptance_workload;
    if (validation.materials && !quantities.sameQuantities(this._originalPoint?.construction_materials || {}, validation.materials)) {
      payload.construction_materials = validation.materials;
    }

    this.setData({ saving: true, error: '' });
    try {
      let saved;
      if (this.data.isCreate) {
        const files = this.data.pendingMedia.map(item => ({
          path: item.path,
          type: item.type,
          size: item.size
        }));
        await api.createPoint(payload, files);
      } else {
        saved = await api.request(
          `/api/points/${encodeURIComponent(this.data.pointId)}?view_mode=${this.data.mode}`,
          { method: 'PUT', data: payload }
        );
      }
      if (!this._alive) return;
      this.setData({ saving: false, pendingMedia: [], atBeforeLimit: false });
      wx.showToast({ title: '已保存', icon: 'success' });
      if (this.offerCompletionQuantities(this._originalPoint, saved)) return;
      this.goBack();
    } catch (error) {
      if (!this._alive) return;
      this.setData({ saving: false });
      const info = support.normalizeError(error);
      if (support.isRequirementsError(info) && info.canOverride) {
        wx.showModal({
          title: '缺少必要材料',
          content: `${info.message}\n\n当前账号为管理员，可确认后跳过缺项校验继续保存；该操作会记录到日志。是否继续？`,
          confirmText: '强制保存',
          confirmColor: '#bc231f',
          success: result => {
            if (result.confirm) {
              this.save(true);
            } else {
              this.setData({ error: '已取消保存；请补齐缺项材料后重试。' });
            }
          }
        });
        return;
      }
      this.setData({ error: info.message || '保存失败' });
    }
  },

  onCancel() {
    this.goBack();
  },

  onClearError() {
    this.setData({ error: '' });
  },

  goBack() {
    wx.navigateBack({
      delta: 1,
      fail: () => wx.reLaunch({ url: '/pages/home/index' })
    });
  },

  canAddPending() {
    if (!this.data.canUploadBefore) return false;
    return this.data.pendingMedia.length < this.data.beforeLimit;
  },

  onAddGallery() {
    this.chooseBeforeMedia(['album']);
  },

  onAddCamera() {
    this.chooseBeforeMedia(['camera']);
  },

  onAddVideo() {
    this.chooseBeforeMedia(['album', 'camera'], 'video');
  },

  chooseBeforeMedia(sources, type = 'image') {
    if (!this.data.canUploadBefore) return;
    const remaining = this.data.beforeLimit - this.data.pendingMedia.length;
    if (remaining <= 0) {
      this.setData({ error: '已达到整改前附件上限' });
      return;
    }
    wx.chooseMedia({
      count: type === 'video' || sources[0] === 'camera' ? 1 : Math.min(9, remaining),
      mediaType: [type],
      sourceType: sources,
      sizeType: ['compressed'],
      success: result => {
        if (!this._alive) return;
        const files = (result.tempFiles || []).map(file => ({
          path: file.tempFilePath,
          type,
          size: Number(file.size) || 0
        }));
        this.appendPending(files);
      },
      fail: error => {
        if (!this._alive) return;
        const message = String((error && error.errMsg) || '');
        if (message.indexOf('cancel') === -1) {
          this.setData({ error: '选择附件失败' });
        }
      }
    });
  },

  onAddWatermark() {
    if (!this.data.showWatermark || !this.data.canUploadBefore || this.data.isParsingWatermark) return;
    if (this.data.pendingMedia.length >= this.data.beforeLimit) {
      this.setData({ error: '已达到整改前照片上限' });
      return;
    }
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album'],
      sizeType: ['compressed'],
      success: result => {
        if (!this._alive) return;
        const file = (result.tempFiles || [])[0];
        if (!file) return;
        const item = {
          path: file.tempFilePath,
          type: 'image',
          size: Number(file.size) || 0
        };
        const message = support.validateMediaFile(
          item, 'before', this.data.pendingMedia.length, support.limits()
        );
        if (message) {
          this.setData({ error: `${fileLabel(item.path)}：${message}` });
          return;
        }
        this.parseWatermark(item);
      },
      fail: error => {
        if (!this._alive) return;
        const message = String((error && error.errMsg) || '');
        if (message.indexOf('cancel') === -1) {
          this.setData({ error: '选择水印照片失败' });
        }
      }
    });
  },

  async parseWatermark(file) {
    if (!this._alive || this.data.saving || this.data.isParsingWatermark || !this.canAddPending()) return;
    this.setData({ isParsingWatermark: true, error: '' });
    try {
      const raw = await api.upload(
        `/api/points/parse-watermark-image?view_mode=${this.data.mode}&partial=1`,
        file.path,
        'image',
        { view_mode: this.data.mode }
      );
      if (!this._alive) return;
      const result = raw && raw.data && raw.data.success !== undefined ? raw.data : (raw || {});
      const name = typeof result.name === 'string' ? result.name.trim() : '';
      const lng = watermarkCoordinate(result.lng, 180);
      const lat = watermarkCoordinate(result.lat, 90);
      const hasCoordinates = Number.isFinite(lng) && Number.isFinite(lat);
      if (result.success !== true && !(result.success === undefined && hasCoordinates)) {
        throw new Error(WATERMARK_NOT_RECOGNIZED);
      }

      const updates = {};
      if (name) updates['draft.name'] = name;
      if (hasCoordinates) {
        // OCR 与表单提交都用 WGS84；不要沿用上一次手工坐标的 GCJ 转换状态。
        this._gcjOriginal = null;
        updates.lngText = support.formatCoord(lng);
        updates.latText = support.formatCoord(lat);
        updates.convertGcj = false;
      } else if (!name) {
        updates.error = WATERMARK_NOT_RECOGNIZED;
      }
      this.setData(updates, () => this.recomputeValidation());
      this.appendPending([file]);
    } catch (error) {
      if (!this._alive) return;
      const info = support.normalizeError(error);
      if (info.status === 422) {
        // 没有可用文字时，用户仍可手填并随点位提交自己选的这张照片。
        this.setData({ error: WATERMARK_NOT_RECOGNIZED });
        this.appendPending([file]);
      } else {
        this.setData({ error: info.message });
      }
    } finally {
      if (this._alive) this.setData({ isParsingWatermark: false });
    }
  },

  appendPending(files) {
    const currentLimits = support.limits();
    const accepted = this.data.pendingMedia.slice();
    const errors = [];
    (files || []).forEach(file => {
      const message = support.validateMediaFile(file, 'before', accepted.length, currentLimits);
      if (message) {
        errors.push(`${fileLabel(file.path)}：${message}`);
      } else {
        accepted.push(file);
      }
    });
    this.setData({
      pendingMedia: accepted,
      atBeforeLimit: accepted.length >= this.data.beforeLimit
    });
    if (errors.length) this.setData({ error: errors.join('\n') });
  },

  onRemovePending(event) {
    const index = Number(event.currentTarget.dataset.index);
    if (!Number.isFinite(index)) return;
    const pendingMedia = this.data.pendingMedia.slice();
    pendingMedia.splice(index, 1);
    this.setData({
      pendingMedia,
      atBeforeLimit: pendingMedia.length >= this.data.beforeLimit
    });
  },

  onClearPending() {
    this.setData({ pendingMedia: [], atBeforeLimit: false });
  },

  onPreviewPending(event) {
    const path = event.currentTarget.dataset.path;
    const current = this.data.pendingMedia.findIndex(item => item.path === path);
    if (current < 0) return;
    const sources = this.data.pendingMedia.map(item => ({ url: item.path, type: item.type }));
    wx.previewMedia({ sources, current });
  }
});
