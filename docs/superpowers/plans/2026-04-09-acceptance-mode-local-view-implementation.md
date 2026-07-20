# Acceptance Mode Local View Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an admin-only, session-local acceptance mode that keeps construction mode intact while introducing independent acceptance progress, acceptance-only media/workload UI, and mode-aware map/admin/export behavior.

**Architecture:** Keep a single point record model and add acceptance-specific fields plus visibility flags instead of creating a second point table. Put the risky rules behind small shared helpers first: one helper for local mode and acceptance statuses, one helper for fixed workload fields and export columns, one helper for point visibility defaults/update rules, then wire those helpers into the routes, map page, and admin console.

**Tech Stack:** Node.js, Express, NeDB, plain HTML/CSS/JavaScript, Node test runner

---

## File Map

- `E:/Documents/Code/gis-app/lib/acceptance-mode.js`
  Defines the allowed local view modes and the three acceptance statuses plus normalization helpers used by the backend tests.
- `E:/Documents/Code/gis-app/lib/acceptance-workload.js`
  Owns the fixed 38-row workload definition, numeric normalization, and export-column generation.
- `E:/Documents/Code/gis-app/lib/point-mode-record.js`
  Owns point-level visibility defaults and update rules for `visible_in_construction`, `visible_in_acceptance`, and `acceptance_status`.
- `E:/Documents/Code/gis-app/lib/marker-assets.js`
  Extends marker asset selection so acceptance mode can map statuses directly to yellow/orange/green SVG pins.
- `E:/Documents/Code/gis-app/lib/point-export-media.js`
  Extends export media columns so acceptance mode can append `验收照片1/2/3`.
- `E:/Documents/Code/gis-app/tests/acceptance-mode.test.js`
  Locks local mode defaults, acceptance status normalization, and acceptance marker mapping.
- `E:/Documents/Code/gis-app/tests/acceptance-workload.test.js`
  Locks the fixed workload list, validation rules, and export defaults.
- `E:/Documents/Code/gis-app/tests/point-mode-record.test.js`
  Locks create/update/import visibility behavior, especially the “已完工自动勾选验收可见” rule.
- `E:/Documents/Code/gis-app/tests/marker-assets.test.js`
  Extends existing SVG mapping coverage for acceptance mode.
- `E:/Documents/Code/gis-app/tests/point-export-media.test.js`
  Extends existing media export coverage to the acceptance stage.
- `E:/Documents/Code/gis-app/routes/points.js`
  Applies mode-aware filtering, create/update/import defaults, acceptance media handling, and acceptance-mode export columns.
- `E:/Documents/Code/gis-app/public/js/api.js`
  Carries the current `view_mode` in all point APIs and exposes small browser helpers for the current mode.
- `E:/Documents/Code/gis-app/public/js/view-mode.js`
  Browser-side session helpers for the local admin mode toggle, shared by map and admin pages.
- `E:/Documents/Code/gis-app/public/js/acceptance-workload.js`
  Browser-side fixed workload config and numeric validation helpers for the scrollable workload editor.
- `E:/Documents/Code/gis-app/public/js/app.js`
  Switches map/detail/edit behavior between construction and acceptance mode, including acceptance workload entry and acceptance media.
- `E:/Documents/Code/gis-app/public/js/admin.js`
  Keeps the console on the same local mode, adds the acceptance-visibility checkbox column in construction mode, and makes exports mode-aware.
- `E:/Documents/Code/gis-app/public/index.html`
  Adds the map-page mode toggle, acceptance-only workload modal scaffolding, and acceptance media sections.
- `E:/Documents/Code/gis-app/public/admin.html`
  Adds the admin-page mode toggle hook and any mode-aware table/export markup hooks.
- `E:/Documents/Code/gis-app/public/css/style.css`
  Styles the mode toggle, acceptance-mode filter layout, acceptance workload modal, and acceptance media sections.
- `E:/Documents/Code/gis-app/public/css/admin.css`
  Styles the admin mode toggle, the construction-only acceptance-visibility checkbox column, and mobile/admin mode-specific table layouts.

### Task 1: Lock shared acceptance-mode rules before wiring the UI

**Files:**
- Create: `E:/Documents/Code/gis-app/lib/acceptance-mode.js`
- Create: `E:/Documents/Code/gis-app/tests/acceptance-mode.test.js`
- Modify: `E:/Documents/Code/gis-app/lib/marker-assets.js`
- Modify: `E:/Documents/Code/gis-app/tests/marker-assets.test.js`

- [ ] **Step 1: Write the failing acceptance-mode test file**

```js
const test = require('node:test');
const assert = require('node:assert/strict');

const {
    VIEW_MODES,
    DEFAULT_VIEW_MODE,
    ACCEPTANCE_STATUS_ORDER,
    ACCEPTANCE_STATUS_LABELS,
    normalizeViewMode,
    normalizeAcceptanceStatus
} = require('../lib/acceptance-mode');

test('falls back to construction mode for empty or invalid values', () => {
    assert.deepEqual(VIEW_MODES, ['construction', 'acceptance']);
    assert.equal(DEFAULT_VIEW_MODE, 'construction');
    assert.equal(normalizeViewMode(), 'construction');
    assert.equal(normalizeViewMode('unknown'), 'construction');
    assert.equal(normalizeViewMode('acceptance'), 'acceptance');
});

test('normalizes the three fixed acceptance statuses', () => {
    assert.deepEqual(ACCEPTANCE_STATUS_ORDER, [
        'pending_acceptance',
        'rectification_required',
        'accepted'
    ]);
    assert.deepEqual(ACCEPTANCE_STATUS_LABELS, {
        pending_acceptance: '待验收',
        rectification_required: '验收需整改',
        accepted: '验收通过'
    });
    assert.equal(normalizeAcceptanceStatus('待验收'), 'pending_acceptance');
    assert.equal(normalizeAcceptanceStatus('验收需整改'), 'rectification_required');
    assert.equal(normalizeAcceptanceStatus('验收通过'), 'accepted');
});
```

- [ ] **Step 2: Run the new acceptance-mode test file to verify it fails**

Run: `node --test tests/acceptance-mode.test.js`  
Expected: FAIL because `lib/acceptance-mode.js` does not exist yet

- [ ] **Step 3: Implement the shared acceptance-mode helper**

