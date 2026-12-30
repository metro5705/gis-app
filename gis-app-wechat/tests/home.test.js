const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const projectRoot = path.join(__dirname, '..');
const wechatRoot = path.join(projectRoot, 'miniprogram');
const homeDir = path.join(wechatRoot, 'pages', 'home');
const assetsDir = path.join(wechatRoot, 'assets');

const pageJs = fs.readFileSync(path.join(homeDir, 'index.js'), 'utf8');
const pageWxml = fs.readFileSync(path.join(homeDir, 'index.wxml'), 'utf8');
const pageWxss = fs.readFileSync(path.join(homeDir, 'index.wxss'), 'utf8');
const pageJson = JSON.parse(fs.readFileSync(path.join(homeDir, 'index.json'), 'utf8'));

const geo = require(path.join(wechatRoot, 'lib', 'geo.js'));
const markerStyle = require(path.join(homeDir, 'marker-style.js'));
const pointModel = require(path.join(homeDir, 'point-model.js'));
const filters = require(path.join(homeDir, 'filters.js'));
const markerIcons = require(path.join(homeDir, 'marker-icons.js'));

function pngSize(filePath) {
  const buffer = fs.readFileSync(filePath);
  assert.equal(buffer.slice(0, 8).toString('hex'), '89504e470d0a1a0a', 'not a PNG: ' + filePath);
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function fakeStorage(initial) {
  const data = Object.assign({}, initial || {});
  return {
    data: data,
    get: function (key) { return data[key]; },
    set: function (key, value) { data[key] = value; }
  };
}

test('home page ships the native map/list layout and JSON config', () => {
  ['index.js', 'index.wxml', 'index.wxss', 'index.json'].forEach(function (name) {
    assert.ok(fs.existsSync(path.join(homeDir, name)), name + ' should exist');
  });
  assert.equal(pageJson.navigationBarTitleText, '隐患管理');
  assert.equal(pageJson.disableScroll, true);
  assert.match(pageWxml, /<map[\s\S]*markers="\{\{markers\}\}"/);
  assert.match(pageWxml, /bindregionchange="onRegionChange"/);
  assert.match(pageWxml, /bindmarkertap="onMarkerTap"/);
  assert.doesNotMatch(pageWxml, /\bshow-location\b/);
  assert.match(pageWxml, /show-compass="\{\{true\}\}"/);
  assert.match(pageWxml, /class="mode-tabs"/);
  assert.match(pageWxml, /class="tabbar"/);
  assert.match(pageWxml, /data-view="map"/);
  assert.match(pageWxml, /data-view="list"/);
  assert.match(pageWxml, />地图</);
  assert.match(pageWxml, />列表</);
  assert.match(pageWxml, />设置</);
});

test('home page uses the shared API and permission contracts', () => {
  assert.match(pageJs, /const api = require\('\.\.\/\.\.\/lib\/api'\)/);
  assert.match(pageJs, /const permissions = require\('\.\.\/\.\.\/lib\/permissions'\)/);
  assert.match(pageJs, /api\.request\(path, \{ method: 'GET', auth: true \}\)/);
  assert.match(pageJs, /const path = '\/api\/points\?' \+ filters\.buildQuery/);
  assert.match(pageJs, /app\.requireSession\(\)/);
  assert.match(pageJs, /const geo = require\('\.\.\/\.\.\/lib\/geo'\)/);
  assert.match(pageJs, /permissions\.canUseMode\(mode\)/);
  assert.match(pageJs, /permissions\.can\(mode, action\)/);
  assert.doesNotMatch(pageJs, /wx\.request\(/);
});

test('home page routes settings, detail and form to the parent page contract', () => {
  assert.match(pageJs, /wx\.navigateTo\(\{ url: '\/pages\/settings\/index' \}\)/);
  assert.match(
    pageJs,
    /url: '\/pages\/detail\/index\?id=' \+ encodeURIComponent\(pointId\) \+ '&mode=' \+ this\.data\.mode/
  );
  assert.match(pageJs, /url: '\/pages\/form\/index\?mode=' \+ this\.data\.mode/);
  assert.match(pageWxml, /bindtap="openSettings"/);
  assert.match(pageWxml, /bindtap="createPoint"/);
  assert.match(pageWxml, /bindtap="openPoint"/);
});

test('detail locate-on-map focus point is consumed on show and corrected from WGS84', () => {
  assert.match(pageJs, /globalData\.focusPoint/);
  assert.match(pageJs, /globalData\.focusPoint = null/);
  assert.match(pageJs, /geo\.wgs84ToGcj02\(longitude, latitude\)/);
  assert.match(pageJs, /const SEARCH_FOCUS_SCALE = 15/);
  assert.match(pageJs, /scale: SEARCH_FOCUS_SCALE/);
  assert.match(pageJs, /this\.consumeFocusPoint\(\)/);
});

test('home location control declares foreground privacy APIs and distinguishes on from off', () => {
  const app = JSON.parse(fs.readFileSync(path.join(wechatRoot, 'app.json'), 'utf8'));
  assert.deepEqual(app.requiredPrivateInfos.slice().sort(), ['getLocation', 'onLocationChange', 'startLocationUpdate']);
  assert.ok(app.permission['scope.userLocation'].desc);
  assert.equal(app.permission['scope.userLocationBackground'], undefined);
  assert.ok(!app.requiredBackgroundModes?.includes('location'));
  assert.match(pageWxml, /locationActive[^\n]*fab-location-active/);
  assert.match(pageWxml, /aria-label="[^"]*停止前台定位[^"]*开启前台定位/);
  assert.match(pageWxss, /\.fab-location-active\s*\{/);
});

test('marker rendering converts every point and honors label zoom policy', () => {
  assert.match(pageJs, /geo\.wgs84ToGcj02\(point\.lng, point\.lat\)/);
  assert.match(pageJs, /markerStyle\.markerKey\(point, mode, rules\)/);
  assert.match(pageJs, /self\._markerCache\.get\(style, key\)/);
  assert.match(pageJs, /anchor: \{ x: 0\.5, y: 1 \}/);
  assert.match(pageJs, /geo\.filterPointsInViewport/);
  assert.match(pageJs, /shouldShowLabels/);
  assert.match(pageJs, /wx\.createMapContext\('point-map', this\)/);
  assert.match(pageJs, /moveToLocation\(\{ latitude: latitude, longitude: longitude \}\)/);
  assert.match(pageJs, /anchorY: 0/);
  assert.match(pageJs, /label_hide_zoom_threshold|shouldShowLabels/);
  assert.match(pageWxss, /\.map \{[\s\S]*width: 100%;[\s\S]*height: 100%;/);
});

test('construction and acceptance modes persist separate filters', () => {
  const store = fakeStorage();
  filters.persistFilters('construction', {
    colors: ['green', 'yellow'],
    urgencies: ['urgent'],
    batches: ['第一批']
  }, store);
  filters.persistFilters('acceptance', {
    colors: ['accepted'],
    urgencies: ['urgent'],
    batches: ['第二批']
  }, store);

  assert.deepEqual(store.data.gis_filter_colors_construction, ['green', 'yellow']);
  assert.deepEqual(store.data.gis_filter_colors_acceptance, ['accepted']);
  assert.deepEqual(store.data.gis_filter_urgencies, ['urgent']);
  assert.deepEqual(store.data.gis_filter_batches, ['第二批']);

  const construction = filters.loadFilters('construction', store);
  assert.deepEqual(construction.colors, ['green', 'yellow']);
  assert.deepEqual(construction.urgencies, ['urgent']);

  const acceptance = filters.loadFilters('acceptance', store);
  assert.deepEqual(acceptance.colors, ['accepted']);
  assert.deepEqual(acceptance.urgencies, []);
  assert.deepEqual(acceptance.batches, ['第二批']);

  assert.equal(filters.STORAGE_KEYS.mode, 'gis.viewMode.v1');
  assert.match(pageJs, /filters\.persistMode\(mode\)/);
  assert.match(pageJs, /filters\.loadFilters\(mode\)/);

  const ownerStore = fakeStorage();
  assert.equal(filters.ensureFilterOwner('user-a', ownerStore), false);
  filters.persistFilters('construction', { colors: ['green'], urgencies: [], batches: [] }, ownerStore);
  assert.equal(filters.ensureFilterOwner('user-b', ownerStore), true);
  assert.deepEqual(filters.loadFilters('construction', ownerStore), { colors: [], urgencies: [], batches: [] });
});

test('filter sections mirror iOS titles and application drafts', () => {
  const statuses = pointModel.normalizeStatuses(null);
  const sections = filters.buildSections('construction', statuses, ['第一批', '第二批'], {
    colors: ['green'],
    urgencies: ['urgent'],
    batches: ['第二批']
  });
  assert.deepEqual(sections.map(function (section) { return section.title; }), ['进度状态', '派单状态', '批次']);
  assert.equal(sections[0].options.find(function (option) { return option.key === 'green'; }).selected, true);
  assert.equal(sections[1].options.find(function (option) { return option.key === 'urgent'; }).selected, true);
  assert.equal(filters.activeFilterCount({ colors: ['green'], urgencies: ['urgent'], batches: ['第二批'] }), 3);

  const acceptance = filters.buildSections('acceptance', statuses, [], { colors: [], urgencies: [], batches: [] });
  assert.deepEqual(acceptance.map(function (section) { return section.title; }), ['验收状态']);

  const selection = filters.selectionFromSections(sections);
  assert.deepEqual(selection, { colors: ['green'], urgencies: ['urgent'], batches: ['第二批'] });
});

test('point query string includes view mode and only construction urgencies', () => {
  const selection = {
    colors: ['green', 'yellow'],
    urgencies: ['urgent'],
    batches: ['批次A']
  };
  assert.equal(
    filters.buildQuery(selection, 'construction'),
    'view_mode=construction&color=green%2Cyellow&urgency=urgent&batch=%E6%89%B9%E6%AC%A1A'
  );
  assert.equal(
    filters.buildQuery(selection, 'acceptance'),
    'view_mode=acceptance&color=green%2Cyellow&batch=%E6%89%B9%E6%AC%A1A'
  );
});

test('GCJ02 conversion and region viewport match the iOS reference', () => {
  const beijing = geo.wgs84ToGcj02(116.404, 39.915);
  assert.ok(Math.abs(beijing.lng - 116.41024449916938) < 1e-9);
  assert.ok(Math.abs(beijing.lat - 39.91640428150164) < 1e-9);

  assert.deepEqual(geo.wgs84ToGcj02(139.0, 35.0), { lng: 139.0, lat: 35.0 });
  assert.ok(Number.isNaN(geo.wgs84ToGcj02('x', 25).lat));

  assert.deepEqual(geo.resolveInitialViewport('冷水滩', 12), {
    longitude: 111.592270,
    latitude: 26.461295,
    scale: 12
  });
  assert.deepEqual(geo.resolveInitialViewport('宁远', 99), {
    longitude: 111.9409,
    latitude: 25.5859,
    scale: 20
  });
  const dynamic = geo.resolveInitialViewport('冷水滩', 9, {
    regionCenters: { 冷水滩: { lng: 110.1, lat: 24.2 } }
  });
  assert.deepEqual(dynamic, { longitude: 110.1, latitude: 24.2, scale: 9 });

  const estimate = geo.regionForViewport(26.46, 111.59, 12);
  assert.ok(estimate.minLat < 26.46 && estimate.maxLat > 26.46);
  assert.ok(estimate.minLng < 111.59 && estimate.maxLng > 111.59);

  const catalog = geo.resolveInitialViewport('祁阳', 10, {
    regionCatalog: {
      root: { name: '永州', center: { longitude: 111.0, latitude: 26.0 } },
      regions: [{ name: '祁阳', center: { longitude: 112.5, latitude: 26.5 } }]
    }
  });
  assert.deepEqual(catalog, { longitude: 112.5, latitude: 26.5, scale: 10 });
});

test('viewport culling uses the configurable threshold and 1.5x padding', () => {
  const points = [
    { id: 'a', lng: 111.94, lat: 25.58 },
    { id: 'b', lng: 111.95, lat: 25.59 },
    { id: 'c', lng: 112.60, lat: 26.30 }
  ];
  const region = {
    southwest: { latitude: 25.57, longitude: 111.93 },
    northeast: { latitude: 25.60, longitude: 111.96 }
  };
  assert.deepEqual(geo.normalizeRegion(region), {
    minLat: 25.57,
    maxLat: 25.60,
    minLng: 111.93,
    maxLng: 111.96
  });
  assert.equal(geo.filterPointsInViewport(points, region, { viewport_culling_threshold: 10 }).length, 3);
  const culled = geo.filterPointsInViewport(points, region, { viewport_culling_threshold: 2 });
  assert.deepEqual(culled.map(function (point) { return point.id; }), ['a', 'b']);
  assert.equal(geo.scaleFromRegion(region), 14);
});

test('marker styles reproduce the iOS rule and fallback table', () => {
  const point = { color: 'yellow', urgency: 'urgent', acceptanceStatus: 'pending_acceptance' };
  assert.equal(markerStyle.markerKey(point, 'construction', []), 'magenta');
  assert.equal(markerStyle.markerKey(point, 'acceptance', []), 'yellow');

  assert.equal(markerStyle.markerKey({ color: 'green' }, 'construction', []), 'green');
  assert.equal(markerStyle.markerKey({ color: 'temporary' }, 'construction', []), 'blue');
  assert.equal(markerStyle.markerKey({ color: 'red' }, 'construction', []), 'gray');
  assert.equal(markerStyle.markerKey({ color: 'blue', urgency: 'important' }, 'construction', []), 'orange');
  assert.equal(markerStyle.markerKey({ color: 'blue', urgency: 'minor' }, 'construction', []), 'yellow');
  assert.equal(markerStyle.markerKey({ color: 'unknown' }, 'construction', []), 'orange');

  assert.equal(markerStyle.markerKey({ acceptanceStatus: 'rectification_required' }, 'acceptance', []), 'orange');
  assert.equal(markerStyle.markerKey({ acceptanceStatus: 'accepted' }, 'acceptance', []), 'green');

  const rule = {
    markerKey: 'magenta',
    enabled: true,
    logic: 'and',
    conditions: [
      { field: 'color', value: 'GREEN' },
      { field: 'urgency', value: 'Important' }
    ]
  };
  assert.equal(markerStyle.markerKey({ color: 'green', urgency: 'important' }, 'construction', [rule]), 'magenta');
  assert.equal(markerStyle.markerKey({ color: 'green', urgency: 'minor' }, 'construction', [rule]), 'green');
  assert.equal(
    markerStyle.markerKey({ color: 'green', urgency: 'minor' }, 'construction', [
      Object.assign({}, rule, { logic: 'or' })
    ]),
    'magenta'
  );
  assert.equal(
    markerStyle.markerKey({ color: 'green', urgency: 'important' }, 'construction', [
      Object.assign({}, rule, { enabled: false })
    ]),
    'green'
  );
  assert.equal(
    markerStyle.markerKey({ color: 'green', urgency: 'important' }, 'construction', [
      Object.assign({}, rule, { conditions: [{ field: 'unknown', value: 'x' }] })
    ]),
    'green'
  );

  assert.deepEqual(markerStyle.resolveMarkerStyle('missing', {}), { outerHex: '#6B7280', innerHex: '#D1D5DB' });
  assert.deepEqual(
    markerStyle.resolveMarkerStyle('green', { green: { outer: '#111111', inner: '#222222' } }),
    { outerHex: '#111111', innerHex: '#222222' }
  );
});

test('point model searches name, reporter, remark and localized status', () => {
  const statuses = pointModel.normalizeStatuses(null);
  const points = [
    pointModel.normalizePoint({
      id: '1', name: 'Alpha', reporter: '张三', remark: '光缆下垂', color: 'green',
      urgency: 'minor', lng: 111.9, lat: 25.5, created_at: '2026-01-01T00:00:01.000Z'
    }),
    pointModel.normalizePoint({
      id: '2', name: 'Beta', reporter: '李四', remark: 'ABC 隐患', color: 'yellow',
      urgency: 'urgent', lng: 111.95, lat: 25.55, created_at: '2026-01-01T00:00:02.000Z'
    }),
    pointModel.normalizePoint({
      id: '3', name: 'Gamma', reporter: '王五', color: 'red', urgency: 'important',
      lng: 111.96, lat: 25.56, created_at: '2026-01-01T00:00:03.000Z'
    })
  ];
  assert.deepEqual(pointModel.filterPoints(points, 'abc', 'construction', statuses).map(function (p) { return p.id; }), ['2']);
  assert.deepEqual(pointModel.filterPoints(points, '张三', 'construction', statuses).map(function (p) { return p.id; }), ['1']);
  assert.deepEqual(pointModel.filterPoints(points, '无法完工', 'construction', statuses).map(function (p) { return p.id; }), ['3']);

  assert.equal(pointModel.statusLabel(points[0], 'construction', statuses), '已完工');
  assert.equal(pointModel.listMeta(points[0], 'construction', statuses), '已完工 · 待派单');
  assert.equal(pointModel.listMeta(points[0], 'acceptance', statuses), '待验收');
  assert.equal(pointModel.searchMeta(points[0], 'acceptance', statuses), '待派单 · 待验收');
  assert.equal(pointModel.toListRow(points[0], 'construction', statuses, markerStyle.DEFAULT_MARKER_COLORS, []).statusColor, '#4CAF50');
});

test('map search results sort newest first and cap at 50', () => {
  const statuses = pointModel.normalizeStatuses(null);
  const points = [];
  for (let index = 0; index < 60; index += 1) {
    points.push(pointModel.normalizePoint({
      id: String(index),
      name: '隐患点位',
      color: 'green',
      urgency: 'minor',
      lng: 111.9,
      lat: 25.5,
      created_at: '2026-01-01T00:00:' + String(index).padStart(2, '0') + '.000Z'
    }));
  }
  const results = pointModel.searchResults(points, '隐患', 'construction', statuses, 50);
  assert.equal(results.length, 50);
  assert.equal(results[0].id, '59');
  assert.equal(results[49].id, '10');
});

test('map display config accepts snake_case server payloads and clamps zoom', () => {
  const display = pointModel.normalizeMapDisplay({
    label_hide_zoom_threshold: 9,
    viewport_culling_threshold: 200,
    always_show_labels: true,
    default_zoom: 99
  });
  assert.equal(display.label_hide_zoom_threshold, 9);
  assert.equal(display.viewport_culling_threshold, 200);
  assert.equal(display.always_show_labels, true);
  assert.equal(display.default_zoom, 20);

  assert.deepEqual(pointModel.normalizeMapDisplay(null), {
    zoom_indicator_visible: true,
    label_hide_zoom_threshold: 11,
    viewport_culling_threshold: 150,
    always_show_labels: false,
    default_zoom: 12
  });
});

test('marker icon colors parse and fallback images exist', () => {
  assert.deepEqual(markerIcons.parseHexColor('#4CAF50'), { r: 76, g: 175, b: 80 });
  assert.deepEqual(markerIcons.parseHexColor('0f0'), { r: 0, g: 255, b: 0 });
  assert.deepEqual(markerIcons.parseHexColor('#11223344'), { r: 17, g: 34, b: 51 });
  assert.deepEqual(markerIcons.parseHexColor('not-a-color', { r: 1, g: 2, b: 3 }), { r: 1, g: 2, b: 3 });
  assert.equal(markerIcons.fallbackMarkerIcon('green'), '/assets/markers/pin_green.png');
  assert.equal(markerIcons.fallbackMarkerIcon('unknown'), '/assets/markers/pin_orange.png');

  let arcs = 0;
  const ctx = {
    clearRect: function () {}, save: function () {}, restore: function () {},
    beginPath: function () {}, fill: function () {}, closePath: function () {},
    moveTo: function () {}, lineTo: function () {}, quadraticCurveTo: function () {},
    arc: function () { arcs += 1; }
  };
  assert.equal(markerIcons.drawMarkerIcon(ctx, { outerHex: '#4CAF50', innerHex: '#7BC67E' }), true);
  assert.ok(arcs >= 2);
});

test('marker icon cache generates once and falls back when canvas is unavailable', () => {
  const style = { outerHex: '#4CAF50', innerHex: '#7BC67E' };
  const unavailable = new markerIcons.MarkerIconCache({ createCanvas: function () { return null; } });
  assert.equal(unavailable.get(style, 'green'), '/assets/markers/pin_green.png');
  assert.equal(unavailable.get(style, 'green'), '/assets/markers/pin_green.png');

  const canvas = {
    width: 0,
    height: 0,
    getContext: function () {
      return {
        clearRect: function () {}, save: function () {}, restore: function () {},
        beginPath: function () {}, fill: function () {}, closePath: function () {},
        moveTo: function () {}, lineTo: function () {}, quadraticCurveTo: function () {},
        arc: function () {}
      };
    }
  };
  let generated = 0;
  const cache = new markerIcons.MarkerIconCache({
    createCanvas: function () { return canvas; },
    toTempFilePath: function (target, onSuccess) { onSuccess('/tmp/marker-green.png'); },
    onUpdate: function () { generated += 1; }
  });
  assert.equal(cache.get(style, 'green'), '/assets/markers/pin_green.png');
  assert.equal(cache.get(style, 'green'), '/tmp/marker-green.png');
  assert.equal(generated, 1);
  assert.equal(cache.has(style), true);
});

test('bundled marker and icon assets have expected sizes', () => {
  const markerKeys = ['green', 'yellow', 'blue', 'orange', 'magenta', 'gray'];
  markerKeys.forEach(function (key) {
    const size = pngSize(path.join(assetsDir, 'markers', 'pin_' + key + '.png'));
    assert.deepEqual(size, { width: 51, height: 96 });
  });
  const icons = [
    'map', 'map-active', 'list', 'list-active', 'settings', 'search', 'filter',
    'filter-active', 'refresh', 'locate', 'person', 'photo', 'chevron', 'close', 'pin-slash'
  ];
  icons.forEach(function (name) {
    assert.deepEqual(pngSize(path.join(assetsDir, 'icons', name + '.png')), { width: 96, height: 96 });
  });
});

test('home WXML mirrors iOS list, empty state, FABs and filter sheet', () => {
  assert.match(pageWxml, /class="point-row"/);
  assert.match(pageWxml, /item\.statusColor/);
  assert.match(pageWxml, /item\.reporterText/);
  assert.match(pageWxml, /item\.imageCount/);
  assert.match(pageJs, /没有匹配的点位/);
  assert.match(pageJs, /暂无点位/);
  assert.match(pageWxml, /可调整筛选条件或下拉刷新/);
  assert.match(pageWxml, /class="fab fab-primary"/);
  assert.match(pageWxml, /wx:if="\{\{canCreate\}\}"/);
  assert.match(pageWxml, /bindtap="locateMe"/);
  assert.match(pageWxml, /class="filter-mask"/);
  assert.match(pageWxml, /bindchange="onFilterToggle"/);
  assert.match(pageWxml, /bindtap="applyFilters"/);
  assert.match(pageWxml, /bindtap="clearFilterDraft"/);
  assert.match(pageWxss, /\.controls-overlay/);
  assert.match(pageWxss, /\.filter-sheet/);
  assert.match(pageWxss, /safe-area-inset-bottom/);
});

test('page refresh covers mode changes and returning from CRUD pages', () => {
  assert.match(pageJs, /onShow: function \(\) \{[\s\S]*this\.refresh\(\);/);
  assert.match(pageJs, /从详情\/表单返回时刷新/);
  assert.match(pageJs, /changeMode: function \(event\)[\s\S]*this\.refresh\(\);/);
  assert.match(pageJs, /applyFilters: function \(\)[\s\S]*this\.refresh\(\);/);
  assert.match(pageJs, /onPullRefresh: function \(\)/);
  assert.match(pageWxml, /refresher-enabled="\{\{true\}\}"/);
});

test('every home WXML event handler is defined on the page config', () => {
  const handlers = {};
  pageWxml.replace(/\b(?:bind|catch)[a-z]+="([A-Za-z_$][\w$]*)"/g, function (_, name) {
    handlers[name] = true;
    return _;
  });
  const names = Object.keys(handlers);
  assert.ok(names.length >= 10, 'expected event handlers in home WXML');
  names.forEach(function (name) {
    assert.match(pageJs, new RegExp('\\b' + name + ':\\s*function'), 'missing handler ' + name);
  });
});


test('home page lifecycle wires map, list, filters, mode and detail navigation', async () => {
  const Module = require('node:module');
  const apiCalls = [];
  const navigation = [];
  const store = {};
  const points = [
    {
      id: 'p1', name: '一号隐患', color: 'green', urgency: 'important',
      lng: 111.94, lat: 25.58, acceptance_status: 'pending_acceptance',
      reporter: '张三', remark: '光缆下垂', image_count: 3,
      created_at: '2026-01-01T00:00:00Z'
    },
    {
      id: 'p2', name: '二号隐患', color: 'red', urgency: 'urgent',
      lng: 111.95, lat: 25.59, acceptance_status: 'accepted',
      reporter: '李四', image_count: 0, created_at: '2026-01-02T00:00:00Z'
    }
  ];
  const stubApi = {
    request: function (url) {
      apiCalls.push(url);
      if (url.indexOf('view_mode=acceptance') >= 0) {
        return Promise.resolve([{
          id: 'a1', name: '验收点', color: 'blue', urgency: 'minor',
          lng: 111.95, lat: 25.58, acceptance_status: 'rectification_required',
          created_at: '2026-01-03T00:00:00Z'
        }]);
      }
      return Promise.resolve(points);
    }
  };
  const stubPermissions = {
    canUseMode: function () { return true; },
    can: function (mode, action) { return action === 'create'; },
    writableFields: function (mode, action) {
      return action === 'create' ? ['name', 'lng', 'lat', 'color'] : [];
    }
  };
  const app = {
    globalData: {
      mode: 'construction',
      user: { default_region: '宁远' },
      capabilities: {},
      bootstrap: {
        statuses: pointModel.FALLBACK_STATUSES,
        settings: {
          marker_colors: markerStyle.DEFAULT_MARKER_COLORS,
          marker_rules: [],
          map_display: pointModel.DEFAULT_MAP_DISPLAY,
          batches: ['第一批']
        }
      }
    },
    requireSession: function () { return true; },
    expireSession: function () {}
  };
  const wxStub = {
    getStorageSync: function (key) { return store[key]; },
    setStorageSync: function (key, value) { store[key] = value; },
    navigateTo: function (options) { navigation.push(options.url); },
    hideKeyboard: function () {}
  };

  const originalLoad = Module._load;
  const originalPage = global.Page;
  const originalGetApp = global.getApp;
  const originalWx = global.wx;
  let config = null;
  let page = null;

  try {
    Module._load = function (request) {
      if (request.indexOf('/lib/api') >= 0) return stubApi;
      if (request.indexOf('/lib/permissions') >= 0) return stubPermissions;
      return originalLoad.apply(this, arguments);
    };
    global.Page = function (value) { config = value; };
    global.getApp = function () { return app; };
    global.wx = wxStub;

    const pagePath = path.join(homeDir, 'index.js');
    delete require.cache[require.resolve(pagePath)];
    require(pagePath);
    assert.ok(config, 'home Page config registered');

    page = {};
    Object.keys(config).forEach(function (key) { page[key] = config[key]; });
    page.data = JSON.parse(JSON.stringify(config.data));
    page.setData = function (update) {
      Object.keys(update).forEach(function (key) { page.data[key] = update[key]; });
    };

    page.onLoad();
    await new Promise(function (resolve) { setTimeout(resolve, 120); });

    assert.equal(page.data.mode, 'construction');
    assert.equal(page.data.latitude, 25.5859);
    assert.equal(page.data.longitude, 111.9409);
    assert.equal(page.data.scale, 12);
    assert.equal(page.data.canCreate, true);
    assert.equal(page.data.listRows.length, 0);
    assert.equal(page.data.markers.length, 2);
    assert.ok(page.data.markers[0].label, 'labels visible at default zoom');
    assert.ok(apiCalls[0].indexOf('/api/points?view_mode=construction') === 0);

    app.globalData.focusPoint = { id: 'p1', latitude: 25.58, longitude: 111.94 };
    page.onShow();
    await new Promise(function (resolve) { setTimeout(resolve, 120); });
    assert.equal(app.globalData.focusPoint, null);
    assert.equal(page.data.view, 'map');
    assert.equal(page.data.scale, 15);
    assert.ok(Math.abs(page.data.latitude - 25.58) > 0.001);

    page.switchTab({ currentTarget: { dataset: { view: 'list' } } });
    assert.equal(page.data.view, 'list');
    assert.equal(page.data.listRows.length, 2);
    assert.equal(page.data.searchPlaceholder, '名称、上报人、备注或状态');
    page.openFilters();
    assert.deepEqual(page.data.filterSections.map(function (section) { return section.title; }), ['进度状态', '派单状态', '批次']);
    page.onFilterRowTap({ currentTarget: { dataset: { section: 'colors', key: 'green' } } });
    page.applyFilters();
    await new Promise(function (resolve) { setTimeout(resolve, 60); });
    assert.ok(apiCalls[apiCalls.length - 1].indexOf('color=green') >= 0);

    page.changeMode({ currentTarget: { dataset: { mode: 'acceptance' } } });
    await new Promise(function (resolve) { setTimeout(resolve, 120); });
    assert.equal(page.data.mode, 'acceptance');
    assert.equal(app.globalData.mode, 'acceptance');
    assert.equal(store['gis.viewMode.v1'], 'acceptance');
    assert.equal(page.data.listRows.length, 1);
    assert.equal(page.data.listRows[0].meta, '验收需整改');

    page.switchTab({ currentTarget: { dataset: { view: 'map' } } });
    page.onRegionChange({
      detail: {
        type: 'end', causedBy: 'drag', scale: 9,
        region: { southwest: { latitude: 25.5, longitude: 111.9 }, northeast: { latitude: 25.7, longitude: 112.0 } }
      }
    });
    await new Promise(function (resolve) { setTimeout(resolve, 90); });
    assert.equal(page.data.scale, 9);
    assert.equal(page.data.markers[0].label, undefined);

    page.navigateToDetail('p1');
    page.createPoint();
    page.openSettings();
    assert.deepEqual(navigation, [
      '/pages/detail/index?id=p1&mode=acceptance',
      '/pages/form/index?mode=acceptance',
      '/pages/settings/index'
    ]);
    page.onUnload();
  } finally {
    Module._load = originalLoad;
    global.Page = originalPage;
    global.getApp = originalGetApp;
    global.wx = originalWx;
  }
});
