const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const indexHtml = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const styleCss = fs.readFileSync(path.join(root, 'public', 'css', 'style.css'), 'utf8');
const appJs = fs.readFileSync(path.join(root, 'public', 'js', 'app.js'), 'utf8');

function sliceFunction(source, startMarker, endMarker) {
    const start = source.indexOf(startMarker);
    assert.notEqual(start, -1, `Missing start marker: ${startMarker}`);
    const end = source.indexOf(endMarker, start);
    assert.notEqual(end, -1, `Missing end marker: ${endMarker}`);
    return source.slice(start, end);
}

test('satellite toggle sits between mode toggle and theme toggle with updated asset versions', () => {
    const topActionsMatch = indexHtml.match(/<div class="map-top-actions">([\s\S]*?)<\/div>/);
    assert.ok(topActionsMatch, 'Missing .map-top-actions container');
    const topActions = topActionsMatch[1];

    const modeIdx = topActions.indexOf('id="modeToggleBtn"');
    const satIdx = topActions.indexOf('id="satelliteToggleBtn"');
    const themeIdx = topActions.indexOf('id="themeToggle"');
    assert.ok(modeIdx !== -1 && satIdx !== -1 && themeIdx !== -1);
    assert.ok(modeIdx < satIdx && satIdx < themeIdx, 'Satellite toggle must sit strictly between mode and theme toggles');
    assert.match(topActions, /id="satelliteToggleBtn"[^>]*type="button"[^>]*aria-pressed="false"/);
    assert.match(indexHtml, /css\/style\.css\?v=0\.3\.5-web2/);
    assert.match(indexHtml, /js\/app\.js\?v=0\.3\.5-web2/);
    assert.match(styleCss, /\.satellite-toggle-btn\.active/);
    assert.match(styleCss, /\.batch-overflow-clear/);
});

test('isPointInViewport and refreshVisibleMarkers pass AMap.LngLat and guard null bounds', () => {
    class MockLngLat {
        constructor(lng, lat) {
            this.lng = lng;
            this.lat = lat;
        }
    }

    const added = [];
    const removed = [];
    let currentBounds = {
        // Strictly reject raw [lng, lat] arrays, mimicking AMap 2.0 runtime behavior.
        contains(target) {
            return target instanceof MockLngLat &&
                target.lng >= 111.9 && target.lng <= 112.1 &&
                target.lat >= 25.35 && target.lat <= 25.5;
        }
    };

    const point = {
        id: '08Hwtx1dpNzaP9qU',
        name: '桥头GP-桥头GF01',
        lng: 112.018603,
        lat: 25.409508,
        acceptance_status: 'rectification_required'
    };

    const code = [
        sliceFunction(appJs, 'const x_PI =', 'function resetGcjConversionOption'),
        sliceFunction(appJs, '// 构造与高德地图 Bounds.contains', '// 防抖版视口刷新'),
        'globalThis.__api = { isPointInViewport, refreshVisibleMarkers };'
    ].join('\n');

    const context = {
        AMap: { LngLat: MockLngLat },
        map: {
            getBounds: () => currentBounds,
            add: items => added.push(...items),
            remove: items => removed.push(...items)
        },
        viewportCullingEnabled: true,
        allLoadedPoints: [point],
        markers: [],
        markersById: new Map(),
        pinnedPointIds: new Set(),
        createMarker: p => ({
            point: p,
            getPosition: () => new MockLngLat(p.lng, p.lat)
        })
    };
    context.globalThis = context;
    vm.runInNewContext(code, context);

    assert.equal(context.__api.isPointInViewport(point, currentBounds), true);
    assert.equal(context.__api.isPointInViewport({ lng: 'bad', lat: 25.4 }, currentBounds), false);
    assert.equal(context.__api.isPointInViewport(point, null), true);

    context.__api.refreshVisibleMarkers();
    assert.equal(added.length, 1);
    assert.equal(added[0].point.id, '08Hwtx1dpNzaP9qU');

    // Null bounds must not throw or remove existing markers.
    currentBounds = null;
    context.__api.refreshVisibleMarkers();
    assert.equal(removed.length, 0);
});