```js
const VIEW_MODES = ['construction', 'acceptance'];
const DEFAULT_VIEW_MODE = 'construction';
const ACCEPTANCE_STATUS_ORDER = [
    'pending_acceptance',
    'rectification_required',
    'accepted'
];
const ACCEPTANCE_STATUS_LABELS = {
    pending_acceptance: '待验收',
    rectification_required: '验收需整改',
    accepted: '验收通过'
};
const ACCEPTANCE_STATUS_LABEL_TO_VALUE = {
    待验收: 'pending_acceptance',
    验收需整改: 'rectification_required',
    验收通过: 'accepted'
};

function normalizeViewMode(value, fallback = DEFAULT_VIEW_MODE) {
    const mode = String(value || '').trim().toLowerCase();
    return VIEW_MODES.includes(mode) ? mode : fallback;
}

function normalizeAcceptanceStatus(value, fallback = 'pending_acceptance') {
    const text = String(value || '').trim();
    const lower = text.toLowerCase();
    if (ACCEPTANCE_STATUS_ORDER.includes(lower)) {
        return lower;
    }
    return ACCEPTANCE_STATUS_LABEL_TO_VALUE[text] || fallback;
}

module.exports = {
    VIEW_MODES,
    DEFAULT_VIEW_MODE,
    ACCEPTANCE_STATUS_ORDER,
    ACCEPTANCE_STATUS_LABELS,
    normalizeViewMode,
    normalizeAcceptanceStatus
};
```

- [ ] **Step 4: Extend marker-assets coverage for acceptance-mode icon mapping**

Add this test block to `tests/marker-assets.test.js`:

```js
const {
    ACCEPTANCE_MARKER_ASSET_BY_STATUS,
    getMarkerAssetForAcceptanceStatus
} = require('../lib/marker-assets');

test('maps acceptance statuses to yellow/orange/green pins', () => {
    assert.deepEqual(ACCEPTANCE_MARKER_ASSET_BY_STATUS, {
        pending_acceptance: '/assets/markers/pin_yellow.svg',
        rectification_required: '/assets/markers/pin_orange.svg',
        accepted: '/assets/markers/pin_green.svg'
    });
    assert.equal(
        getMarkerAssetForAcceptanceStatus('pending_acceptance'),
        '/assets/markers/pin_yellow.svg'
    );
    assert.equal(
        getMarkerAssetForAcceptanceStatus('rectification_required'),
        '/assets/markers/pin_orange.svg'
    );
    assert.equal(
        getMarkerAssetForAcceptanceStatus('accepted'),
        '/assets/markers/pin_green.svg'
    );
});
```

Then update `lib/marker-assets.js`:

```js
const { normalizeAcceptanceStatus } = require('./acceptance-mode');

const ACCEPTANCE_MARKER_ASSET_BY_STATUS = {
    pending_acceptance: '/assets/markers/pin_yellow.svg',
    rectification_required: '/assets/markers/pin_orange.svg',
    accepted: '/assets/markers/pin_green.svg'
};

function getMarkerAssetForAcceptanceStatus(status) {
    return ACCEPTANCE_MARKER_ASSET_BY_STATUS[
        normalizeAcceptanceStatus(status, 'pending_acceptance')
    ];
}

module.exports = {
    MARKER_ICON_SIZE,
    MARKER_ANCHOR_RATIO,
    MARKER_ASSET_BY_URGENCY,
    ACCEPTANCE_MARKER_ASSET_BY_STATUS,
    getMarkerAssetForUrgency,
    getMarkerAssetForAcceptanceStatus,
    getMarkerOffset
};
```

- [ ] **Step 5: Run the shared mode and marker tests together**

Run: `node --test tests/acceptance-mode.test.js tests/marker-assets.test.js`  
Expected: PASS

### Task 2: Lock the fixed acceptance workload definition and acceptance export columns

**Files:**
- Create: `E:/Documents/Code/gis-app/lib/acceptance-workload.js`
- Create: `E:/Documents/Code/gis-app/tests/acceptance-workload.test.js`
- Modify: `E:/Documents/Code/gis-app/lib/point-export-media.js`
- Modify: `E:/Documents/Code/gis-app/tests/point-export-media.test.js`

- [ ] **Step 1: Write the failing acceptance-workload tests**

```js
const test = require('node:test');
const assert = require('node:assert/strict');

const {
    ACCEPTANCE_WORKLOAD_FIELDS,
    normalizeAcceptanceWorkload,
    buildAcceptanceWorkloadExportColumns
} = require('../lib/acceptance-workload');

test('keeps the fixed 38-row workload definition in order', () => {
    assert.equal(ACCEPTANCE_WORKLOAD_FIELDS.length, 38);
    assert.equal(ACCEPTANCE_WORKLOAD_FIELDS[0].label, '新建架空（公里）');
    assert.equal(ACCEPTANCE_WORKLOAD_FIELDS[37].label, '搬迁光交箱（座）');
});

test('normalizes empty values away and exports missing values as 0', () => {
    assert.deepEqual(normalizeAcceptanceWorkload({}), {});
    const exportColumns = buildAcceptanceWorkloadExportColumns({});
    assert.equal(exportColumns['新建架空（公里）'], 0);
    assert.equal(exportColumns['搬迁光交箱（座）'], 0);
});

test('keeps up to three decimals and rejects out-of-range values', () => {
    const normalized = normalizeAcceptanceWorkload({
        new_overhead_km: '12.345',
        steel_pipe_protection_m: '0.5'
    });
    assert.deepEqual(normalized, {
        new_overhead_km: 12.345,
        steel_pipe_protection_m: 0.5
    });
    assert.throws(() => normalizeAcceptanceWorkload({ new_overhead_km: '10000' }));
    assert.throws(() => normalizeAcceptanceWorkload({ new_overhead_km: '1.2345' }));
    assert.throws(() => normalizeAcceptanceWorkload({ new_overhead_km: '-1' }));
});
```

- [ ] **Step 2: Run the new acceptance-workload test file to verify it fails**

Run: `node --test tests/acceptance-workload.test.js`  
Expected: FAIL because `lib/acceptance-workload.js` does not exist yet

- [ ] **Step 3: Implement the fixed workload helper with the full 38-item definition**

```js
const ACCEPTANCE_WORKLOAD_FIELDS = [
    { key: 'new_overhead_km', label: '新建架空（公里）' },
    { key: 'new_steel_strand_without_pole_km', label: '新架钢绞线不立杆（公里）' },
    { key: 'no_steel_strand_no_pole_km', label: '不架钢绞线不立杆（公里）' },
    { key: 'pole_replace_upto_8m_count', label: '电杆更换（根）8米及以下' },
    { key: 'pole_replace_9m_plus_count', label: '电杆更换（根）9米及以上' },
    { key: 'pole_raise_count', label: '电杆升高（处）' },
    { key: 'hanger_wire_replace_km', label: '更换吊线（公里）' },
    { key: 'overhead_cable_remove_1_2_km', label: '架空光缆拆除（公里）1-2根' },
    { key: 'overhead_cable_remove_3_plus_km', label: '架空光缆拆除（公里）3根及以上' },
    { key: 'pole_route_remove_km', label: '杆路拆除（公里）' },
    { key: 'pole_numbering_count', label: '电杆编号（根）' },
    { key: 'replace_install_guy_wire_count', label: '更换安装拉线（根）' },
    { key: 'pier_reinforcement_count', label: '护墩加固（处）' },
    { key: 'pole_straighten_count', label: '电杆扶正（根）' },
    { key: 'duct_remediation_km_hole', label: '管道整治（公里.孔）' },
    { key: 'new_or_remodel_handhole_count', label: '新增改造人手井（个）' },
    { key: 'repair_handhole_count', label: '修复手井（个）' },
    { key: 'jacking_pipe_3_silicon_m', label: '顶管（米）3硅管' },
    { key: 'jacking_pipe_4_silicon_m', label: '顶管（米）4硅管' },
    { key: 'jacking_pipe_5_silicon_m', label: '顶管（米）5硅管' },
    { key: 'jacking_pipe_8_silicon_m', label: '顶管（米）8硅管' },
    { key: 'cross_road_steel_or_pe_pipe_m', label: '跨路埋设钢管或PE加强管（米）' },
    { key: 'duct_cable_recycle_km_strip', label: '管道光缆拆除回收（公里.条）' },
    { key: 'urban_route_warning_sign_count', label: '城区管道路由警示牌（处）' },
    { key: 'handhole_number_stainless_count', label: '人手井编号（个）不锈钢' },
    { key: 'handhole_number_cement_block_count', label: '人手井编号（个）水泥模块' },
    { key: 'reinforced_concrete_encasement_m3', label: '钢筋混凝土包封（立方米）' },
    { key: 'concrete_road_restore_m2', label: '破复混凝土路面（平方米）' },
    { key: 'asphalt_road_restore_m2', label: '破复沥青路面（平方米）' },
    { key: 'duct_cabling_under_96_km', label: '管道放缆（公里）96芯以下' },
    { key: 'duct_cabling_96_plus_km', label: '管道放缆（公里）96芯及以上' },
    { key: 'direct_buried_remediation_km', label: '直埋整治（公里）' },
    { key: 'marker_stone_add_count', label: '增加标石（个）' },
    { key: 'fiber_splicing_core', label: '光缆熔纤（芯）' },
    { key: 'cement_encasement_m3', label: '水泥包封（立方米）' },
    { key: 'steel_pipe_protection_m', label: '钢管保护（米）' },
    { key: 'slope_repair_m3', label: '护坡修整（立方米）' },
    { key: 'relocate_cross_connect_box_count', label: '搬迁光交箱（座）' }
];

function normalizeAcceptanceWorkload(input = {}) {
    const output = {};
    ACCEPTANCE_WORKLOAD_FIELDS.forEach(field => {
        const raw = input[field.key];
        if (raw === undefined || raw === null || raw === '') return;
        const text = String(raw).trim();
        if (!/^\d+(\.\d{1,3})?$/.test(text)) {
            throw new Error(`Invalid acceptance workload value for ${field.key}`);
        }
        const value = Number(text);
        if (value < 0 || value > 9999.999) {
            throw new Error(`Acceptance workload value out of range for ${field.key}`);
        }
        output[field.key] = value;
    });
    return output;
}

function buildAcceptanceWorkloadExportColumns(workload = {}) {
    return Object.fromEntries(
        ACCEPTANCE_WORKLOAD_FIELDS.map(field => [field.label, workload[field.key] ?? 0])
    );
}

module.exports = {
    ACCEPTANCE_WORKLOAD_FIELDS,
    normalizeAcceptanceWorkload,
    buildAcceptanceWorkloadExportColumns
};
```

- [ ] **Step 4: Extend media export coverage to the acceptance stage**

Append this failing test to `tests/point-export-media.test.js`:

```js
test('exports three acceptance media filename columns when requested', () => {
    const result = buildPointMediaExportColumns([
        { stage: 'acceptance', filename: 'acceptance-1.jpg' }
    ], { includeAcceptance: true });

    assert.equal(result['验收照片1'], 'acceptance-1.jpg');
    assert.equal(result['验收照片2'], '空');
    assert.equal(result['验收照片3'], '空');
});
```

Then update `lib/point-export-media.js`:

```js
const STAGE_EXPORT_COLUMNS = {
    before: ['整治前照片1', '整治前照片2', '整治前照片3'],
    after: ['整治后照片1', '整治后照片2', '整治后照片3'],
    acceptance: ['验收照片1', '验收照片2', '验收照片3']
};

function buildPointMediaExportColumns(pointMedia = [], options = {}) {
    const stageOrder = options.includeAcceptance
        ? ['before', 'after', 'acceptance']
        : ['before', 'after'];
    const buckets = Object.fromEntries(stageOrder.map(stage => [stage, []]));

    pointMedia.forEach(item => {
        if (!item || !item.filename || !buckets[item.stage]) return;
        if (buckets[item.stage].length < 3) {
            buckets[item.stage].push(String(item.filename));
        }
    });

    return stageOrder.reduce((columns, stage) => {
        STAGE_EXPORT_COLUMNS[stage].forEach((label, index) => {
            columns[label] = buckets[stage][index] || '空';
        });
        return columns;
    }, {});
}
```

- [ ] **Step 5: Re-run the workload and media helper tests**

Run: `node --test tests/acceptance-workload.test.js tests/point-export-media.test.js`  
Expected: PASS

### Task 3: Make the backend point model and routes mode-aware