test('batch filter preserves state before settings load, prunes stale entries, and supports unassigned points', async () => {
    const storage = new Map([['gis_filter_batches', JSON.stringify(['26年5月', '已删除批次'])]]);
    const localStorage = {
        getItem: key => (storage.has(key) ? storage.get(key) : null),
        setItem: (key, value) => storage.set(key, String(value))
    };

    const row = { style: {} };
    const container = { innerHTML: '' };
    const apiCalls = [];

    const code = [
        'let batches = [];',
        'let batchesLoaded = false;',
        'const UNASSIGNED_BATCH_FILTER = "__gis_unassigned_batch__";',
        'const FILTER_STORAGE_KEYS = { batch: "gis_filter_batches" };',
        'let currentColorFilters = new Set(["pending_acceptance", "rectification_required", "accepted"]);',
        'let currentUrgencyFilters = new Set();',
        'let currentBatchFilters = new Set();',
        'let currentTagFilters = new Set();',
        'let pointLoadRevision = 0;',
        'let currentUser = { id: "u1" };',
        'let isPasswordChangeRequired = false;',
        'let watermarkMode = false;',
        'let allLoadedPoints = [];',
        'let viewportCullingEnabled = false;',
        'let mapDisplayConfig = { viewport_culling_threshold: 100 };',
        'let map = {};',
        sliceFunction(appJs, 'function loadFilterSetFromStorage', 'function getProgressFilterStorageKey'),
        sliceFunction(appJs, 'function resetBatchFiltersForMode', 'function getActiveProgressOptions'),
        sliceFunction(appJs, 'function filterVisiblePointsByActiveFilters', 'function getCurrentProgressLabel'),
        sliceFunction(appJs, 'function renderBatchFilters', '// 移动端：批次按钮'),
        sliceFunction(appJs, 'async function loadPoints', 'function getPointFocusZoom'),
        'globalThis.__api = {',
        '  setBatches(next, loaded) { batches = next; batchesLoaded = loaded; },',
        '  getBatchFilters() { return Array.from(currentBatchFilters); },',
        '  resetBatchFiltersForMode, pruneBatchFilters, filterVisiblePointsByActiveFilters,',
        '  renderBatchFilters, loadPoints,',
        '  UNASSIGNED_BATCH_FILTER',
        '};'
    ].join('\n');

    const context = {
        localStorage,
        document: {
            getElementById(id) {
                if (id === 'batchFilterRow') return row;
                if (id === 'batchFilterButtons') return container;
                return null;
            }
        },
        api: {
            token: 'tok',
            async getPoints(color, urgency, batch) {
                apiCalls.push({ color, urgency, batch });
                return [
                    { id: '1', name: '桥头GP-桥头GF01', acceptance_status: 'rectification_required', batch: '' },
                    { id: '2', name: '五月点位', acceptance_status: 'accepted', batch: '26年5月' },
                    { id: '3', name: '六月点位', acceptance_status: 'accepted', batch: '26年6月' }
                ];
            }
        },
        isAcceptanceMode: () => true,
        normalizeAcceptanceStatus: v => v,
        resolveUrgencyForColor: (_c, u) => u,
        hasActiveMapFilterSelection: () => true,
        canUseWatermarkMode: () => true,
        clearMarkers: () => {},
        refreshVisibleMarkers: () => {},
        updateLabelVisibility: () => {},
        showToast: () => {},
        escapeHtml: s => String(s),
        buildTwoLineLabel: s => s,
        relocateBatchControls: () => {},
        filterBatchOverflowItems: () => {}
    };
    context.globalThis = context;
    vm.runInNewContext(code, context);

    const plain = value => JSON.parse(JSON.stringify(value));

    // Before settings load, renderBatchFilters must NOT wipe memory or localStorage.
    context.__api.resetBatchFiltersForMode('construction');
    assert.deepEqual(plain(context.__api.getBatchFilters()), ['26年5月', '已删除批次']);
    context.__api.renderBatchFilters();
    assert.deepEqual(plain(context.__api.getBatchFilters()), ['26年5月', '已删除批次']);
    assert.deepEqual(JSON.parse(storage.get('gis_filter_batches')), ['26年5月', '已删除批次']);

    // After settings load, stale batch names are pruned and persisted.
    context.__api.setBatches(['26年5月', '26年6月'], true);
    context.__api.pruneBatchFilters();
    assert.deepEqual(plain(context.__api.getBatchFilters()), ['26年5月']);
    assert.deepEqual(JSON.parse(storage.get('gis_filter_batches')), ['26年5月']);

    const samplePoints = [
        { id: '1', name: '桥头GP-桥头GF01', acceptance_status: 'rectification_required' },
        { id: '2', name: '五月点位', acceptance_status: 'accepted', batch: '26年5月' },
        { id: '3', name: '六月点位', acceptance_status: 'accepted', batch: '26年6月' }
    ];
    // Named batch alone excludes unassigned point.
    assert.deepEqual(plain(context.__api.filterVisiblePointsByActiveFilters(samplePoints).map(p => p.id)), ['2']);

    // Selecting "未指定批次" alongside a named batch requests unfiltered points from server and keeps both.
    storage.set('gis_filter_batches', JSON.stringify(['26年5月', context.__api.UNASSIGNED_BATCH_FILTER]));
    context.__api.resetBatchFiltersForMode('acceptance');
    await context.__api.loadPoints();
    assert.deepEqual(plain(apiCalls[0].batch), []);
    assert.deepEqual(
        plain(context.__api.filterVisiblePointsByActiveFilters(samplePoints).map(p => p.id)),
        ['1', '2']
    );

    // Selecting "未指定批次" alone keeps only empty-batch points like 桥头GP-桥头GF01.
    storage.set('gis_filter_batches', JSON.stringify([context.__api.UNASSIGNED_BATCH_FILTER]));
    context.__api.resetBatchFiltersForMode('acceptance');
    await context.__api.loadPoints();
    assert.deepEqual(plain(apiCalls[1].batch), []);
    assert.deepEqual(
        plain(context.__api.filterVisiblePointsByActiveFilters(samplePoints).map(p => p.id)),
        ['1']
    );

    // When configured batches become empty after loading, clear both memory and storage.
    context.__api.setBatches([], true);
    context.__api.renderBatchFilters();
    assert.deepEqual(plain(context.__api.getBatchFilters()), []);
    assert.deepEqual(JSON.parse(storage.get('gis_filter_batches')), []);
});