**Files:**
- Create: `E:/Documents/Code/gis-app/lib/point-mode-record.js`
- Create: `E:/Documents/Code/gis-app/tests/point-mode-record.test.js`
- Modify: `E:/Documents/Code/gis-app/routes/points.js`
- Modify: `E:/Documents/Code/gis-app/lib/point-status.js`

- [ ] **Step 1: Write the failing point-mode-record helper tests**

```js
const test = require('node:test');
const assert = require('node:assert/strict');

const {
    buildPointCreateModeFields,
    buildPointUpdateModeFields,
    getPointVisibilityQuery
} = require('../lib/point-mode-record');

test('creates construction-mode completed points as acceptance-visible', () => {
    assert.deepEqual(
        buildPointCreateModeFields({ viewMode: 'construction', color: 'green' }),
        {
            acceptance_status: 'pending_acceptance',
            visible_in_acceptance: true,
            visible_in_construction: true
        }
    );
});

test('creates acceptance-mode points as acceptance-only points', () => {
    assert.deepEqual(
        buildPointCreateModeFields({ viewMode: 'acceptance', color: 'blue' }),
        {
            acceptance_status: 'pending_acceptance',
            visible_in_acceptance: true,
            visible_in_construction: false
        }
    );
});

test('auto-checks acceptance visibility when construction progress becomes completed', () => {
    const result = buildPointUpdateModeFields(
        { color: 'blue', visible_in_acceptance: false, visible_in_construction: true },
        { color: 'green' },
        'construction'
    );
    assert.equal(result.visible_in_acceptance, true);
    assert.equal(result.visible_in_construction, true);
});

test('does not auto-clear acceptance visibility when construction progress leaves completed', () => {
    const result = buildPointUpdateModeFields(
        { color: 'green', visible_in_acceptance: true, visible_in_construction: true },
        { color: 'blue' },
        'construction'
    );
    assert.equal(result.visible_in_acceptance, true);
});

test('returns the correct visibility query for each mode', () => {
    assert.deepEqual(getPointVisibilityQuery('construction'), { visible_in_construction: true });
    assert.deepEqual(getPointVisibilityQuery('acceptance'), { visible_in_acceptance: true });
});
```

- [ ] **Step 2: Run the new point-mode-record tests to verify they fail**

Run: `node --test tests/point-mode-record.test.js`  
Expected: FAIL because `lib/point-mode-record.js` does not exist yet

- [ ] **Step 3: Implement the point visibility/default helper**

```js
const { normalizeViewMode, normalizeAcceptanceStatus } = require('./acceptance-mode');
const { normalizeColorValue, isCompletedColor } = require('./point-status');

function buildPointCreateModeFields({ viewMode, color }) {
    const mode = normalizeViewMode(viewMode);
    const normalizedColor = normalizeColorValue(color, 'blue');

    if (mode === 'acceptance') {
        return {
            acceptance_status: 'pending_acceptance',
            visible_in_acceptance: true,
            visible_in_construction: false
        };
    }

    return {
        acceptance_status: 'pending_acceptance',
        visible_in_acceptance: isCompletedColor(normalizedColor),
        visible_in_construction: true
    };
}

function buildPointUpdateModeFields(existingPoint, updates, viewMode) {
    const mode = normalizeViewMode(viewMode);
    const nextColor = normalizeColorValue(updates.color ?? existingPoint.color, existingPoint.color || 'blue');

    if (mode === 'acceptance') {
        return {
            acceptance_status: normalizeAcceptanceStatus(
                updates.acceptance_status ?? existingPoint.acceptance_status,
                'pending_acceptance'
            ),
            visible_in_acceptance: updates.visible_in_acceptance ?? existingPoint.visible_in_acceptance ?? true,
            visible_in_construction: existingPoint.visible_in_construction ?? false
        };
    }

    return {
        acceptance_status: normalizeAcceptanceStatus(
            updates.acceptance_status ?? existingPoint.acceptance_status,
            'pending_acceptance'
        ),
        visible_in_acceptance: isCompletedColor(nextColor)
            ? true
            : (updates.visible_in_acceptance ?? existingPoint.visible_in_acceptance ?? false),
        visible_in_construction: updates.visible_in_construction ?? existingPoint.visible_in_construction ?? true
    };
}

function getPointVisibilityQuery(viewMode) {
    return normalizeViewMode(viewMode) === 'acceptance'
        ? { visible_in_acceptance: true }
        : { visible_in_construction: true };
}

module.exports = {
    buildPointCreateModeFields,
    buildPointUpdateModeFields,
    getPointVisibilityQuery
};
```

- [ ] **Step 4: Extend `point-status.js` with acceptance labels used by the routes and exports**

Add these exports to `lib/point-status.js`:

```js
const {
    ACCEPTANCE_STATUS_ORDER,
    ACCEPTANCE_STATUS_LABELS,
    normalizeAcceptanceStatus
} = require('./acceptance-mode');

function getAcceptanceStatusLabel(value) {
    return ACCEPTANCE_STATUS_LABELS[
        normalizeAcceptanceStatus(value, 'pending_acceptance')
    ];
}

module.exports = {
    STATUS_ORDER,
    STATUS_LABELS,
    STATUS_COLOR_TOKENS,
    VALID_COLORS,
    COLOR_LABEL_TO_VALUE,
    VALID_URGENCY,
    URGENCY_LABEL_TO_VALUE,
    URGENCY_ENABLED_COLORS,
    FORCED_URGENCY_BY_COLOR,
    ACCEPTANCE_STATUS_ORDER,
    ACCEPTANCE_STATUS_LABELS,
    normalizeColorValue,
    normalizeUrgencyValue,
    normalizeAcceptanceStatus,
    getAcceptanceStatusLabel,
    isUrgencyEnabledColor,
    resolveUrgencyForColor,
    isCompletedColor
};
```

- [ ] **Step 5: Wire the point routes to use `view_mode`, acceptance workload, and acceptance media**

In `routes/points.js`, follow this shape:

```js
const { normalizeViewMode } = require('../lib/acceptance-mode');
const { normalizeAcceptanceWorkload, buildAcceptanceWorkloadExportColumns } = require('../lib/acceptance-workload');
const { buildPointCreateModeFields, buildPointUpdateModeFields, getPointVisibilityQuery } = require('../lib/point-mode-record');
const { getAcceptanceStatusLabel } = require('../lib/point-status');
const { buildPointMediaExportColumns } = require('../lib/point-export-media');

function getRequestedViewMode(req) {
    return normalizeViewMode(req.query.view_mode || req.body.view_mode);
}

function normalizePointRecord(point) {
    const defaults = buildPointCreateModeFields({
        viewMode: (point.visible_in_construction === false) ? 'acceptance' : 'construction',
        color: point.color
    });
    return {
        ...defaults,
        ...point,
        acceptance_status: point.acceptance_status || defaults.acceptance_status,
        visible_in_acceptance: point.visible_in_acceptance ?? defaults.visible_in_acceptance,
        visible_in_construction: point.visible_in_construction ?? defaults.visible_in_construction,
        acceptance_workload: point.acceptance_workload || {}
    };
}

// list + admin list
const viewMode = getRequestedViewMode(req);
const query = {
    ...getPointVisibilityQuery(viewMode)
};

// create
const modeFields = buildPointCreateModeFields({ viewMode, color: req.body.color });
const point = {
    ...req.body,
    ...modeFields,
    acceptance_workload: normalizeAcceptanceWorkload(req.body.acceptance_workload || {})
};

// update
const nextModeFields = buildPointUpdateModeFields(existingPoint, req.body, viewMode);
const update = {
    ...req.body,
    ...nextModeFields,
    acceptance_workload: normalizeAcceptanceWorkload(req.body.acceptance_workload || existingPoint.acceptance_workload || {})
};

// import
const importedModeFields = buildPointCreateModeFields({ viewMode, color: row.color });

// export
const mediaColumns = buildPointMediaExportColumns(pointMediaByPointId[point._id] || [], {
    includeAcceptance: viewMode === 'acceptance'
});
const exportRow = viewMode === 'acceptance'
    ? {
        name: point.name,
        progress: getAcceptanceStatusLabel(point.acceptance_status),
        lng: point.lng,
        lat: point.lat,
        reporter: point.reporter || '',
        remark: point.remark || '',
        completed_at: point.completed_at || '',
        ...mediaColumns,
        ...buildAcceptanceWorkloadExportColumns(point.acceptance_workload || {})
    }
    : {
        name: point.name,
        progress: STATUS_LABELS[point.color],
        urgency: URGENCY_LABELS[point.urgency],
        lng: point.lng,
        lat: point.lat,
        reporter: point.reporter || '',
        remark: point.remark || '',
        completed_at: point.completed_at || '',
        ...mediaColumns
    };
```

Also expand media-stage validation from `before/after` to `before/after/acceptance`.

- [ ] **Step 6: Re-run the backend helper tests after the route wiring**

Run: `node --test tests/acceptance-mode.test.js tests/acceptance-workload.test.js tests/point-mode-record.test.js tests/point-export-media.test.js tests/point-status.test.js`  
Expected: PASS

### Task 4: Add local mode switching and acceptance-mode behavior to the map page

**Files:**
- Create: `E:/Documents/Code/gis-app/public/js/view-mode.js`
- Create: `E:/Documents/Code/gis-app/public/js/acceptance-workload.js`
- Modify: `E:/Documents/Code/gis-app/public/index.html`
- Modify: `E:/Documents/Code/gis-app/public/js/api.js`
- Modify: `E:/Documents/Code/gis-app/public/js/app.js`
- Modify: `E:/Documents/Code/gis-app/public/css/style.css`

- [ ] **Step 1: Add browser-side mode/session helpers and load them before `api.js` and `app.js`**

Create `public/js/view-mode.js`:

```js
(function () {
    const STORAGE_KEY = 'point_view_mode';
    const DEFAULT_MODE = 'construction';
    const VALID_MODES = ['construction', 'acceptance'];
    const ACCEPTANCE_STATUS_ORDER = [
        'pending_acceptance',
        'rectification_required',
        'accepted'
    ];
    const ACCEPTANCE_STATUS_LABELS = {
        pending_acceptance: '待验收',
        rectification_required: '验收需整改',
        accepted: '验收通过'
    };

    function normalizeViewMode(value) {
        const mode = String(value || '').trim().toLowerCase();
        return VALID_MODES.includes(mode) ? mode : DEFAULT_MODE;
    }

    function getViewMode() {
        return normalizeViewMode(sessionStorage.getItem(STORAGE_KEY));
    }

    function setViewMode(mode) {
        const normalized = normalizeViewMode(mode);
        sessionStorage.setItem(STORAGE_KEY, normalized);
        return normalized;
    }

    window.PointViewMode = {
        STORAGE_KEY,
        DEFAULT_MODE,
        ACCEPTANCE_STATUS_ORDER,
        ACCEPTANCE_STATUS_LABELS,
        normalizeViewMode,
        getViewMode,
        setViewMode,
        isAcceptanceMode(mode) {
            return normalizeViewMode(mode || getViewMode()) === 'acceptance';
        }
    };
})();
```

Create `public/js/acceptance-workload.js` with the same `ACCEPTANCE_WORKLOAD_FIELDS` labels and a browser-safe validator:

```js
(function () {
    const fields = [
        { key: 'new_overhead_km', label: '新建架空（公里）' },
        { key: 'new_steel_strand_without_pole_km', label: '新架钢绞线不立杆（公里）' },
        { key: 'no_steel_strand_no_pole_km', label: '不架钢绞线不立杆（公里）' },
        { key: 'pole_replace_upto_8m_count', label: '电杆更换（根）8米及以下' },
        { key: 'pole_replace_9m_plus_count', label: '电杆更换（根）9米及以上' },
        { key: 'pole_raise_count', label: '电杆升高（处）' },
        { key: 'hanger_wire_replace_km', label: '更换吊线（公里）' },
        { key: 'overhead_cable_remove_1_2_km', label: '架空光缆拆除（公里）1-2根' },
        { key: 'overhead_cable_remove_3_plus_km', label: '架空光缆拆除（公里）3根及以上' },
        { key: 'pole_route_remove_km', label: '杆路拆除（公里）' },
        { key: 'pole_numbering_count', label: '电杆编号（根）' },
        { key: 'replace_install_guy_wire_count', label: '更换安装拉线（根）' },
        { key: 'pier_reinforcement_count', label: '护墩加固（处）' },
        { key: 'pole_straighten_count', label: '电杆扶正（根）' },
        { key: 'duct_remediation_km_hole', label: '管道整治（公里.孔）' },
        { key: 'new_or_remodel_handhole_count', label: '新增改造人手井（个）' },
        { key: 'repair_handhole_count', label: '修复手井（个）' },
        { key: 'jacking_pipe_3_silicon_m', label: '顶管（米）3硅管' },
        { key: 'jacking_pipe_4_silicon_m', label: '顶管（米）4硅管' },
        { key: 'jacking_pipe_5_silicon_m', label: '顶管（米）5硅管' },
        { key: 'jacking_pipe_8_silicon_m', label: '顶管（米）8硅管' },
        { key: 'cross_road_steel_or_pe_pipe_m', label: '跨路埋设钢管或PE加强管（米）' },
        { key: 'duct_cable_recycle_km_strip', label: '管道光缆拆除回收（公里.条）' },
        { key: 'urban_route_warning_sign_count', label: '城区管道路由警示牌（处）' },
        { key: 'handhole_number_stainless_count', label: '人手井编号（个）不锈钢' },
        { key: 'handhole_number_cement_block_count', label: '人手井编号（个）水泥模块' },
        { key: 'reinforced_concrete_encasement_m3', label: '钢筋混凝土包封（立方米）' },
        { key: 'concrete_road_restore_m2', label: '破复混凝土路面（平方米）' },
        { key: 'asphalt_road_restore_m2', label: '破复沥青路面（平方米）' },
        { key: 'duct_cabling_under_96_km', label: '管道放缆（公里）96芯以下' },
        { key: 'duct_cabling_96_plus_km', label: '管道放缆（公里）96芯及以上' },
        { key: 'direct_buried_remediation_km', label: '直埋整治（公里）' },
        { key: 'marker_stone_add_count', label: '增加标石（个）' },
        { key: 'fiber_splicing_core', label: '光缆熔纤（芯）' },
        { key: 'cement_encasement_m3', label: '水泥包封（立方米）' },
        { key: 'steel_pipe_protection_m', label: '钢管保护（米）' },
        { key: 'slope_repair_m3', label: '护坡修整（立方米）' },
        { key: 'relocate_cross_connect_box_count', label: '搬迁光交箱（座）' }
    ];

    function isValidAcceptanceWorkloadValue(value) {
        if (value === '' || value === null || value === undefined) return true;
        return /^\d+(\.\d{1,3})?$/.test(String(value).trim()) && Number(value) <= 9999.999;
    }

    window.AcceptanceWorkloadConfig = { fields, isValidAcceptanceWorkloadValue };
})();
```

Load both files in `public/index.html` before `api.js` and `app.js`.

- [ ] **Step 2: Make the API client automatically send the current local `view_mode` on point requests**

In `public/js/api.js`:

```js
getViewMode() {
    return (window.PointViewMode && window.PointViewMode.getViewMode())
        ? window.PointViewMode.getViewMode()
        : 'construction';
}

appendViewMode(params = new URLSearchParams()) {
    params.set('view_mode', this.getViewMode());
    return params;
}

async getPoints() {
    const params = this.appendViewMode(new URLSearchParams());
    return this.request(`/points?${params.toString()}`);
}

async createPoint(payload) {
    return this.request('/points', {
        method: 'POST',
        body: JSON.stringify({ ...payload, view_mode: this.getViewMode() })
    });
}

async updatePoint(id, payload) {
    return this.request(`/points/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ ...payload, view_mode: this.getViewMode() })
    });
}

async exportPoints(ids = []) {
    const params = this.appendViewMode(new URLSearchParams());
    (Array.isArray(ids) ? ids : []).filter(Boolean).forEach(id => params.append('id', id));
    return this.request(`/points/export?${params.toString()}`);
}
```

Apply the same `view_mode` pattern to import and any acceptance-media upload/delete request paths.

- [ ] **Step 3: Add the map-page mode toggle, acceptance filters, and workload/modal scaffolding**

In `public/index.html`, add a same-size mode button to the left of the theme toggle:

```html
<div class="map-top-actions">
    <button class="mode-toggle-btn" id="modeToggleBtn" style="display:none;">施工模式</button>
    <button class="theme-toggle-btn" id="themeToggleBtn" aria-label="切换主题">
        <svg viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 3a1 1 0 0 1 1 1v1.1a1 1 0 1 1-2 0V4a1 1 0 0 1 1-1Z" />
        </svg>
    </button>
</div>
```

Replace the progress filter block with containers that can swap labels by mode:

```html
<div class="filter-row" id="progressFilterRow">
    <span class="filter-title">进度筛选</span>
    <div class="progress-filter-buttons" id="progressFilterButtons"></div>
</div>
<div class="filter-row" id="urgencyFilterRow">
    <span class="filter-title">紧急程度</span>
    <div class="urgency-filter-buttons" id="urgencyFilterButtons"></div>
</div>
```

In the detail window, remove creator/time rows, add the workload button above longitude, and add the acceptance media section below “整改后图片/视频”:

```html
<div class="detail-workload-action" id="detailWorkloadAction" style="display:none;">
    <button type="button" class="workload-open-btn" id="openAcceptanceWorkloadBtn">验收工作量填写</button>
</div>
<div class="detail-row">
    <span class="detail-label">经度</span>
    <span class="detail-value detail-lng"></span>
</div>
...
<div class="media-section acceptance-media-section" id="detailAcceptanceMediaSection" style="display:none;">
    <div class="section-title">验收图片/视频</div>
    <div class="media-grid detail-acceptance-media"></div>
</div>
```

Add the same third-stage media block to the edit modal and add a scrollable modal container for workload editing.

- [ ] **Step 4: Update `app.js` to swap map, detail, and edit behavior by mode**

Follow this shape in `public/js/app.js`:

```js
function getCurrentViewMode() {
    return window.PointViewMode ? window.PointViewMode.getViewMode() : 'construction';
}

function isAcceptanceMode() {
    return getCurrentViewMode() === 'acceptance';
}

function getActiveProgressOptions() {
    if (isAcceptanceMode()) {
        return [
            { value: 'pending_acceptance', label: '待验收' },
            { value: 'rectification_required', label: '验收需整改' },
            { value: 'accepted', label: '验收通过' }
        ];
    }
    return STATUS_ORDER.map(value => ({ value, label: STATUS_LABELS[value] }));
}