test('satellite toggle defaults to standard, preserves satellite on theme change, and restores theme style when turned off', () => {
    const classSet = new Set();
    const attrs = {};
    const button = {
        title: '切换卫星地图',
        classList: {
            toggle(name, force) {
                if (force) classSet.add(name);
                else classSet.delete(name);
            }
        },
        setAttribute(k, v) { attrs[k] = v; }
    };
    const docAttrs = { 'data-theme': 'dark' };
    const mapOps = [];
    const toasts = [];
    class MockSatellite {}
    class MockRoadNet {}

    const code = [
        'let map = null;',
        'let isSatelliteMap = false;',
        'let satelliteLayers = [];',
        sliceFunction(appJs, 'function normalizeTheme', '// Initialize theme from localStorage'),
        'globalThis.__api = {',
        '  applyTheme, toggleSatelliteMap, applyMapLayerMode, updateSatelliteToggleButton,',
        '  setMap(m) { map = m; },',
        '  isSatellite() { return isSatelliteMap; }',
        '};'
    ].join('\n');

    const context = {
        AMap: { TileLayer: { Satellite: MockSatellite, RoadNet: MockRoadNet } },
        document: {
            documentElement: {
                getAttribute: k => docAttrs[k] || null,
                setAttribute: (k, v) => { docAttrs[k] = v; }
            },
            getElementById: id => (id === 'satelliteToggleBtn' ? button : null)
        },
        localStorage: { setItem: () => {} },
        showToast: (msg, type) => toasts.push({ msg, type })
    };
    context.globalThis = context;
    vm.runInNewContext(code, context);

    const mockMap = {
        add: layers => mapOps.push({ op: 'add', types: layers.map(l => l.constructor.name) }),
        remove: layers => mapOps.push({ op: 'remove', types: layers.map(l => l.constructor.name) }),
        setMapStyle: style => mapOps.push({ op: 'style', style })
    };

    // Toggle before map initializes, then apply on init.
    context.__api.toggleSatelliteMap();
    assert.equal(context.__api.isSatellite(), true);
    assert.equal(attrs['aria-pressed'], 'true');
    assert.equal(classSet.has('active'), true);

    const plain = value => JSON.parse(JSON.stringify(value));

    context.__api.setMap(mockMap);
    context.__api.applyMapLayerMode();
    assert.deepEqual(plain(mapOps), [{ op: 'add', types: ['MockSatellite', 'MockRoadNet'] }]);

    // Theme change during satellite mode must update UI theme without overriding satellite map.
    context.__api.applyTheme('light');
    assert.equal(docAttrs['data-theme'], 'light');
    assert.equal(mapOps.length, 1);

    // Turning satellite off removes layers and reapplies the current light theme style.
    context.__api.toggleSatelliteMap();
    assert.equal(context.__api.isSatellite(), false);
    assert.equal(attrs['aria-pressed'], 'false');
    assert.equal(classSet.has('active'), false);
    assert.equal(button.title, '切换卫星地图');
    assert.deepEqual(plain(mapOps.slice(1)), [
        { op: 'remove', types: ['MockSatellite', 'MockRoadNet'] },
        { op: 'style', style: 'normal' }
    ]);

    // Missing SDK layer on a fresh session resets active state cleanly instead of getting stuck.
    const freshAttrs = {};
    const freshButton = {
        title: '切换卫星地图',
        classList: { toggle() {} },
        setAttribute(k, v) { freshAttrs[k] = v; }
    };
    const freshToasts = [];
    const freshContext = {
        AMap: {},
        document: {
            documentElement: { getAttribute: () => 'light', setAttribute() {} },
            getElementById: id => (id === 'satelliteToggleBtn' ? freshButton : null)
        },
        localStorage: { setItem: () => {} },
        showToast: (msg, type) => freshToasts.push({ msg, type })
    };
    freshContext.globalThis = freshContext;
    vm.runInNewContext(code, freshContext);
    freshContext.__api.setMap(mockMap);
    freshContext.__api.toggleSatelliteMap();
    assert.equal(freshContext.__api.isSatellite(), false);
    assert.equal(freshAttrs['aria-pressed'], 'false');
    assert.equal(freshToasts.length, 1);
});