function getMarkerAssetForPoint(point) {
    return isAcceptanceMode()
        ? getMarkerAssetForAcceptanceStatus(point.acceptance_status)
        : getMarkerAssetForUrgency(point.urgency);
}

function applyModeToggleVisibility() {
    const canToggleMode = currentUser && currentUser.role === 'admin';
    modeToggleBtn.style.display = canToggleMode ? '' : 'none';
    modeToggleBtn.textContent = isAcceptanceMode() ? '验收模式' : '施工模式';
}

function renderDetailForMode(point) {
    detailUrgencyRow.style.display = isAcceptanceMode() ? 'none' : '';
    detailWorkloadAction.style.display = isAcceptanceMode() ? '' : 'none';
    detailAcceptanceMediaSection.style.display = isAcceptanceMode() ? '' : 'none';
    detailCreatorRow.remove();
    detailCreatedAtRow.remove();
}

function openAcceptanceWorkloadModal(point) {
    workloadForm.innerHTML = window.AcceptanceWorkloadConfig.fields.map(field => `
        <label class="workload-row">
            <span>${field.label}</span>
            <input
                type="number"
                step="0.001"
                min="0"
                max="9999.999"
                data-key="${field.key}"
                value="${point.acceptance_workload?.[field.key] ?? ''}"
            >
        </label>
    `).join('');
    workloadModal.style.display = 'block';
}

function collectAcceptanceWorkloadForm() {
    const payload = {};
    workloadForm.querySelectorAll('input[data-key]').forEach(input => {
        if (!window.AcceptanceWorkloadConfig.isValidAcceptanceWorkloadValue(input.value)) {
            throw new Error('验收工作量只支持 0 到 9999.999，且最多三位小数');
        }
        if (input.value !== '') {
            payload[input.dataset.key] = Number(input.value);
        }
    });
    return payload;
}
```

Also make the edit form switch from construction progress + urgency controls to acceptance progress only when `isAcceptanceMode()` is true, show the third `acceptance` media stage only in acceptance mode, and keep construction mode behavior unchanged.

- [ ] **Step 5: Style the new mode toggle, workload modal, and acceptance-only rows**

In `public/css/style.css`, add:

```css
.map-top-actions {
    position: absolute;
    top: 16px;
    right: 16px;
    display: flex;
    gap: 10px;
    z-index: 1200;
}

.mode-toggle-btn,
.theme-toggle-btn {
    height: 48px;
    border-radius: 14px;
    border: 1px solid var(--border-color);
    background: var(--surface-elevated);
    box-shadow: var(--shadow-md);
}

.theme-toggle-btn {
    width: 48px;
}

.mode-toggle-btn {
    min-width: 96px;
    padding: 0 14px;
    font-size: 13px;
    font-weight: 700;
    white-space: nowrap;
}

.detail-workload-action {
    display: flex;
    justify-content: center;
    margin-bottom: 12px;
}

.workload-modal .modal-body {
    max-height: min(70vh, 620px);
    overflow-y: auto;
}

.workload-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 120px;
    gap: 12px;
    align-items: center;
}
```

Add the mobile rule that hides the urgency filter row entirely in acceptance mode by toggling a class on the control bar container.

- [ ] **Step 6: Run syntax checks for the map-page files**

Run:

```powershell
node --check public/js/api.js
node --check public/js/app.js
```

Expected: both commands exit 0

### Task 5: Make the admin console follow the same session mode and export the acceptance data

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/admin.html`
- Modify: `E:/Documents/Code/gis-app/public/js/admin.js`
- Modify: `E:/Documents/Code/gis-app/public/css/admin.css`

- [ ] **Step 1: Add the admin-page mode toggle and load the shared browser helpers**

In `public/admin.html`, load the shared scripts before `admin.js` and place a mode button in the header actions:

```html
<div class="header-right">
    <button class="mode-toggle-btn" id="adminModeToggleBtn" style="display:none;">施工模式</button>
    <span class="username" id="username"></span>
    <span class="user-role" id="userRoleBadge"></span>
    <button class="logout-btn" id="logoutBtn">退出</button>
</div>

<script src="js/view-mode.js?v=20260409a"></script>
<script src="js/acceptance-workload.js?v=20260409a"></script>
<script src="js/api.js?v=20260409a"></script>
<script src="js/admin.js?v=20260409a"></script>
```

- [ ] **Step 2: Make point management mode-aware and add the construction-only acceptance-visibility checkbox column**

In `public/js/admin.js`, follow this shape:

```js
function getCurrentViewMode() {
    return window.PointViewMode ? window.PointViewMode.getViewMode() : 'construction';
}

function isAcceptanceMode() {
    return getCurrentViewMode() === 'acceptance';
}

function canEditAcceptanceVisibility() {
    return currentUser && currentUser.role === 'admin' && !isAcceptanceMode();
}

function renderPointsTable(points) {
    const showAcceptanceVisibilityColumn = !isAcceptanceMode();
    tableHead.innerHTML = `
        <tr>
            ${showSelectionColumn ? '<th class="select-col">选择</th>' : ''}
            <th>名称</th>
            <th>进度</th>
            ${isAcceptanceMode() ? '' : '<th>紧急程度</th>'}
            <th>定位</th>
            ${showAcceptanceVisibilityColumn ? '<th class="acceptance-visible-col">在验收模式可见</th>' : ''}
            <th>创建者</th>
            <th>创建时间</th>
            <th>完工时间</th>
        </tr>
    `;
}

function renderAcceptanceVisibilityCell(point) {
    if (isAcceptanceMode()) return '';
    const checked = point.visible_in_acceptance ? 'checked' : '';
    const disabled = canEditAcceptanceVisibility() ? '' : 'disabled';
    return `
        <td class="acceptance-visible-col">
            <input
                type="checkbox"
                class="acceptance-visible-checkbox"
                data-point-id="${point._id}"
                ${checked}
                ${disabled}
            >
        </td>
    `;
}
```

Keep this column visible in the mobile layout instead of hiding it with the other columns.

- [ ] **Step 3: Make admin exports follow the current mode and append acceptance fields only in acceptance mode**

In `public/js/admin.js`, make `buildPointExportRows` branch by mode:

```js
function buildPointExportRows(points) {
    return points.map(point => {
        const baseRow = isAcceptanceMode()
            ? {
                名称: point.name,
                进度: window.PointViewMode.ACCEPTANCE_STATUS_LABELS[point.acceptance_status] || '待验收',
                经度: point.lng,
                纬度: point.lat,
                上报人: point.reporter || '',
                备注: point.remark || '',
                完工时间: point.completed_at || ''
            }
            : {
                名称: point.name,
                进度: STATUS_LABELS[point.color] || '',
                紧急程度: URGENCY_LABELS[point.urgency] || '',
                经度: point.lng,
                纬度: point.lat,
                上报人: point.reporter || '',
                备注: point.remark || '',
                创建时间: point.created_at || '',
                完工时间: point.completed_at || ''
            };

        const mediaColumns = buildPointMediaExportColumns(point.media || [], {
            includeAcceptance: isAcceptanceMode()
        });

        return isAcceptanceMode()
            ? {
                ...baseRow,
                ...mediaColumns,
                ...window.AcceptanceWorkloadConfig.fields.reduce((columns, field) => {
                    columns[field.label] = point.acceptance_workload?.[field.key] ?? 0;
                    return columns;
                }, {})
            }
            : {
                ...baseRow,
                ...mediaColumns
            };
    });
}
```

This keeps construction-mode exports unchanged apart from the already-existing construction columns, while acceptance mode exports only current-mode-visible points and appends workload columns plus `验收照片1/2/3`.

- [ ] **Step 4: Style the admin mode toggle and preserve the checkbox column on mobile**

In `public/css/admin.css`, add:

```css
.admin-header .mode-toggle-btn {
    min-width: 96px;
    height: 40px;
    padding: 0 14px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 700;
    white-space: nowrap;
}

.acceptance-visible-col {
    text-align: center;
    white-space: nowrap;
}

@media (max-width: 768px) {
    .points-table .acceptance-visible-col {
        display: table-cell;
    }
}
```

Also add any mode-specific body/table class hooks needed to hide urgency summaries and acceptance-visibility controls when the page is in acceptance mode.

- [ ] **Step 5: Run syntax checks for the admin-console files**

Run:

```powershell
node --check public/js/admin.js
node --check public/js/api.js
```

Expected: both commands exit 0

### Task 6: Run the full verification pass and record manual gaps

**Files:**
- Verify: `E:/Documents/Code/gis-app/tests/acceptance-mode.test.js`
- Verify: `E:/Documents/Code/gis-app/tests/acceptance-workload.test.js`
- Verify: `E:/Documents/Code/gis-app/tests/point-mode-record.test.js`
- Verify: `E:/Documents/Code/gis-app/tests/point-status.test.js`
- Verify: `E:/Documents/Code/gis-app/tests/marker-assets.test.js`
- Verify: `E:/Documents/Code/gis-app/tests/point-export-media.test.js`
- Verify: `E:/Documents/Code/gis-app/public/js/app.js`
- Verify: `E:/Documents/Code/gis-app/public/js/admin.js`
- Verify: `E:/Documents/Code/gis-app/public/js/api.js`
- Verify: `E:/Documents/Code/gis-app/routes/points.js`
- Verify: `E:/Documents/Code/gis-app/lib/acceptance-mode.js`
- Verify: `E:/Documents/Code/gis-app/lib/acceptance-workload.js`
- Verify: `E:/Documents/Code/gis-app/lib/point-mode-record.js`

- [ ] **Step 1: Run the focused Node tests**

Run:

```powershell
node --test tests/acceptance-mode.test.js tests/acceptance-workload.test.js tests/point-mode-record.test.js tests/point-status.test.js tests/marker-assets.test.js tests/point-export-media.test.js
```

Expected: PASS

- [ ] **Step 2: Run JavaScript syntax checks for every touched runtime file**

Run:

```powershell
node --check public/js/api.js
node --check public/js/app.js
node --check public/js/admin.js
node --check routes/points.js
node --check lib/acceptance-mode.js
node --check lib/acceptance-workload.js
node --check lib/point-mode-record.js
```

Expected: all commands exit 0

- [ ] **Step 3: Manually verify the acceptance-mode user flows**

Check in the browser:

```text
1. 管理员登录后，主题按钮左侧出现“施工模式/验收模式”按钮；未登录或非管理员看不到。
2. 在地图页切到验收模式后，控制栏只剩“待验收/验收需整改/验收通过”三个进度按钮，并且不再显示紧急程度筛选。
3. 验收模式下地图只显示 visible_in_acceptance=true 的点位，图标分别命中 yellow/orange/green 三个 SVG。
4. 施工模式下把某个点位进度改成“已完工”后，“在验收模式可见”复选框自动勾选；再改回其它施工状态后不自动取消。
5. 施工模式下在控制台点位管理能看到“在验收模式可见”列，验收模式下这列隐藏。
6. 验收模式下新建点位后，它出现在验收模式地图和控制台里，但不会出现在施工模式地图、控制台和施工模式导出里。
7. 点位详情在两种模式下都不显示创建人和创建时间；验收模式下会出现“验收工作量填写”按钮和“验收图片/视频”分组。
8. 验收工作量弹窗可以滚动，空值允许保存，非法值（负数、超过 9999.999、超过三位小数）会被拦下。
9. 验收模式导出只导出当前模式可见的点位，并在表尾追加 38 个工作量列和 3 个验收图片文件名列；未填写工作量导出为 0，缺少图片导出为“空”。
10. 施工模式导出保持现有施工字段，不额外混入验收模式的工作量列和验收图片列。
```

- [ ] **Step 4: Update cache-busting query strings if the browser still serves stale assets**

If manual testing shows stale CSS/JS, bump the static asset versions in:

```html
<link rel="stylesheet" href="css/style.css?v=20260409a">
<link rel="stylesheet" href="css/admin.css?v=20260409a">
<script src="js/view-mode.js?v=20260409a"></script>
<script src="js/acceptance-workload.js?v=20260409a"></script>
<script src="js/api.js?v=20260409a"></script>
<script src="js/app.js?v=20260409a"></script>
<script src="js/admin.js?v=20260409a"></script>
```

- [ ] **Step 5: Record any manual-verification gaps before closing**

If browser verification is not run, explicitly note that only automated tests and syntax checks were completed.
