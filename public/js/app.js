// GIS Point App - Main Application
let map = null;
let isSatelliteMap = false;
let satelliteLayers = [];
let pendingLoginCenter;
let markers = [];
// marker 索引：pointId -> marker，O(1) 查找替代 markers.find() 线性扫描
let markersById = new Map();
// 当前已加载的全部点位数据（视口裁剪的数据源）
let allLoadedPoints = [];
// 受保护的 marker pointId 集合（编辑拖拽中、focus 定位中），视口裁剪时不移除
let pinnedPointIds = new Set();
// 视口裁剪刷新的防抖句柄
let viewportRefreshTimer = null;
// 视口裁剪开关（视口外 marker 上限超过此值才启用裁剪，少量点位不裁剪以保持交互一致性）
const DEFAULT_VIEWPORT_CULLING_THRESHOLD = 150;
// 标签懒显示：zoom 低于此值时隐藏文字标签（仅在视口裁剪启用时生效）
const DEFAULT_LABEL_HIDE_ZOOM_THRESHOLD = 11;
// 地图启动默认缩放级别（由 map_display.default_zoom 覆盖）
const DEFAULT_MAP_ZOOM = 12;
// 运行时生效的 map_display 配置（从 publicSettings 读取后动态更新）
let mapDisplayConfig = {
    zoom_indicator_visible: true,
    label_hide_zoom_threshold: DEFAULT_LABEL_HIDE_ZOOM_THRESHOLD,
    viewport_culling_threshold: DEFAULT_VIEWPORT_CULLING_THRESHOLD,
    always_show_labels: false,
    default_zoom: DEFAULT_MAP_ZOOM
};
// 当前是否启用了视口裁剪
let viewportCullingEnabled = false;
let currentUser = null;
let watermarkMode = false;
let watermarkMap = null;
let mapModeRevision = 0;
let pointLoadRevision = 0;
const CONSTRUCTION_DEFAULT_PROGRESS_FILTERS = ['yellow', 'blue', 'temporary', 'red'];
const ACCEPTANCE_DEFAULT_PROGRESS_FILTERS = [
    'pending_acceptance',
    'rectification_required',
    'accepted'
];
const DEFAULT_URGENCY_FILTERS = ['urgent', 'important', 'minor'];
let currentColorFilters = new Set(CONSTRUCTION_DEFAULT_PROGRESS_FILTERS);
let currentUrgencyFilters = new Set(DEFAULT_URGENCY_FILTERS);
let currentBatchFilters = new Set();
let currentTagFilters = new Set();
// 批次可选值（从服务器 publicSettings.batches 读取）
let batches = [];
let batchesLoaded = false;
const UNASSIGNED_BATCH_FILTER = '__gis_unassigned_batch__';
let currentPointId = null;
let isAddingPoint = false;
let isPointSubmitting = false;
let gcjConversionOriginalCoordinates = null;
let lastActiveUrgency = 'minor';
let workloadModalSession = null;
let isPasswordChangeRequired = false;
const MAX_IMAGE_SIZE_MB = 20;
const MAX_VIDEO_SIZE_MB = 50;
const MAX_IMAGE_SIZE_BYTES = MAX_IMAGE_SIZE_MB * 1024 * 1024;
const MAX_VIDEO_SIZE_BYTES = MAX_VIDEO_SIZE_MB * 1024 * 1024;
const MAX_PENDING_FILES = 3;
const MAX_ACCEPTANCE_FILES = 9;
const MEDIA_STAGES = ['before', 'after', 'acceptance', 'rectification'];
const MEDIA_STAGE_LABELS = {
    before: '整改前图片/视频',
    after: '整改后图片/视频',
    acceptance: '验收图片/视频',
    rectification: '遗留问题整改'
};
const MEDIA_STAGE_SHORT_LABELS = {
    before: '整改前',
    after: '整改后',
    acceptance: '验收',
    rectification: '遗留问题整改'
};
const CONSTRUCTION_PROGRESS_OPTIONS = [
    { value: 'green', label: '已完工' },
    { value: 'yellow', label: '待割接' },
    { value: 'blue', label: '待施工' },
    { value: 'temporary', label: '临时处理' },
    { value: 'red', label: '无法完工' }
];
const ACCEPTANCE_PROGRESS_OPTIONS = [
    { value: 'pending_acceptance', label: '待验收' },
    { value: 'rectification_required', label: '验收需整改' },
    { value: 'accepted', label: '验收通过' }
];

// Window Management
let activeDetailWindows = [];
const MAX_DETAIL_WINDOWS = 3;
let zIndexCounter = 2000;
const pointMediaCache = {};
let mediaViewerState = { cacheKey: null, items: [], index: 0 };
let editState = null;
let mediaViewerZoomState = {
    scale: 1,
    translateX: 0,
    translateY: 0,
    pinchStartDistance: 0,
    pinchStartScale: 1,
    isDragging: false,
    dragStartX: 0,
    dragStartY: 0,
    dragOriginX: 0,
    dragOriginY: 0
};
const colorLabels = {
    green: '已完工',
    yellow: '待割接',
    blue: '待施工',
    temporary: '临时处理',
    red: '无法完工'
};
const acceptanceStatusLabels = {
    pending_acceptance: '待验收',
    rectification_required: '验收需整改',
    accepted: '验收通过'
};
const urgencyLabels = {
    urgent: '建设派单',
    important: '维护派单',
    minor: '待派单',
    none: '待派单',
    deferred: '待派单',
    temporary: '待派单'
};
const URGENCY_ENABLED_COLORS = new Set(['green', 'yellow', 'blue', 'temporary', 'red']);
const FORCED_URGENCY_BY_COLOR = {};
const MARKER_ICON_SIZE = { width: 34, height: 41 };
const MARKER_ANCHOR_RATIO = { x: 0.5, y: 218 / 240 };
const MARKER_FALLBACK_ASSET = '/assets/markers/pin_orange.svg';
const MARKER_ASSET_BY_URGENCY = {
    urgent: '/assets/markers/pin_magenta.svg',
    important: '/assets/markers/pin_orange.svg',
    minor: '/assets/markers/pin_yellow.svg',
    temporary: '/assets/markers/pin_blue.svg',
    none: '/assets/markers/pin_green.svg',
    deferred: '/assets/markers/pin_gray.svg'
};
const MARKER_ASSET_BY_COLOR = {
    green: '/assets/markers/pin_green.svg',
    temporary: '/assets/markers/pin_blue.svg',
    red: '/assets/markers/pin_gray.svg'
};
const ACCEPTANCE_MARKER_ASSET_BY_STATUS = {
    pending_acceptance: '/assets/markers/pin_yellow.svg',
    rectification_required: '/assets/markers/pin_orange.svg',
    accepted: '/assets/markers/pin_green.svg'
};
const DEFAULT_MAP_CENTER = [111.9409, 25.5859];
const REGION_DEFAULT_MAP_CENTERS = {
    '冷水滩': [111.592270, 26.461295],
    '祁阳': [111.840250, 26.579601],
    '零陵': [111.631301, 26.221243],
    '东安': [111.327850, 26.394626],
    '双牌': [111.671614, 25.964179],
    '道县': [111.612163, 25.530327],
    '宁远': DEFAULT_MAP_CENTER,
    '新田': [112.215206, 25.907248],
    '蓝山': [112.207641, 25.373102],
    '江永': [111.355306, 25.277857],
    '江华': [111.591148, 25.188975]
};
const configuredRegionCenters = {};
async function loadRegionCenters() {
    if (!api.token) return;
    try {
        const directory = await api.request('/regions');
        Object.keys(configuredRegionCenters).forEach(name => delete configuredRegionCenters[name]);
        if (directory.root && directory.root.center) {
            configuredRegionCenters[directory.root.name] = [directory.root.center.lng, directory.root.center.lat];
        }
        (directory.regions || []).forEach(region => {
            if (region.center) configuredRegionCenters[region.name] = [region.center.lng, region.center.lat];
        });
    } catch (err) {
        console.warn('Failed to load region centers:', err);
    }
}
let searchPointsData = [];
let searchLoadRevision = 0;
const searchColorLabels = colorLabels;
const searchAcceptanceLabels = acceptanceStatusLabels;

function getCurrentViewMode() {
    if (window.PointViewMode && typeof window.PointViewMode.getViewMode === 'function') {
        return window.PointViewMode.getViewMode();
    }
    return 'construction';
}

function isAcceptanceMode() {
    return getCurrentViewMode() === 'acceptance';
}

function canUseWatermarkMode() {
    return !!currentUser && !currentUser.must_change_password && !isPasswordChangeRequired;
}

// 所有已登录用户均可进入验收模式查看；写权限由各操作单独判定
function canUseAcceptanceMode() {
    const mode = currentUser && currentUser.permissions && currentUser.permissions.acceptance;
    return mode ? mode.read === true : !!currentUser;
}

function ensureViewModeAllowedForCurrentUser() {
    if (isAcceptanceMode() && !canUseAcceptanceMode() && window.PointViewMode) {
        window.PointViewMode.setViewMode('construction');
        resetProgressFiltersForMode('construction');
        resetUrgencyFiltersForMode('construction');
        resetBatchFiltersForMode('construction');
    }
}

function canModifyCurrentViewMode() {
    if (!currentUser || watermarkMode) return false;
    return isAcceptanceMode() ? currentUser.role === 'admin' : true;
}

function canCreatePointInCurrentMode() {
    if (watermarkMode) return false;
    const mode = currentUser && currentUser.permissions && currentUser.permissions[getCurrentViewMode()];
    if (mode) {
        const required = isAcceptanceMode() ? ['name', 'lng', 'lat'] : ['name', 'lng', 'lat', 'color'];
        return !!(mode.create && mode.create.enabled && required.every(field => mode.create.fields.includes(field)));
    }
    return !!currentUser && canModifyCurrentViewMode();
}

function canEditPointInCurrentMode() {
    if (watermarkMode) return false;
    const mode = currentUser && currentUser.permissions && currentUser.permissions[getCurrentViewMode()];
    if (mode) return mode.update && mode.update.enabled === true;
    return !!currentUser &&
        (currentUser.role === 'advanced' || currentUser.role === 'admin') &&
        canModifyCurrentViewMode();
}

function canDeletePointInCurrentMode() {
    if (watermarkMode) return false;
    const mode = currentUser && currentUser.permissions && currentUser.permissions[getCurrentViewMode()];
    return mode ? mode.delete === true : canEditPointInCurrentMode();
}

function canEditPointField(field) {
    const mode = currentUser && currentUser.permissions && currentUser.permissions[getCurrentViewMode()];
    return mode ? !!(mode.update && mode.update.enabled && mode.update.fields.includes(field)) : canEditPointInCurrentMode();
}

function canManageMediaStage(stage, operation) {
    const mode = currentUser && currentUser.permissions && currentUser.permissions[getCurrentViewMode()];
    return mode ? Array.isArray(mode[operation]) && mode[operation].includes(stage) : null;
}

function canUploadMediaStage(stage) {
    const allowed = canManageMediaStage(stage, 'upload_media');
    return allowed === null ? canModifyCurrentViewMode() : allowed;
}

function applyPointFieldPermissions(isCreate) {
    const mode = currentUser && currentUser.permissions && currentUser.permissions[getCurrentViewMode()];
    if (!mode) return;
    const operation = isCreate ? mode.create : mode.update;
    const editable = new Set(operation && operation.enabled ? operation.fields : []);
    const fields = {
        pointName: 'name', pointColor: isAcceptanceMode() ? 'acceptance_status' : 'color',
        pointUrgency: 'urgency', pointLng: 'lng', pointLat: 'lat',
        pointReporter: 'reporter', pointRemark: 'remark',
        pointBatch: 'batch', pointAcceptanceIssue: 'acceptance_issue'
    };
    Object.entries(fields).forEach(([id, field]) => {
        const input = document.getElementById(id);
        if (input) input.disabled = !editable.has(field)
            || (id === 'pointAcceptanceIssue' && (!isAcceptanceMode() || normalizeAcceptanceStatus(document.getElementById('pointColor').value) !== 'rectification_required'))
            || (id === 'pointUrgency' && !isAcceptanceMode() && !isUrgencyEnabledColor(document.getElementById('pointColor').value));
    });
    const button = document.getElementById('pointSubmitBtn');
    if (button) button.disabled = !(operation && operation.enabled);
}

// 验收模式"遗留问题整改"：所有已登录用户（含普通用户）均可添加
function canAddRectificationMedia() {
    if (!currentUser) return false;
    const allowed = canManageMediaStage('rectification', 'upload_media');
    if (allowed !== null) return allowed;
    return isAcceptanceMode();
}

// 验收模式"遗留问题整改"：仅高级用户与管理员可删除，普通用户只读
function canDeleteRectificationMedia() {
    if (!currentUser) return false;
    const allowed = canManageMediaStage('rectification', 'delete_media');
    if (allowed !== null) return allowed;
    if (!isAcceptanceMode()) return false;
    return currentUser.role === 'admin' || currentUser.role === 'advanced';
}

// 高级用户可在验收模式下查看验收工作量（但仅管理员可修改）
function canViewAcceptanceWorkload() {
    if (!currentUser) return false;
    if (currentUser.permissions && currentUser.permissions.acceptance) {
        return currentUser.permissions.acceptance.read === true;
    }
    return currentUser.role === 'admin' || currentUser.role === 'advanced';
}

function updatePointCreationButtons() {
    const addPointBtn = document.getElementById('addPointBtn');
    const watermarkBtn = document.getElementById('addByWatermarkBtn');
    const canCreate = canCreatePointInCurrentMode();
    if (addPointBtn) {
        addPointBtn.disabled = !canCreate;
        addPointBtn.title = !currentUser
            ? '添加点位 (需登录)'
            : (canCreate ? '添加点位' : '当前模式无新增点位权限');
    }
    if (watermarkBtn) {
        watermarkBtn.disabled = !canCreate || !canUploadMediaStage('before');
        watermarkBtn.title = !currentUser
            ? '通过水印照片添加 (需登录)'
            : !canCreate ? '当前模式无新增点位权限'
            : watermarkBtn.disabled ? '当前模式无整改前附件上传权限' : '通过水印照片添加';
    }
}

function getDefaultProgressFiltersForMode(mode = getCurrentViewMode()) {
    return new Set(
        mode === 'acceptance'
            ? ACCEPTANCE_DEFAULT_PROGRESS_FILTERS
            : CONSTRUCTION_DEFAULT_PROGRESS_FILTERS
    );
}

// ---- 筛选状态本地持久化（localStorage）：筛选状态一直保存，除非手动修改 ----
const FILTER_STORAGE_KEYS = {
    colorConstruction: 'gis_filter_colors_construction',
    colorAcceptance: 'gis_filter_colors_acceptance',
    urgency: 'gis_filter_urgencies',
    batch: 'gis_filter_batches'
};

function loadFilterSetFromStorage(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        if (raw === null) return new Set(fallback);
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
            const values = parsed.map(value => String(value)).filter(Boolean);
            if (values.length > 0) return new Set(values);
        }
        return new Set(fallback);
    } catch (err) {
        return new Set(fallback);
    }
}

function saveFilterSetToStorage(key, set) {
    try {
        localStorage.setItem(key, JSON.stringify(Array.from(set)));
    } catch (err) {
        // 存储失败不影响功能
    }
}

function getProgressFilterStorageKey(mode = getCurrentViewMode()) {
    return mode === 'acceptance'
        ? FILTER_STORAGE_KEYS.colorAcceptance
        : FILTER_STORAGE_KEYS.colorConstruction;
}

function resetProgressFiltersForMode(mode = getCurrentViewMode()) {
    currentColorFilters = loadFilterSetFromStorage(
        getProgressFilterStorageKey(mode),
        getDefaultProgressFiltersForMode(mode)
    );
}

function resetUrgencyFiltersForMode(mode = getCurrentViewMode()) {
    currentUrgencyFilters = mode === 'acceptance'
        ? new Set()
        : loadFilterSetFromStorage(FILTER_STORAGE_KEYS.urgency, DEFAULT_URGENCY_FILTERS);
}

function resetBatchFiltersForMode(mode = getCurrentViewMode()) {
    currentBatchFilters = loadFilterSetFromStorage(FILTER_STORAGE_KEYS.batch, []);
    pruneBatchFilters();
}

function pruneBatchFilters() {
    if (!batchesLoaded) return false;
    const valid = new Set(batches);
    let changed = false;
    for (const value of Array.from(currentBatchFilters)) {
        if (value !== UNASSIGNED_BATCH_FILTER && !valid.has(value)) {
            currentBatchFilters.delete(value);
            changed = true;
        }
    }
    if (changed) {
        saveFilterSetToStorage(FILTER_STORAGE_KEYS.batch, currentBatchFilters);
    }
    return changed;
}

function updateBatchToggleButton(toggle) {
    if (!toggle) return;
    const count = currentBatchFilters.size;
    toggle.classList.toggle('active', count > 0);
    toggle.title = count > 0 ? `批次（已选 ${count} 项）` : '批次';
}

function getActiveProgressOptions() {
    return isAcceptanceMode()
        ? ACCEPTANCE_PROGRESS_OPTIONS
        : CONSTRUCTION_PROGRESS_OPTIONS;
}

function hasActiveMapFilterSelection() {
    if (currentColorFilters.size === 0) {
        return false;
    }
    if (!isAcceptanceMode() && currentUrgencyFilters.size === 0) {
        return false;
    }
    return true;
}

function filterVisiblePointsByActiveFilters(points) {
    return (Array.isArray(points) ? points : []).filter(point => {
        const progressValue = isAcceptanceMode()
            ? normalizeAcceptanceStatus(point && point.acceptance_status)
            : String(point && point.color || '').trim().toLowerCase();
        if (!currentColorFilters.has(progressValue)) {
            return false;
        }
        if (!isAcceptanceMode()) {
            const urgencyValue = resolveUrgencyForColor(point && point.color, point && point.urgency);
            if (!currentUrgencyFilters.has(urgencyValue)) {
                return false;
            }
        }
        if (currentTagFilters.size && !window.PointTags.matchesFilter(point, currentTagFilters)) return false;
        if (currentBatchFilters.size > 0) {
            const pointBatch = String((point && point.batch) || '').trim();
            const matchesBatch = pointBatch
                ? currentBatchFilters.has(pointBatch)
                : currentBatchFilters.has(UNASSIGNED_BATCH_FILTER);
            if (!matchesBatch) {
                return false;
            }
        }
        return true;
    });
}

function getCurrentProgressLabel(point) {
    if (isAcceptanceMode()) {
        return acceptanceStatusLabels[normalizeAcceptanceStatus(point.acceptance_status)] || '待验收';
    }
    return colorLabels[point.color] || point.color || '-';
}

function getAcceptanceStatusColorVar(status) {
    const normalizedStatus = normalizeAcceptanceStatus(status);
    if (normalizedStatus === 'accepted') {
        return 'var(--point-green)';
    }
    if (normalizedStatus === 'rectification_required') {
        return 'var(--point-blue)';
    }
    return 'var(--point-yellow)';
}


function getDefaultMapCenterForRegion(region) {
    return (configuredRegionCenters[region] || REGION_DEFAULT_MAP_CENTERS[region] || DEFAULT_MAP_CENTER).slice();
}


function canEditAcceptanceVisibility(point) {
    return !!point && point.visible_in_construction === true;
}

function buildTwoLineLabel(label) {
    const text = String(label || '').trim();
    if (!text) return '';
    if (text.length <= 3) {
        return `<span class="color-filter-text">${escapeHtml(text)}</span>`;
    }

    const splitIndex = text.length === 4 ? 2 : Math.ceil(text.length / 2);
    return `<span class="color-filter-text two-line"><span>${escapeHtml(text.slice(0, splitIndex))}</span><span>${escapeHtml(text.slice(splitIndex))}</span></span>`;
}

function renderProgressFilters() {
    const container = document.getElementById('progressFilterButtons');
    if (!container) return;

    container.innerHTML = getActiveProgressOptions().map(option => {
        const isActive = currentColorFilters.has(option.value);
        return `
            <button
                class="color-filter${isActive ? ' active' : ''}"
                type="button"
                data-color="${option.value}"
                title="${escapeHtml(option.label)}"
            >
                ${buildTwoLineLabel(option.label)}
            </button>
        `;
    }).join('');
}

function renderUrgencyFilters() {
    const row = document.getElementById('urgencyFilterRow');
    const container = document.getElementById('urgencyFilterButtons');
    if (!row || !container) return;

    if (isAcceptanceMode()) {
        row.style.display = 'none';
        container.innerHTML = '';
        currentUrgencyFilters.clear();
        return;
    }

    row.style.display = '';
    const options = [
        { value: 'urgent', className: 'urgent', title: '建设派单', label: '建设派单' },
        { value: 'important', className: 'important', title: '维护派单', label: '维护派单' },
        { value: 'minor', className: 'minor', title: '待派单', label: '待派单' }
    ];
    container.innerHTML = options.map(option => {
        const isActive = currentUrgencyFilters.has(option.value);
        return `
            <button
                class="color-filter urgency-filter${isActive ? ' active' : ''}"
                type="button"
                data-urgency="${option.value}"
                title="${option.title}"
            >
                ${buildTwoLineLabel(option.label)}
            </button>
        `;
    }).join('');
}

function renderBatchFilters() {
    const row = document.getElementById('batchFilterRow');
    const container = document.getElementById('batchFilterButtons');
    if (!row || !container) return;

    if (!batchesLoaded) {
        row.style.display = 'none';
        container.innerHTML = '';
        return;
    }

    if (batches.length === 0) {
        row.style.display = 'none';
        container.innerHTML = '';
        if (currentBatchFilters.size > 0) {
            currentBatchFilters.clear();
            saveFilterSetToStorage(FILTER_STORAGE_KEYS.batch, currentBatchFilters);
        }
        return;
    }

    pruneBatchFilters();
    row.style.display = '';

    // 所有批次条目统一放进"批次"下拉菜单，并保留"未指定批次"选项避免筛掉空批次点位
    const batchOptions = [
        { value: UNASSIGNED_BATCH_FILTER, label: '未指定批次' },
        ...batches.map(option => ({ value: option, label: option }))
    ];
    const items = batchOptions.map(option => {
        const isChecked = currentBatchFilters.has(option.value);
        return `
            <label class="batch-overflow-item${isChecked ? ' checked' : ''}">
                <input type="checkbox" data-batch="${escapeHtml(option.value)}" ${isChecked ? 'checked' : ''}>
                <span>${escapeHtml(option.label)}</span>
            </label>
        `;
    }).join('');

    const hasActiveBatch = currentBatchFilters.size > 0;
    container.innerHTML = `
        <div class="batch-more-wrapper">
            <button type="button" class="color-filter batch-more-toggle${hasActiveBatch ? ' active' : ''}" title="${hasActiveBatch ? `批次（已选 ${currentBatchFilters.size} 项）` : '批次'}">
                ${buildTwoLineLabel('批次')}
            </button>
            <div class="batch-overflow-panel">
                <div class="batch-overflow-toolbar">
                    <input type="text" class="batch-overflow-search" placeholder="搜索批次" aria-label="搜索批次">
                    <button type="button" class="batch-overflow-clear"${hasActiveBatch ? '' : ' disabled'}>清空</button>
                </div>
                <div class="batch-overflow-list">${items}</div>
                <div class="batch-overflow-empty" style="display: none;">无匹配批次</div>
            </div>
        </div>
    `;

    const toggle = container.querySelector('.batch-more-toggle');
    const panel = container.querySelector('.batch-overflow-panel');
    const clearBtn = container.querySelector('.batch-overflow-clear');
    if (toggle && panel) {
        toggle.addEventListener('click', (e) => {
            e.stopPropagation();
            panel.classList.toggle('open');
            if (panel.classList.contains('open')) {
                const search = panel.querySelector('.batch-overflow-search');
                if (search) {
                    search.value = '';
                    filterBatchOverflowItems(panel, '');
                    search.focus();
                }
            }
        });
    }

    const overflowSearch = container.querySelector('.batch-overflow-search');
    if (overflowSearch) {
        const list = container.querySelector('.batch-overflow-list');
        const emptyHint = container.querySelector('.batch-overflow-empty');
        const applyFilter = () => filterBatchOverflowItems(panel, overflowSearch.value, list, emptyHint);
        overflowSearch.addEventListener('input', applyFilter);
        // 阻止点击搜索框时触发外部的 document click 关闭逻辑
        overflowSearch.addEventListener('click', (e) => e.stopPropagation());
    }

    if (clearBtn) {
        clearBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (currentBatchFilters.size === 0) return;
            currentBatchFilters.clear();
            saveFilterSetToStorage(FILTER_STORAGE_KEYS.batch, currentBatchFilters);
            container.querySelectorAll('.batch-overflow-item input[type="checkbox"]').forEach(cb => {
                cb.checked = false;
                cb.closest('.batch-overflow-item')?.classList.remove('checked');
            });
            clearBtn.disabled = true;
            updateBatchToggleButton(toggle);
            loadPoints();
        });
    }

    container.querySelectorAll('.batch-overflow-item input[type="checkbox"]').forEach(cb => {
        cb.addEventListener('change', () => {
            const value = String(cb.dataset.batch || '').trim();
            if (!value) return;
            if (cb.checked) {
                currentBatchFilters.add(value);
            } else {
                currentBatchFilters.delete(value);
            }
            saveFilterSetToStorage(FILTER_STORAGE_KEYS.batch, currentBatchFilters);
            cb.closest('.batch-overflow-item').classList.toggle('checked', cb.checked);
            if (clearBtn) clearBtn.disabled = currentBatchFilters.size === 0;
            // 同步"批次"按钮的选中（深色边框）样式，与其它筛选按钮一致
            updateBatchToggleButton(toggle);
            loadPoints();
        });
    });

    // 将"批次"下拉（含竖分割线）移动到目标行最右侧，避免移动端单独占一行
    relocateBatchControls();
}

// 移动端：批次按钮合并到目标筛选行最右侧（施工模式→派单状态行，验收模式→进度筛选行）。
// 桌面端因 .mobile-filter-row 使用 display:contents，移动后视觉布局保持不变。
function relocateBatchControls() {
    const batchRow = document.getElementById('batchFilterRow');
    const batchButtons = document.getElementById('batchFilterButtons');
    const divider = document.getElementById('batchFilterDivider');
    if (!batchRow || !batchButtons) return;

    const targetRow = isAcceptanceMode()
        ? document.getElementById('progressFilterRow')
        : document.getElementById('urgencyFilterRow');
    if (!targetRow) return;

    if (divider) targetRow.appendChild(divider);
    targetRow.appendChild(batchButtons);

    // 内容已移出，隐藏空的批次行，避免移动端产生空行间距
    batchRow.style.display = 'none';
}

function filterBatchOverflowItems(panel, keyword, list, emptyHint) {
    if (!panel) return;
    const text = String(keyword || '').trim().toLowerCase();
    const items = (list || panel.querySelector('.batch-overflow-list'))?.querySelectorAll('.batch-overflow-item');
    if (!items || items.length === 0) return;

    let visibleCount = 0;
    items.forEach(item => {
        const label = String(item.textContent || '').trim().toLowerCase();
        const matches = !text || label.includes(text);
        item.style.display = matches ? '' : 'none';
        if (matches) visibleCount += 1;
    });

    const hint = emptyHint || panel.querySelector('.batch-overflow-empty');
    if (hint) {
        hint.style.display = visibleCount === 0 ? '' : 'none';
    }
}

function renderProgressSelect(selectedValue) {
    const pointColorSelect = document.getElementById('pointColor');
    if (!pointColorSelect) return;

    const options = getActiveProgressOptions();
    pointColorSelect.innerHTML = options.map(option => `
        <option value="${option.value}">${option.label}</option>
    `).join('');

    const fallback = options[0] ? options[0].value : '';
    pointColorSelect.value = options.some(option => option.value === selectedValue) ? selectedValue : fallback;
}

function renderBatchOptions(selectedValue) {
    const pointBatchSelect = document.getElementById('pointBatch');
    if (!pointBatchSelect) return;

    pointBatchSelect.innerHTML = [
        '<option value="">未指定批次</option>',
        ...batches.map(option => `
            <option value="${escapeHtml(option)}" ${option === selectedValue ? 'selected' : ''}>${escapeHtml(option)}</option>
        `)
    ].join('');

    if (selectedValue && batches.includes(selectedValue)) {
        pointBatchSelect.value = selectedValue;
    } else {
        pointBatchSelect.value = '';
    }
}

function updateAcceptanceIssueVisibility(status) {
    const issueGroup = document.getElementById('pointAcceptanceIssueGroup');
    if (!issueGroup) return;
    const isAcceptance = isAcceptanceMode();
    const isRectification = isAcceptance && normalizeAcceptanceStatus(status) === 'rectification_required';
    // 验收模式始终显示"验收问题"栏，仅当验收状态为"验收需整改"时才可编辑
    issueGroup.style.display = isAcceptance ? 'block' : 'none';
    const issueInput = document.getElementById('pointAcceptanceIssue');
    if (issueInput) {
        issueInput.disabled = !isRectification;
        issueInput.placeholder = isRectification
            ? '请填写验收需整改的问题说明'
            : '请先将验收状态改为"验收需整改"后再填写';
    }
}

function applyPointFormMode(selectedValue) {
    renderProgressSelect(selectedValue);

    const urgencyGroup = document.getElementById('pointUrgencyGroup');
    const acceptanceGroup = document.getElementById('pointAcceptanceMediaGroup');
    const batchGroup = document.getElementById('pointBatchGroup');
    const pointColorSelect = document.getElementById('pointColor');

    if (isAcceptanceMode()) {
        if (urgencyGroup) {
            urgencyGroup.style.display = 'none';
        }
        if (acceptanceGroup) {
            acceptanceGroup.style.display = 'block';
        }
        if (batchGroup) {
            batchGroup.style.display = 'block';
            renderBatchOptions('');
        }
        if (pointColorSelect && !pointColorSelect.value) {
            pointColorSelect.value = 'pending_acceptance';
        }
        updateAcceptanceIssueVisibility(pointColorSelect ? pointColorSelect.value : selectedValue);
        return;
    }

    if (urgencyGroup) {
        urgencyGroup.style.display = '';
    }
    if (acceptanceGroup) {
        acceptanceGroup.style.display = 'none';
    }
    if (batchGroup) {
        batchGroup.style.display = 'block';
        renderBatchOptions('');
    }
    updateAcceptanceIssueVisibility('');
    if (pointColorSelect) {
        updateUrgencyControlForColor(pointColorSelect.value || 'blue');
    }
}

function applyModeToggleVisibility() {
    const modeToggleBtn = document.getElementById('modeToggleBtn');
    if (!modeToggleBtn) return;
    modeToggleBtn.style.display = canUseWatermarkMode() ? '' : 'none';
    modeToggleBtn.querySelector('[value="acceptance"]').disabled = !canUseAcceptanceMode();
    modeToggleBtn.value = watermarkMode ? 'watermark' : getCurrentViewMode();
}

function closeAllDetailWindows() {
    const issueDialog = document.getElementById('acceptanceIssueModal');
    if (issueDialog?.open) issueDialog.close();
    activeDetailWindows.forEach(windowState => {
        if (windowState && windowState.element) {
            windowState.element.remove();
        }
    });
    activeDetailWindows = [];
}

function applyViewModeUI() {
    ensureViewModeAllowedForCurrentUser();
    document.body.classList.toggle('watermark-mode', watermarkMode);
    setSearchEnabled(!!currentUser && !watermarkMode);
    renderProgressFilters();
    renderUrgencyFilters();
    renderBatchFilters();
    applyModeToggleVisibility();
    updatePointCreationButtons();
    applyPointFormMode(document.getElementById('pointColor') && document.getElementById('pointColor').value);
}

function handleViewModeToggle(nextMode) {
    if (!canUseWatermarkMode() || (nextMode === 'acceptance' && !canUseAcceptanceMode()) || !window.PointViewMode) {
        applyModeToggleVisibility();
        return;
    }
    if (isPointSubmitting) {
        applyModeToggleVisibility();
        showToast('正在保存点位，请稍后切换模式', 'warning');
        return;
    }

    mapModeRevision++;
    closeAllNavigationMenus();
    closeAllDetailWindows();
    if (document.getElementById('pointModal').style.display !== 'none') {
        closeEditWindow();
    }
    closeAcceptanceWorkloadModal();
    hideModal('imageModal');
    closeMobileSearch();
    const searchInput = document.getElementById('searchInput');
    if (searchInput) searchInput.value = '';
    const searchResults = document.getElementById('searchResults');
    if (searchResults) searchResults.style.display = 'none';
    searchPointsData = [];
    resetTagFilters();
    clearMarkers();
    allLoadedPoints = [];

    watermarkMode = nextMode === 'watermark';
    if (!watermarkMode) {
        watermarkMap?.leave();
        window.PointViewMode.setViewMode(nextMode);
        resetProgressFiltersForMode(nextMode);
        resetUrgencyFiltersForMode(nextMode);
        resetBatchFiltersForMode(nextMode);
    }
    applyViewModeUI();
    loadPoints();
    if (!watermarkMode) loadSearchData();
}

function syncUrgencyOptionLabels() {
    const pointUrgencySelect = document.getElementById('pointUrgency');
    if (!pointUrgencySelect) return;
}

const DETAIL_TITLE_COMPACT_THRESHOLD = 36;

function shouldUseCompactDetailTitle(title) {
    return String(title || '').trim().length >= DETAIL_TITLE_COMPACT_THRESHOLD;
}

function normalizeAcceptanceStatus(value, fallback = 'pending_acceptance') {
    const text = String(value || '').trim().toLowerCase();
    if (acceptanceStatusLabels[text]) {
        return text;
    }
    const matchedEntry = Object.entries(acceptanceStatusLabels).find(([, label]) => label === String(value || '').trim());
    return matchedEntry ? matchedEntry[0] : fallback;
}

function getMarkerAssetForAcceptanceStatus(status) {
    const normalizedStatus = normalizeAcceptanceStatus(status);
    return ACCEPTANCE_MARKER_ASSET_BY_STATUS[normalizedStatus] || ACCEPTANCE_MARKER_ASSET_BY_STATUS.pending_acceptance;
}

// Public settings (marker colors & matching rules) loaded from server
let publicSettings = null;

const MARKER_ASSET_BY_KEY = {
    green: '/assets/markers/pin_green.svg',
    yellow: '/assets/markers/pin_yellow.svg',
    blue: '/assets/markers/pin_blue.svg',
    orange: '/assets/markers/pin_orange.svg',
    magenta: '/assets/markers/pin_magenta.svg',
    gray: '/assets/markers/pin_gray.svg'
};

function getMarkerAssetByKey(markerKey) {
    return MARKER_ASSET_BY_KEY[markerKey] || MARKER_FALLBACK_ASSET;
}

function evaluateMarkerRule(rule, point) {
    if (!rule || !rule.enabled || !Array.isArray(rule.conditions) || rule.conditions.length === 0) {
        return false;
    }
    const logic = rule.logic === 'or' ? 'or' : 'and';
    const results = rule.conditions.map(cond => {
        if (!cond || !cond.field || !cond.value) return false;
        let actualValue = '';
        if (cond.field === 'color') {
            actualValue = String((point && point.color) || '').trim().toLowerCase();
        } else if (cond.field === 'urgency') {
            actualValue = resolveUrgencyForColor(point && point.color, point && point.urgency);
        } else if (cond.field === 'acceptance_status') {
            actualValue = normalizeAcceptanceStatus(point && point.acceptance_status);
        }
        return actualValue === String(cond.value).trim().toLowerCase();
    });
    return logic === 'or' ? results.some(Boolean) : results.every(Boolean);
}

function getMarkerKeyFromRules(point) {
    if (!publicSettings || !Array.isArray(publicSettings.marker_rules)) return null;
    for (const rule of publicSettings.marker_rules) {
        if (rule && rule.enabled && rule.markerKey && evaluateMarkerRule(rule, point)) {
            return rule.markerKey;
        }
    }
    return null;
}

function getMarkerAssetForPoint(point) {
    // 优先应用管理员配置的匹配规则
    const ruleMarkerKey = getMarkerKeyFromRules(point);
    if (ruleMarkerKey) {
        return getMarkerAssetByKey(ruleMarkerKey);
    }
    // 回退到默认映射逻辑
    const colorValue = point && point.color;
    return isAcceptanceMode()
        ? getMarkerAssetForAcceptanceStatus(point && point.acceptance_status)
        : ['yellow', 'blue'].includes(colorValue)
        ? getMarkerAssetForUrgency(resolveUrgencyForColor(colorValue, point && point.urgency))
        : getMarkerAssetForColor(colorValue);
}

// Make element draggable
function makeDraggable(element, handle) {
    if (!element || !handle) return;

    if (typeof element.__dragCleanup === 'function') {
        element.__dragCleanup();
    }

    // A title is both the drag handle and a copy action. Keep taps native;
    // suppress only the pointer click generated at the end of a drag.
    let dragged = false;
    const suppressDragClick = event => {
        if (dragged && event.detail && event.target.closest('.detail-name')) {
            event.stopPropagation();
            event.preventDefault();
        }
    };
    let startPointerX = 0;
    let startPointerY = 0;
    let startLeft = 0;
    let startTop = 0;
    const isInteractiveTarget = (target) => {
        if (!target || !target.closest) return false;
        return !!target.closest('button, input, select, textarea, a, .window-actions, .detail-tags');
    };

    const startDrag = (clientX, clientY) => {
        const rect = element.getBoundingClientRect();
        dragged = false;
        startPointerX = clientX;
        startPointerY = clientY;
        startLeft = rect.left + window.scrollX;
        startTop = rect.top + window.scrollY;
        element.style.left = startLeft + 'px';
        element.style.top = startTop + 'px';
        element.style.transform = 'none';
        bringToFront(element);
    };

    const onDrag = (clientX, clientY) => {
        if (!dragged && Math.hypot(clientX - startPointerX, clientY - startPointerY) < 5) return;
        dragged = true;
        element.style.left = (startLeft + clientX - startPointerX) + 'px';
        element.style.top = (startTop + clientY - startPointerY) + 'px';
    };

    const stopDrag = () => {
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
        document.removeEventListener('touchmove', onTouchMove);
        document.removeEventListener('touchend', onTouchEnd);
        document.removeEventListener('touchcancel', onTouchEnd);
    };

    const onMouseDown = (e) => {
        if (isInteractiveTarget(e.target)) return;
        e.preventDefault();
        startDrag(e.clientX, e.clientY);
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    };

    const onMouseMove = (e) => {
        e.preventDefault();
        onDrag(e.clientX, e.clientY);
    };

    const onMouseUp = () => {
        stopDrag();
    };

    const onTouchStart = (e) => {
        if (!e.touches || e.touches.length !== 1) return;
        if (isInteractiveTarget(e.target)) return;
        if (!e.target.closest('.detail-name')) e.preventDefault();
        const touch = e.touches[0];
        startDrag(touch.clientX, touch.clientY);
        document.addEventListener('touchmove', onTouchMove, { passive: false });
        document.addEventListener('touchend', onTouchEnd);
        document.addEventListener('touchcancel', onTouchEnd);
    };

    const onTouchMove = (e) => {
        if (!e.touches || e.touches.length !== 1) return;
        e.preventDefault();
        const touch = e.touches[0];
        onDrag(touch.clientX, touch.clientY);
    };

    const onTouchEnd = () => {
        stopDrag();
    };

    handle.addEventListener('click', suppressDragClick, true);
    handle.addEventListener('mousedown', onMouseDown);
    handle.addEventListener('touchstart', onTouchStart, { passive: false });

    element.__dragCleanup = () => {
        stopDrag();
        handle.removeEventListener('click', suppressDragClick, true);
        handle.removeEventListener('mousedown', onMouseDown);
        handle.removeEventListener('touchstart', onTouchStart);
    };
}

// Bring window to front
function bringToFront(element) {
    zIndexCounter++;
    element.style.zIndex = zIndexCounter;

    document.querySelectorAll('.floating-window').forEach(w => w.classList.remove('active-window'));
    element.classList.add('active-window');
}

function normalizeMediaStage(stage) {
    const value = String(stage || '').trim().toLowerCase();
    if (value === 'after' || value === 'acceptance' || value === 'rectification') {
        return value;
    }
    return 'before';
}

function getMediaLimitForStage(stage) {
    const normalized = normalizeMediaStage(stage);
    return (normalized === 'acceptance' || normalized === 'rectification') ? MAX_ACCEPTANCE_FILES : MAX_PENDING_FILES;
}

function getMediaCacheKey(context, pointId, stage) {
    return `${context}:${pointId}:${normalizeMediaStage(stage)}`;
}

function getFormMediaIds(stage) {
    const normalizedStage = normalizeMediaStage(stage);
    const suffix = normalizedStage === 'after'
        ? 'After'
        : normalizedStage === 'acceptance'
            ? 'Acceptance'
            : normalizedStage === 'rectification'
                ? 'Rectification'
                : 'Before';
    return {
        inputId: `point${suffix}Media`,
        selectBtnId: `select${suffix}MediaBtn`,
        pasteBtnId: `paste${suffix}MediaBtn`,
        existingPreviewId: `existing${suffix}MediaPreview`,
        selectedPreviewId: `selected${suffix}FilesPreview`
    };
}

function getPointMediaByStage(point, stage) {
    const normalizedStage = normalizeMediaStage(stage);
    if (normalizedStage === 'acceptance') {
        return Array.isArray(point.acceptance_images) ? point.acceptance_images : [];
    }
    if (normalizedStage === 'after') {
        return Array.isArray(point.after_images) ? point.after_images : [];
    }
    if (normalizedStage === 'rectification') {
        return Array.isArray(point.rectification_images) ? point.rectification_images : [];
    }
    if (Array.isArray(point.before_images)) {
        return point.before_images;
    }
    return Array.isArray(point.images) ? point.images : [];
}

function buildMediaItems(images) {
    if (!Array.isArray(images)) return [];
    return images.map(img => {
        const filename = img.filename || '';
        const isVideo = /\.(mp4|webm|mov|avi|mkv)$/i.test(filename);
        return {
            src: `/uploads/${filename}`,
            type: isVideo ? 'video' : 'image',
            stage: normalizeMediaStage(img.stage)
        };
    });
}

function openMediaViewer(cacheKey, index) {
    const items = pointMediaCache[cacheKey] || [];
    if (items.length === 0) return;

    const safeIndex = Math.min(Math.max(index, 0), items.length - 1);
    mediaViewerState = { cacheKey, items, index: safeIndex };
    renderMediaViewer();
    showModal('imageModal');
}

function getActivePreviewMedia() {
    const previewImage = document.getElementById('previewImage');
    const previewVideo = document.getElementById('previewVideo');

    if (previewVideo && previewVideo.style.display !== 'none') {
        return previewVideo;
    }
    return previewImage || previewVideo || null;
}

function clampMediaViewerTranslation(nextX, nextY) {
    const activeMedia = getActivePreviewMedia();
    const previewContainer = document.querySelector('#imageModal .image-preview-content');
    if (!activeMedia || !previewContainer) {
        return { x: nextX, y: nextY };
    }

    const scale = Math.max(1, Number(mediaViewerZoomState.scale) || 1);
    if (scale <= 1.001) {
        return { x: 0, y: 0 };
    }

    const containerRect = previewContainer.getBoundingClientRect();
    const mediaRect = activeMedia.getBoundingClientRect();
    const maxTranslateX = Math.max(0, (mediaRect.width - containerRect.width) / 2);
    const maxTranslateY = Math.max(0, (mediaRect.height - containerRect.height) / 2);

    return {
        x: Math.min(maxTranslateX, Math.max(-maxTranslateX, nextX)),
        y: Math.min(maxTranslateY, Math.max(-maxTranslateY, nextY))
    };
}

function applyMediaViewerZoom() {
    const previewImage = document.getElementById('previewImage');
    const previewVideo = document.getElementById('previewVideo');
    const { scale, translateX, translateY, isDragging } = mediaViewerZoomState;

    [previewImage, previewVideo].forEach(element => {
        if (!element) return;
        element.style.transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`;
        element.classList.toggle('zoomed-media', scale > 1.001);
        element.classList.toggle('dragging-media', isDragging);
    });
}

function setMediaViewerScale(nextScale) {
    const clampedScale = Math.min(4, Math.max(1, Number(nextScale) || 1));
    mediaViewerZoomState.scale = clampedScale;
    if (clampedScale <= 1.001) {
        mediaViewerZoomState.translateX = 0;
        mediaViewerZoomState.translateY = 0;
        applyMediaViewerZoom();
        return;
    }

    applyMediaViewerZoom();
    const clampedTranslate = clampMediaViewerTranslation(
        mediaViewerZoomState.translateX,
        mediaViewerZoomState.translateY
    );
    mediaViewerZoomState.translateX = clampedTranslate.x;
    mediaViewerZoomState.translateY = clampedTranslate.y;
    applyMediaViewerZoom();
}

function setMediaViewerTranslation(nextX, nextY) {
    const clampedTranslate = clampMediaViewerTranslation(nextX, nextY);
    mediaViewerZoomState.translateX = clampedTranslate.x;
    mediaViewerZoomState.translateY = clampedTranslate.y;
    applyMediaViewerZoom();
}

function resetMediaViewerZoom() {
    mediaViewerZoomState = {
        scale: 1,
        translateX: 0,
        translateY: 0,
        pinchStartDistance: 0,
        pinchStartScale: 1,
        isDragging: false,
        dragStartX: 0,
        dragStartY: 0,
        dragOriginX: 0,
        dragOriginY: 0
    };
    applyMediaViewerZoom();
}

function getTouchDistance(touches) {
    if (!touches || touches.length < 2) return 0;
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.hypot(dx, dy);
}

function startMediaViewerDrag(clientX, clientY) {
    if (mediaViewerZoomState.scale <= 1.001) return;
    mediaViewerZoomState.isDragging = true;
    mediaViewerZoomState.dragStartX = clientX;
    mediaViewerZoomState.dragStartY = clientY;
    mediaViewerZoomState.dragOriginX = mediaViewerZoomState.translateX;
    mediaViewerZoomState.dragOriginY = mediaViewerZoomState.translateY;
    applyMediaViewerZoom();
}

function updateMediaViewerDrag(clientX, clientY) {
    if (!mediaViewerZoomState.isDragging) return;
    const nextX = mediaViewerZoomState.dragOriginX + (clientX - mediaViewerZoomState.dragStartX);
    const nextY = mediaViewerZoomState.dragOriginY + (clientY - mediaViewerZoomState.dragStartY);
    setMediaViewerTranslation(nextX, nextY);
}

function stopMediaViewerDrag() {
    if (!mediaViewerZoomState.isDragging) return;
    mediaViewerZoomState.isDragging = false;
    applyMediaViewerZoom();
}

function renderMediaViewer() {
    const previewImage = document.getElementById('previewImage');
    const previewVideo = document.getElementById('previewVideo');
    const prevBtn = document.getElementById('mediaPrevBtn');
    const nextBtn = document.getElementById('mediaNextBtn');

    if (!previewImage || !previewVideo) return;

    const currentItem = mediaViewerState.items[mediaViewerState.index];
    if (!currentItem) return;

    previewVideo.pause();
    previewVideo.removeAttribute('src');
    previewVideo.load();

    if (currentItem.type === 'video') {
        previewImage.style.display = 'none';
        previewVideo.style.display = 'block';
        previewVideo.src = currentItem.src;
        previewVideo.load();
    } else {
        previewVideo.style.display = 'none';
        previewImage.style.display = 'block';
        previewImage.src = currentItem.src;
    }

    if (prevBtn && nextBtn) {
        const hasMultiple = mediaViewerState.items.length > 1;
        prevBtn.style.display = hasMultiple ? 'flex' : 'none';
        nextBtn.style.display = hasMultiple ? 'flex' : 'none';
        prevBtn.disabled = mediaViewerState.index <= 0;
        nextBtn.disabled = mediaViewerState.index >= mediaViewerState.items.length - 1;
    }

    resetMediaViewerZoom();
}

function resetMediaViewer() {
    const previewImage = document.getElementById('previewImage');
    const previewVideo = document.getElementById('previewVideo');

    if (previewVideo) {
        previewVideo.pause();
        previewVideo.removeAttribute('src');
        previewVideo.load();
        previewVideo.style.display = 'none';
    }

    if (previewImage) {
        previewImage.removeAttribute('src');
        previewImage.style.display = 'block';
    }

    mediaViewerState = { cacheKey: null, items: [], index: 0 };
    resetMediaViewerZoom();
}

function setupDetailMediaSection(windowEl, pointId, stage, images) {
    const normalizedStage = normalizeMediaStage(stage);
    const section = windowEl.querySelector(`.detail-media-section[data-stage="${normalizedStage}"]`);
    if (!section) return;

    const shouldShowSection = normalizedStage !== 'acceptance' || isAcceptanceMode();
    section.style.display = shouldShowSection ? 'block' : 'none';
    if (!shouldShowSection) {
        return;
    }

    const imagesGrid = section.querySelector('.images-grid');
    const uploadDiv = section.querySelector('.image-upload');
    const fileInput = section.querySelector('.image-input');
    const uploadBtn = section.querySelector('.upload-image-btn');
    const clipboardBtn = section.querySelector('.clipboard-image-btn');
    const mediaItems = buildMediaItems(images);
    const cacheKey = getMediaCacheKey('detail', pointId, normalizedStage);

    if (imagesGrid) {
        imagesGrid.innerHTML = '';
    }

    pointMediaCache[cacheKey] = mediaItems;

    mediaItems.forEach((item, index) => {
        const mediaItem = document.createElement('div');
        mediaItem.className = 'image-item';
        mediaItem.dataset.index = index;
        mediaItem.dataset.cacheKey = cacheKey;
        if (item.type === 'video') {
            mediaItem.innerHTML = `<video src="${item.src}" preload="metadata"></video><div class="video-indicator">视频</div>`;
        } else {
            mediaItem.innerHTML = `<img src="${item.src}" loading="lazy">`;
        }
        mediaItem.addEventListener('click', () => openMediaViewer(cacheKey, index));
        if (imagesGrid) {
            imagesGrid.appendChild(mediaItem);
        }
    });

    if (!uploadDiv || !fileInput || !uploadBtn) {
        return;
    }

    const mediaLimit = getMediaLimitForStage(normalizedStage);
    const canUpload = canUploadMediaStage(normalizedStage) && mediaItems.length < mediaLimit;
    uploadDiv.style.display = canUpload ? 'block' : 'none';

    if (!canUpload) {
        fileInput.value = '';
        fileInput.onchange = null;
        uploadBtn.onclick = null;
        if (clipboardBtn) clipboardBtn.onclick = null;
        return;
    }

    uploadBtn.onclick = () => fileInput.click();
    fileInput.onchange = (e) => handleDetailImageUpload(e, pointId, normalizedStage);
    if (clipboardBtn) {
        clipboardBtn.onclick = () => handleDetailClipboardImage(pointId, normalizedStage);
    }
}

// 详情界面"遗留问题整改"区块：验收模式下任何进度均可见；任何已登录用户可添加，
// 仅高级用户与管理员可删除，普通用户只能添加与查看。
function setupDetailRectificationSection(windowEl, pointId, point, images) {
    const section = windowEl.querySelector('.detail-media-section[data-stage="rectification"]');
    if (!section) return;

    // 验收模式下该区域始终可见；任何进度都可增删媒体
    const shouldShow = isAcceptanceMode();
    section.style.display = shouldShow ? 'block' : 'none';
    if (!shouldShow) return;

    const imagesGrid = section.querySelector('.images-grid');
    const uploadDiv = section.querySelector('.image-upload');
    const fileInput = section.querySelector('.image-input');
    const uploadBtn = section.querySelector('.upload-image-btn');
    const clipboardBtn = section.querySelector('.clipboard-image-btn');
    const canDelete = canDeleteRectificationMedia();
    const mediaItems = buildMediaItems(images);
    const cacheKey = getMediaCacheKey('detail', pointId, 'rectification');
    pointMediaCache[cacheKey] = mediaItems;

    if (imagesGrid) {
        imagesGrid.innerHTML = '';
        images.forEach((img, index) => {
            const item = mediaItems[index];
            if (!item) return;
            const mediaItem = document.createElement('div');
            mediaItem.className = 'image-item';
            mediaItem.dataset.index = index;
            mediaItem.dataset.cacheKey = cacheKey;
            const deleteBtn = canDelete
                ? `<button type="button" class="delete-media-btn" data-point-id="${escapeHtml(pointId)}" data-image-id="${escapeHtml(img.id)}">×</button>`
                : '';
            if (item.type === 'video') {
                mediaItem.innerHTML = `<video src="${item.src}" preload="metadata"></video><div class="video-indicator">视频</div>${deleteBtn}`;
            } else {
                mediaItem.innerHTML = `<img src="${item.src}" loading="lazy">${deleteBtn}`;
            }
            mediaItem.addEventListener('click', (e) => {
                if (e.target.closest('.delete-media-btn')) {
                    deleteImage(pointId, img.id);
                    return;
                }
                openMediaViewer(cacheKey, index);
            });
            imagesGrid.appendChild(mediaItem);
        });
    }

    if (!uploadDiv || !fileInput || !uploadBtn) {
        return;
    }

    const mediaLimit = getMediaLimitForStage('rectification');
    const canUpload = canAddRectificationMedia() && mediaItems.length < mediaLimit;
    uploadDiv.style.display = canUpload ? 'block' : 'none';

    if (!canUpload) {
        fileInput.value = '';
        fileInput.onchange = null;
        uploadBtn.onclick = null;
        if (clipboardBtn) clipboardBtn.onclick = null;
        return;
    }

    uploadBtn.onclick = () => fileInput.click();
    fileInput.onchange = (e) => handleDetailImageUpload(e, pointId, 'rectification');
    if (clipboardBtn) {
        clipboardBtn.onclick = () => handleDetailClipboardImage(pointId, 'rectification');
    }
}

function closeAllNavigationMenus() {
    document.querySelectorAll('.window-nav-select.open').forEach(select => {
        select.classList.remove('open');
        const triggerBtn = select.querySelector('.window-nav-btn');
        if (triggerBtn) {
            triggerBtn.setAttribute('aria-expanded', 'false');
        }
    });
}

function setupDetailNavigationMenu(windowEl, point) {
    const navBtn = windowEl.querySelector('.window-nav-btn');
    if (!navBtn || !navBtn.parentNode) return;

    const navOptions = getPointNavigationOptions(point);
    const canNavigate = !!navOptions;
    const wrapper = document.createElement('div');
    wrapper.className = 'window-nav-select';

    navBtn.parentNode.insertBefore(wrapper, navBtn);
    wrapper.appendChild(navBtn);

    const dropdown = document.createElement('div');
    dropdown.className = 'window-nav-dropdown';
    dropdown.setAttribute('role', 'menu');
    dropdown.innerHTML = [
        '<button type="button" class="window-nav-option" data-provider="amap">高德地图</button>',
        '<button type="button" class="window-nav-option" data-provider="baidu">百度地图</button>'
    ].join('');
    wrapper.appendChild(dropdown);

    navBtn.disabled = !canNavigate;
    navBtn.title = canNavigate ? '选择导航方式' : '缺少有效经纬度，无法导航';
    navBtn.setAttribute('aria-expanded', 'false');
    navBtn.onclick = (event) => {
        event.stopPropagation();
        if (!canNavigate) return;

        const shouldOpen = !wrapper.classList.contains('open');
        closeAllNavigationMenus();
        if (shouldOpen) {
            wrapper.classList.add('open');
            navBtn.setAttribute('aria-expanded', 'true');
            bringToFront(windowEl);
        }
    };

    dropdown.querySelectorAll('.window-nav-option').forEach(optionBtn => {
        optionBtn.addEventListener('click', (event) => {
            event.stopPropagation();
            if (!navOptions) return;
            closeAllNavigationMenus();
            const provider = optionBtn.dataset.provider === 'baidu' ? 'baidu' : 'amap';
            const targetUrl = provider === 'baidu' ? navOptions.baidu : navOptions.amap;
            navigateWithUrl(targetUrl);
        });
    });
}

function promptAcceptanceIssue() {
    const dialog = document.getElementById('acceptanceIssueModal');
    if (dialog.open) return null;
    const input = document.getElementById('acceptanceIssueInput');
    const save = document.getElementById('acceptanceIssueSaveBtn');
    input.value = '';
    save.disabled = true;
    input.oninput = () => { save.disabled = !input.value.trim(); };
    document.getElementById('acceptanceIssueCancelBtn').onclick = () => dialog.close();
    dialog.onclick = event => { if (event.target === dialog) dialog.close(); };
    return new Promise(resolve => {
        let issue = null;
        dialog.onsubmit = event => {
            event.preventDefault();
            if (!input.value.trim()) return;
            issue = input.value.trim();
            dialog.close();
        };
        // Escape, backdrop, Cancel and view-mode changes all leave the selection untouched.
        dialog.onclose = () => {
            dialog.onsubmit = dialog.onclose = null;
            input.value = '';
            resolve(issue);
        };
        dialog.showModal();
    });
}

function requestDetailProgressUpdate(point, nextValue, forceRequirements = false, issue) {
    if (isAcceptanceMode()) {
        if (issue) {
            return api.updatePoint(point.id, { acceptance_status: 'rectification_required', acceptance_issue: issue }, { forceRequirements });
        }
        if (forceRequirements === true) {
            return api.updatePoint(point.id, { acceptance_status: normalizeAcceptanceStatus(nextValue), force_requirements: true });
        }
        return api.updatePoint(point.id, { acceptance_status: normalizeAcceptanceStatus(nextValue) });
    }
    if (forceRequirements === true) {
        return api.updatePoint(point.id, { color: nextValue, force_requirements: true });
    }
    return api.updatePoint(point.id, { color: nextValue });
}

function renderDetailProgressControl(windowEl, point, canEdit) {
    const detailColorEl = windowEl.querySelector('.detail-color');
    if (!detailColorEl) return;

    if (!canEdit) {
        detailColorEl.textContent = getCurrentProgressLabel(point);
        return;
    }

    // 施工/验收两种模式都支持通过下拉快速修改"进度"状态
    const options = getActiveProgressOptions();
    const currentValue = isAcceptanceMode()
        ? normalizeAcceptanceStatus(point.acceptance_status)
        : String(point.color || '').trim().toLowerCase();

    detailColorEl.innerHTML = `
        <select class="detail-progress-select" title="修改进度">
            ${options.map(option => `
                <option value="${escapeHtml(option.value)}" ${option.value === currentValue ? 'selected' : ''}>${escapeHtml(option.label)}</option>
            `).join('')}
        </select>
    `;

    const select = detailColorEl.querySelector('.detail-progress-select');
    if (!select) return;
    select.addEventListener('change', async () => {
        const nextValue = select.value;
        const previousValue = currentValue;
        const revision = mapModeRevision;
        let completedPoint;
        try {
            select.disabled = true;
            if (isAcceptanceMode()) {
                let issue;
                if (nextValue !== previousValue && nextValue === 'rectification_required' && !point.acceptance_issue?.trim()) {
                    if (!canEditPointField('acceptance_issue')) throw new Error('当前角色无权填写验收问题');
                    select.value = previousValue;
                    issue = await promptAcceptanceIssue();
                    if (!issue || revision !== mapModeRevision || !windowEl.isConnected) {
                        select.disabled = false;
                        select.focus();
                        return;
                    }
                }
                await requestPointWriteWithRequirementOverride(
                    forceRequirements => {
                        if (revision !== mapModeRevision || !isAcceptanceMode() || !canEditPointField('acceptance_status')
                            || (issue && !canEditPointField('acceptance_issue'))) throw new Error('当前模式或权限已变化，请刷新详情');
                        return requestDetailProgressUpdate(point, nextValue, forceRequirements, issue);
                    },
                    { hasPendingFiles: false, cancelledMessage: '已取消修改验收进度' }
                );
                showToast('验收进度已更新', 'success');
            } else {
                const saved = await requestPointWriteWithRequirementOverride(
                    forceRequirements => requestDetailProgressUpdate(point, nextValue, forceRequirements),
                    { hasPendingFiles: false, cancelledMessage: '已取消修改施工进度' }
                );
                completedPoint = saved;
                showToast('施工进度已更新', 'success');
            }
            if (revision !== mapModeRevision) return;
            await loadPoints();
            if (revision !== mapModeRevision) return;
            closeDetailWindow(point.id);
            openDetailWindow(point.id);
            maybeOpenConstructionWorkload(previousValue, completedPoint, revision);
        } catch (err) {
            // 无强制权限、取消确认或保存失败时，回滚下拉框，避免 UI 停留在未保存状态。
            select.value = previousValue;
            select.disabled = false;
            if (!isRequirementErrorHandled(err)) {
                showToast('更新进度失败: ' + (err && err.message ? err.message : '请求失败'), 'error');
            }
        }
    });
}

function renderDetailBatchControl(windowEl, point, canEdit) {
    const batchRow = windowEl.querySelector('.detail-batch-row');
    const batchEl = windowEl.querySelector('.detail-batch');
    if (!batchRow || !batchEl) return;

    // 施工/验收两种模式都显示批次，覆盖 .acceptance-only 的 display: none
    batchRow.style.display = 'flex';

    // 详情界面仅展示批次信息，不做下拉快速修改
    batchEl.textContent = point.batch || '-';
}

function setupAcceptanceVisibilityControl(windowEl, point) {
    const action = windowEl.querySelector('.detail-acceptance-visible-action');
    const checkbox = windowEl.querySelector('.detail-acceptance-visible-checkbox');
    if (!action || !checkbox) return;

    const canManage = isAcceptanceMode() && canEditPointField('visible_in_acceptance');
    action.style.display = canManage ? 'flex' : 'none';
    if (!canManage) return;

    checkbox.checked = !!point.visible_in_acceptance;
    checkbox.disabled = !canEditAcceptanceVisibility(point);
    if (checkbox.disabled) return;

    checkbox.addEventListener('change', async () => {
        const nextValue = !!checkbox.checked;
        try {
            checkbox.disabled = true;
            await api.updatePoint(point.id, { visible_in_acceptance: nextValue });
            showToast(nextValue ? '已设为验收可见' : '已取消验收可见', 'success');
            await loadPoints();
            if (!nextValue) {
                closeDetailWindow(point.id);
                return;
            }
            checkbox.disabled = false;
        } catch (err) {
            checkbox.checked = !nextValue;
            checkbox.disabled = false;
            showToast('更新验收可见状态失败: ' + err.message, 'error');
        }
    });
}

function renderDetailAcceptanceIssue(windowEl, point) {
    const row = windowEl.querySelector('.detail-acceptance-issue-row');
    const acceptanceIssueEl = windowEl.querySelector('.detail-acceptance-issue');
    const form = windowEl.querySelector('.detail-acceptance-issue-form');
    if (!row || !acceptanceIssueEl || !form) return;
    const visible = isAcceptanceMode();
    row.style.display = visible ? 'flex' : 'none';
    acceptanceIssueEl.textContent = point.acceptance_issue || '-';
    acceptanceIssueEl.hidden = !visible;
    form.hidden = true;
}

function hasAcceptanceWorkload(point) {
    return Object.values(point.acceptance_workload || {}).some(value => value != null && String(value).trim() !== '');
}

function canQuickFillWorkload() {
    return !watermarkMode && isAcceptanceMode() && canViewAcceptanceWorkload()
        && currentUser.permissions?.acceptance?.acceptance_workload_quick_fill === true;
}

function renderDetailWorkload(windowEl, point) {
    const action = windowEl.querySelector('.detail-workload-action');
    if (!action) return;
    const visible = isAcceptanceMode() && canViewAcceptanceWorkload();
    action.style.display = visible ? 'block' : 'none';
    if (!visible) return;

    const list = action.querySelector('.detail-workload-list');
    if (list) {
        const rows = [];
        for (const { key, label } of window.AcceptanceWorkloadConfig?.fields || []) {
            const value = Number(point.acceptance_workload?.[key]);
            if (!Number.isFinite(value) || value === 0) continue;
            rows.push(`<dt class="detail-label">${escapeHtml(label)}</dt><dd class="detail-value">${value}</dd>`);
        }
        list.innerHTML = rows.join('');
    }

    const fee = point.construction_fee;
    const missing = !hasAcceptanceWorkload(point);
    const quickFill = missing && canQuickFillWorkload();
    const button = action.querySelector('.workload-open-btn');
    if (button) button.onclick = () => openAcceptanceWorkloadModal(point, {
        quickFill: quickFill && !canEditPointField('acceptance_workload')
    });
    const feeElement = action.querySelector('.detail-construction-fee');
    if (!feeElement) return;
    if (quickFill) {
        const fill = document.createElement('button');
        fill.type = 'button';
        fill.className = 'workload-quick-fill-btn';
        fill.textContent = '未填写工作量';
        fill.title = '补填验收工作量和施工材料';
        fill.onclick = () => openAcceptanceWorkloadModal(point, { quickFill: true });
        feeElement.replaceChildren(fill);
    } else {
        // Older read-only responses may expose only the fee, not the workload.
        const feeOnly = point.acceptance_workload === undefined && fee != null;
        feeElement.textContent = missing && !feeOnly ? '未填写工作量' : fee == null ? '—' : `${fee} 元`;
    }
}

// Open Detail Window (Floating)
async function openDetailWindow(pointId) {
    if (watermarkMode) return;
    const revision = mapModeRevision;
    // Check if limits exceeded
    if (activeDetailWindows.length >= MAX_DETAIL_WINDOWS) {
        showToast('最多只能同时打开' + MAX_DETAIL_WINDOWS + '个详情窗口，请先关闭一个', 'warning');
        return;
    }

    // Check if already open for this point
    const existingIndex = activeDetailWindows.findIndex(w => w.id === pointId);
    if (existingIndex !== -1) {
        bringToFront(activeDetailWindows[existingIndex].element);
        return;
    }

    try {
        const point = await api.getPoint(pointId);

        // Clone template
        if (revision !== mapModeRevision) return;
        const template = document.getElementById('detailWindowTemplate');
        const clone = template.content.cloneNode(true);
        const windowEl = clone.querySelector('.floating-window');

        // Set ID and position
        const windowId = `detail-window-${pointId}`;
        windowEl.id = windowId;

        const offset = activeDetailWindows.length * 30;
        windowEl.style.top = `${100 + offset}px`;
        windowEl.style.setProperty('--detail-preferred-left', `${100 + offset}px`);
        const canEdit = canEditPointInCurrentMode();

        // Populate Data
        const detailNameEl = windowEl.querySelector('.detail-name');
        if (detailNameEl) {
            detailNameEl.textContent = point.name;
            detailNameEl.classList.toggle('detail-name-compact', shouldUseCompactDetailTitle(point.name));
            bindDetailCopy(detailNameEl, point.name, '点位名称', false);
            detailNameEl.title = `${point.name}（点击复制点位名称）`;
        }
        window.PointTags.render(windowEl.querySelector('.detail-tags'), point.tags, point.region);
        const formattedLng = formatPointCoordinate(point.lng);
        const formattedLat = formatPointCoordinate(point.lat);
        const detailLngEl = windowEl.querySelector('.detail-lng');
        const detailLatEl = windowEl.querySelector('.detail-lat');
        if (detailLngEl) {
            detailLngEl.textContent = formattedLng;
            bindDetailCopy(detailLngEl, formattedLng, '经度');
        }
        if (detailLatEl) {
            detailLatEl.textContent = formattedLat;
            bindDetailCopy(detailLatEl, formattedLat, '纬度');
        }
        const urgencyValue = resolveUrgencyForColor(point.color, point.urgency);
        renderDetailProgressControl(windowEl, point, canEdit && canEditPointField(isAcceptanceMode() ? 'acceptance_status' : 'color'));
        renderDetailBatchControl(windowEl, point, canEdit && canEditPointField('batch'));
        renderDetailAcceptanceIssue(windowEl, point);
        const detailUrgencyRow = windowEl.querySelector('.detail-urgency-row');
        if (detailUrgencyRow) {
            detailUrgencyRow.style.display = isAcceptanceMode() ? 'none' : '';
        }
        const detailUrgencyEl = windowEl.querySelector('.detail-urgency');
        if (detailUrgencyEl) {
            detailUrgencyEl.textContent = isAcceptanceMode()
                ? '-'
                : (urgencyLabels[urgencyValue] || '-');
        }
        const detailCreatorEl = windowEl.querySelector('.detail-creator');
        if (detailCreatorEl) {
            detailCreatorEl.textContent = point.creator_name || '-';
        }
        const detailTimeEl = windowEl.querySelector('.detail-time');
        if (detailTimeEl) {
            detailTimeEl.textContent = point.created_at ? new Date(point.created_at).toLocaleString() : '-';
        }
        windowEl.querySelector('.detail-reporter').textContent = point.reporter || '-';
        windowEl.querySelector('.detail-remark').textContent = point.remark || '-';

        const beforeImages = getPointMediaByStage(point, 'before');
        const afterImages = getPointMediaByStage(point, 'after');
        const acceptanceImages = getPointMediaByStage(point, 'acceptance');
        const rectificationImages = getPointMediaByStage(point, 'rectification');
        setupDetailMediaSection(windowEl, pointId, 'before', beforeImages);
        setupDetailMediaSection(windowEl, pointId, 'after', afterImages);
        setupDetailMediaSection(windowEl, pointId, 'acceptance', acceptanceImages);
        setupDetailRectificationSection(windowEl, pointId, point, rectificationImages);

        // Actions & Permissions
        const actionsDiv = windowEl.querySelector('.detail-actions');
        setupAcceptanceVisibilityControl(windowEl, point);
        renderDetailWorkload(windowEl, point);

        const canDelete = canDeletePointInCurrentMode();
        actionsDiv.style.display = canEdit || canDelete ? 'flex' : 'none';
        windowEl.querySelector('.edit-btn').style.display = canEdit ? '' : 'none';
        windowEl.querySelector('.delete-btn').style.display = canDelete ? '' : 'none';
        if (canEdit) windowEl.querySelector('.edit-btn').onclick = () => openEditPointModal(pointId);
        if (canDelete) windowEl.querySelector('.delete-btn').onclick = () => handleDeletePoint(pointId);

        setupDetailNavigationMenu(windowEl, point);

        // Close Button
        windowEl.querySelector('.window-close-btn').onclick = () => closeDetailWindow(pointId);
        windowEl.addEventListener('mousedown', () => bringToFront(windowEl));

        // Add to DOM
        document.body.appendChild(windowEl);

        // Make draggable
        makeDraggable(windowEl, windowEl.querySelector('.window-header'));

        // Add to active list
        activeDetailWindows.push({ id: pointId, element: windowEl });
        bringToFront(windowEl);
        windowEl.style.display = 'flex';

    } catch (err) {
        showToast('获取点位详情失败: ' + err.message, 'error');
    }
}

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
    window.MapReturnState?.prepareReload?.();
    initTheme();
    watermarkMap = createWatermarkMap({ api, getMap: () => map, toMapCoordinates: wgs84togcj02, notify: showToast });
    resetProgressFiltersForMode(getCurrentViewMode());
    resetUrgencyFiltersForMode(getCurrentViewMode());
    resetBatchFiltersForMode(getCurrentViewMode());
    initEventListeners();
    applyViewModeUI();

    await checkAuth();
    try {
        await loadAmapScript();
        initMap(window.MapReturnState?.restoreOnReload?.(currentUser?.id));
    } catch (err) {
        showToast(err.message, 'error');
        console.error('Amap init failed:', err);
    }

    const restored = restoreMapReturn();
    if (canUseWatermarkMode() && !watermarkMode) loadSearchData();
    await loadPoints(restored?.ownerId);

    await focusPointFromUrl();
});

function readMapCamera() {
    const center = map.getCenter();
    // Save the SDK's GCJ-02 view directly; this is not a point record.
    return {
        lng: center?.getLng(),
        lat: center?.getLat(),
        zoom: map.getZoom(),
        rotation: map.getRotation?.()
    };
}

function saveMapCameraForReload() {
    if (map && currentUser) window.MapReturnState?.saveForReload?.(currentUser.id, readMapCamera());
}

window.addEventListener('pagehide', saveMapCameraForReload);

function openConsoleFromMap(event) {
    if (!map || !canUseWatermarkMode() || event.defaultPrevented || event.button !== 0 ||
        event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;

    const url = window.MapReturnState?.save(currentUser.id, {
        ...readMapCamera(),
        mode: getCurrentViewMode(),
        watermark: watermarkMode,
        ownerId: watermarkMode ? watermarkMap?.getOwnerId() : undefined,
        filters: {
            progress: [...currentColorFilters],
            urgency: [...currentUrgencyFilters],
            batch: [...currentBatchFilters],
            tags: [...currentTagFilters]
        }
    }, event.currentTarget.href);
    if (url) {
        event.preventDefault();
        window.location.assign(url);
    }
}

function restoreMapReturn(persisted = false) {
    const camera = window.MapReturnState?.restore(canUseWatermarkMode() ? currentUser.id : null, persisted);
    if (!camera || !map) return;

    const mode = camera.mode === 'acceptance' && !canUseAcceptanceMode() ? 'construction' : camera.mode;
    window.PointViewMode.setViewMode(mode);
    if (watermarkMode && !camera.watermark) watermarkMap?.leave();
    watermarkMode = camera.watermark;
    if (camera.filters && mode === camera.mode) {
        currentColorFilters = new Set(camera.filters.progress);
        currentUrgencyFilters = new Set(camera.filters.urgency);
        currentBatchFilters = new Set(camera.filters.batch);
        currentTagFilters = new Set(camera.filters.tags || []);
    } else {
        resetProgressFiltersForMode(mode);
        resetUrgencyFiltersForMode(mode);
        resetBatchFiltersForMode(mode);
        resetTagFilters();
    }
    applyViewModeUI();
    map.setZoomAndCenter(camera.zoom, [camera.lng, camera.lat], true);
    if (camera.rotation !== undefined) map.setRotation?.(camera.rotation, true);
    return camera;
}

window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    if (api.token !== localStorage.getItem('token')) {
        window.location.reload();
        return;
    }
    const restored = restoreMapReturn(true);
    if (!restored) return;
    // BFCache kept the old pins and search results alive, even if the console did not switch modes.
    mapModeRevision++;
    closeAllDetailWindows();
    clearMarkers();
    allLoadedPoints = [];
    searchPointsData = [];
    const searchResults = document.getElementById('searchResults');
    if (searchResults) {
        searchResults.style.display = 'none';
        searchResults.replaceChildren();
    }
    loadPoints(restored.ownerId);
    if (!watermarkMode) loadSearchData();
});

function normalizeTheme(theme) {
    return theme === 'dark' ? 'dark' : 'light';
}

function applyTheme(theme, { persist = false } = {}) {
    const normalizedTheme = normalizeTheme(theme);
    document.documentElement.setAttribute('data-theme', normalizedTheme);
    if (persist) {
        localStorage.setItem('theme', normalizedTheme);
    }
    if (map && !isSatelliteMap) {
        map.setMapStyle(normalizedTheme === 'light' ? 'normal' : 'amap://styles/dark');
    }
}

function createSatelliteLayers() {
    if (typeof AMap === 'undefined' || !AMap.TileLayer || typeof AMap.TileLayer.Satellite !== 'function') {
        return [];
    }
    const layers = [new AMap.TileLayer.Satellite()];
    if (typeof AMap.TileLayer.RoadNet === 'function') {
        layers.push(new AMap.TileLayer.RoadNet());
    }
    return layers;
}

function updateSatelliteToggleButton() {
    const button = document.getElementById('satelliteToggleBtn');
    if (!button) return;
    button.classList.toggle('active', isSatelliteMap);
    button.setAttribute('aria-pressed', String(isSatelliteMap));
    const label = isSatelliteMap ? '切换标准地图' : '切换卫星地图';
    button.title = label;
    button.setAttribute('aria-label', label);
}

function applyMapLayerMode() {
    updateSatelliteToggleButton();
    if (!map) return;

    if (isSatelliteMap) {
        if (satelliteLayers.length === 0) {
            satelliteLayers = createSatelliteLayers();
        }
        if (satelliteLayers.length === 0) {
            isSatelliteMap = false;
            updateSatelliteToggleButton();
            showToast('当前地图暂不支持卫星图层', 'warning');
            return;
        }
        if (typeof map.add === 'function') {
            map.add(satelliteLayers);
        }
        return;
    }

    if (satelliteLayers.length > 0 && typeof map.remove === 'function') {
        map.remove(satelliteLayers);
    }
    const currentTheme = normalizeTheme(document.documentElement.getAttribute('data-theme'));
    map.setMapStyle(currentTheme === 'light' ? 'normal' : 'amap://styles/dark');
}

function toggleSatelliteMap() {
    isSatelliteMap = !isSatelliteMap;
    applyMapLayerMode();
}

// Initialize theme from localStorage
function initTheme() {
    applyTheme(localStorage.getItem('theme') || 'light');
}

// Toggle theme
function toggleTheme() {
    const currentTheme = document.documentElement.getAttribute('data-theme');
    const newTheme = currentTheme === 'light' ? 'dark' : 'light';
    applyTheme(newTheme, { persist: true });
}

window.addEventListener('storage', (event) => {
    if (event.key === 'theme') {
        initTheme();
    }
});
window.addEventListener('pageshow', initTheme);
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') initTheme();
    else if (document.visibilityState === 'hidden') saveMapCameraForReload();
});

// Load Amap script dynamically using configured API key & security code
async function loadAmapScript() {
    let amapKey = '';
    let securityCode = '';
    try {
        const settings = await api.getPublicSettings();
        amapKey = (settings && settings.amap && settings.amap.key) || '';
        securityCode = (settings && settings.amap && settings.amap.security_code) || '';
        // 顺便保存图标颜色与匹配规则，供 getMarkerAssetForPoint 使用
        publicSettings = settings;
        batches = Array.isArray(settings && settings.batches) ? settings.batches : [];
        batchesLoaded = true;
        // batches 是异步加载的，加载完成后重新渲染批次筛选（否则施工模式初始进入时批次按钮不出现）
        renderBatchFilters();
        // 应用地图显示配置（缩放指示器可见性、标签阈值、视口裁剪阈值、始终显示标签、默认缩放）
        if (settings && settings.map_display) {
            applyMapDisplayConfig(settings.map_display);
        }
    } catch (err) {
        console.warn('Failed to load amap settings from server:', err);
    }

    if (!amapKey) {
        throw new Error('高德地图 API Key 未配置，请联系管理员在控制台「设置」页面配置');
    }

    if (securityCode) {
        window._AMapSecurityConfig = { securityJsCode: securityCode };
    }

    await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(amapKey)}`;
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error('加载高德地图脚本失败，请检查网络或 API Key 配置'));
        document.head.appendChild(script);
    });

    if (typeof AMap === 'undefined') {
        throw new Error('高德地图加载失败');
    }
}

// Initialize Amap
function initMap(camera) {
    const loginCenter = pendingLoginCenter;
    pendingLoginCenter = undefined;
    if (loginCenter) camera = null;
    const currentTheme = document.documentElement.getAttribute('data-theme');
    // Use default style (undefined) for light theme to ensure tiles load
    const mapStyle = currentTheme === 'light' ? undefined : 'amap://styles/dark';

    map = new AMap.Map('mapContainer', {
        zoom: camera?.zoom ?? mapDisplayConfig.default_zoom,
        center: camera ? [camera.lng, camera.lat] : loginCenter || DEFAULT_MAP_CENTER,
        mapStyle: mapStyle,
        viewMode: '2D'
    });
    if (camera?.rotation !== undefined) map.setRotation?.(camera.rotation, true);

    // Click on map to get coordinates
    map.on('click', (e) => {
        if (isAddingPoint) {
            // Map returns GCJ02, convert to WGS84 for storage
            const [lng, lat] = gcj02towgs84(e.lnglat.getLng(), e.lnglat.getLat());
            document.getElementById('pointLng').value = lng.toFixed(6);
            document.getElementById('pointLat').value = lat.toFixed(6);
            resetGcjConversionOption({ disabled: true });
        }
    });

    // 视口裁剪：拖拽/缩放结束后增量更新可见 marker
    map.on('complete', () => {
        refreshVisibleMarkers();
        updateLabelVisibility();
    });
    map.on('resize', scheduleViewportRefresh);
    map.on('moveend', scheduleViewportRefresh);
    map.on('zoomend', () => {
        updateLabelVisibility();
        scheduleViewportRefresh();
    });

    // 若用户在地图初始化前已切换卫星地图，此处补应用；默认保持标准地图
    if (isSatelliteMap) {
        applyMapLayerMode();
    } else {
        updateSatelliteToggleButton();
    }

    // 初始化标签显示状态
    updateLabelVisibility();

    // 预加载点位图标，避免首次创建 marker 时图片加载闪烁
    preloadMarkerAssets();
}

// 预加载 6 个 SVG 图标
const preloadedMarkerImages = new Map();
function preloadMarkerAssets() {
    const allAssets = new Set([
        ...Object.values(MARKER_ASSET_BY_KEY || {}),
        ...Object.values(MARKER_ASSET_BY_URGENCY || {}),
        ...Object.values(MARKER_ASSET_BY_COLOR || {}),
        ...Object.values(ACCEPTANCE_MARKER_ASSET_BY_STATUS || {}),
        MARKER_FALLBACK_ASSET
    ].filter(Boolean));
    allAssets.forEach(src => {
        if (preloadedMarkerImages.has(src)) return;
        const img = new Image();
        img.src = src;
        preloadedMarkerImages.set(src, img);
    });
}

// Coordinate Conversion Algorithms (WGS84 <-> GCJ02)
const x_PI = 3.14159265358979324 * 3000.0 / 180.0;
const PI = 3.1415926535897932384626;
const a = 6378245.0;
const ee = 0.00669342162296594323;

function transformLat(x, y) {
    let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
    ret += (20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0 / 3.0;
    ret += (20.0 * Math.sin(y * PI) + 40.0 * Math.sin(y / 3.0 * PI)) * 2.0 / 3.0;
    ret += (160.0 * Math.sin(y / 12.0 * PI) + 320 * Math.sin(y * PI / 30.0)) * 2.0 / 3.0;
    return ret;
}

function transformLng(x, y) {
    let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
    ret += (20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0 / 3.0;
    ret += (20.0 * Math.sin(x * PI) + 40.0 * Math.sin(x / 3.0 * PI)) * 2.0 / 3.0;
    ret += (150.0 * Math.sin(x / 12.0 * PI) + 300.0 * Math.sin(x / 30.0 * PI)) * 2.0 / 3.0;
    return ret;
}

function outOfChina(lng, lat) {
    return (lng < 72.004 || lng > 137.8347) || ((lat < 0.8293 || lat > 55.8271) || false);
}

function wgs84togcj02(lng, lat) {
    if (outOfChina(lng, lat)) return [lng, lat];
    let dlat = transformLat(lng - 105.0, lat - 35.0);
    let dlng = transformLng(lng - 105.0, lat - 35.0);
    let radlat = lat / 180.0 * PI;
    let magic = Math.sin(radlat);
    magic = 1 - ee * magic * magic;
    let sqrtmagic = Math.sqrt(magic);
    dlat = (dlat * 180.0) / ((a * (1 - ee)) / (magic * sqrtmagic) * PI);
    dlng = (dlng * 180.0) / (a / sqrtmagic * Math.cos(radlat) * PI);
    let mglat = lat + dlat;
    let mglng = lng + dlng;
    return [mglng, mglat];
}

function gcj02towgs84(lng, lat) {
    if (outOfChina(lng, lat)) return [lng, lat];
    let dlat = transformLat(lng - 105.0, lat - 35.0);
    let dlng = transformLng(lng - 105.0, lat - 35.0);
    let radlat = lat / 180.0 * PI;
    let magic = Math.sin(radlat);
    magic = 1 - ee * magic * magic;
    let sqrtmagic = Math.sqrt(magic);
    dlat = (dlat * 180.0) / ((a * (1 - ee)) / (magic * sqrtmagic) * PI);
    dlng = (dlng * 180.0) / (a / sqrtmagic * Math.cos(radlat) * PI);
    let mglat = lat + dlat;
    let mglng = lng + dlng;
    return [lng * 2 - mglng, lat * 2 - mglat];
}

function resetGcjConversionOption({ disabled = false } = {}) {
    const checkbox = document.getElementById('convertGcjToWgs');
    if (!checkbox) return;

    gcjConversionOriginalCoordinates = null;
    checkbox.checked = false;
    checkbox.disabled = !!disabled;
}

function setGcjConversionVisibility(visible) {
    const group = document.getElementById('gcjConversionGroup');
    if (group) {
        group.style.display = visible ? '' : 'none';
    }
    resetGcjConversionOption({ disabled: !visible });
}

function handleGcjToWgsCheckboxChange() {
    const checkbox = document.getElementById('convertGcjToWgs');
    const lngInput = document.getElementById('pointLng');
    const latInput = document.getElementById('pointLat');
    if (!checkbox || !lngInput || !latInput) return;

    if (!checkbox.checked) {
        restoreGcjConversionOriginalCoordinates();
        return;
    }

    const parsedLng = parseFloat(lngInput.value);
    const parsedLat = parseFloat(latInput.value);
    if (!Number.isFinite(parsedLng) || !Number.isFinite(parsedLat)) {
        checkbox.checked = false;
        showToast('请先填写有效经纬度', 'warning');
        return;
    }

    gcjConversionOriginalCoordinates = {
        lng: lngInput.value,
        lat: latInput.value
    };
    const [lng, lat] = gcj02towgs84(parsedLng, parsedLat);
    lngInput.value = lng.toFixed(6);
    latInput.value = lat.toFixed(6);
}

function restoreGcjConversionOriginalCoordinates() {
    if (!gcjConversionOriginalCoordinates) return;

    const lngInput = document.getElementById('pointLng');
    const latInput = document.getElementById('pointLat');
    if (!lngInput || !latInput) return;

    lngInput.value = gcjConversionOriginalCoordinates.lng;
    latInput.value = gcjConversionOriginalCoordinates.lat;
    gcjConversionOriginalCoordinates = null;
}

function resetGcjConversionOnCoordinateEdit() {
    const checkbox = document.getElementById('convertGcjToWgs');
    if (!checkbox || currentPointId) return;
    const group = document.getElementById('gcjConversionGroup');
    if (group && group.style.display === 'none') return;
    gcjConversionOriginalCoordinates = null;
    checkbox.checked = false;
    checkbox.disabled = false;
}

// Initialize event listeners
function initEventListeners() {
    syncUrgencyOptionLabels();
    document.getElementById('adminLink').addEventListener('click', openConsoleFromMap);

    // Login button
    document.getElementById('loginBtn').addEventListener('click', () => {
        showModal('loginModal');
    });

    const userMenuBtn = document.getElementById('userMenuBtn');
    const userMenu = document.getElementById('userMenu');
    if (userMenuBtn && userMenu) {
        userMenuBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            userMenu.style.display = userMenu.style.display === 'flex' ? 'none' : 'flex';
        });
    }
    const logoutMenuBtn = document.getElementById('logoutMenuBtn');
    if (logoutMenuBtn) {
        logoutMenuBtn.addEventListener('click', () => {
            closeUserMenu();
            logout();
        });
    }
    const changePasswordMenuBtn = document.getElementById('changePasswordMenuBtn');
    if (changePasswordMenuBtn) {
        changePasswordMenuBtn.addEventListener('click', () => {
            closeUserMenu();
            openChangePasswordModal(false);
        });
    }

    // Theme toggle button
    document.getElementById('themeToggle').addEventListener('click', toggleTheme);
    const satelliteToggleBtn = document.getElementById('satelliteToggleBtn');
    if (satelliteToggleBtn) {
        satelliteToggleBtn.addEventListener('click', toggleSatelliteMap);
    }
    const modeToggleBtn = document.getElementById('modeToggleBtn');
    if (modeToggleBtn) {
        modeToggleBtn.addEventListener('change', () => {
            handleViewModeToggle(modeToggleBtn.value);
        });
    }

    // Login form
    document.getElementById('loginForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        await handleLogin();
    });

    const changePasswordForm = document.getElementById('changePasswordForm');
    if (changePasswordForm) {
        changePasswordForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            await handleChangePasswordSubmit();
        });
    }

    // Add point button
    document.getElementById('addPointBtn').addEventListener('click', () => {
        openAddPointModal();
    });

    // Watermark photo button
    document.getElementById('addByWatermarkBtn').addEventListener('click', () => {
        const watermarkBtn = document.getElementById('addByWatermarkBtn');
        if (!currentUser || watermarkBtn.disabled) {
            showToast('请先登录后再使用水印照片添加', 'warning');
            showModal('loginModal');
            return;
        }
        if (document.getElementById('pointModal').style.display !== 'none') {
            showToast('请先保存或关闭当前编辑窗口', 'warning');
            bringToFront(document.getElementById('pointModal'));
            return;
        }
        document.getElementById('watermarkImageInput').click();
    });

    // Watermark image input
    document.getElementById('watermarkImageInput').addEventListener('change', async (e) => {
        if (e.target.files.length > 0) {
            await processWatermarkImage(e.target.files[0]);
            e.target.value = ''; // Reset input
        }
    });

    // Point form
    document.getElementById('pointForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        await handlePointSubmit();
    });

    const convertGcjToWgsCheckbox = document.getElementById('convertGcjToWgs');
    if (convertGcjToWgsCheckbox) {
        convertGcjToWgsCheckbox.addEventListener('change', handleGcjToWgsCheckboxChange);
    }

    const coordinateInputs = [
        document.getElementById('pointLng'),
        document.getElementById('pointLat')
    ].filter(Boolean);
    coordinateInputs.forEach(input => {
        input.addEventListener('input', resetGcjConversionOnCoordinateEdit);
    });

    const pointColorSelect = document.getElementById('pointColor');
    if (pointColorSelect) {
        pointColorSelect.addEventListener('change', () => {
            if (!isAcceptanceMode()) {
                updateUrgencyControlForColor(pointColorSelect.value);
            } else {
                updateAcceptanceIssueVisibility(pointColorSelect.value);
            }
        });
    }

    const pointUrgencySelect = document.getElementById('pointUrgency');
    if (pointUrgencySelect) {
        pointUrgencySelect.addEventListener('change', () => {
            const urgencyValue = normalizeUrgencyValue(pointUrgencySelect.value, lastActiveUrgency);
            if (['urgent', 'important', 'minor'].includes(urgencyValue)) {
                lastActiveUrgency = urgencyValue;
            }
        });
    }

    const pointCancelBtn = document.getElementById('pointCancelBtn');
    if (pointCancelBtn) {
        pointCancelBtn.addEventListener('click', () => {
            closeEditWindow();
        });
    }

    const progressFilterButtons = document.getElementById('progressFilterButtons');
    if (progressFilterButtons) {
        progressFilterButtons.addEventListener('click', (event) => {
            const button = event.target.closest('.color-filter');
            if (!button) return;
            const value = String(button.dataset.color || '').trim();
            if (!value) return;
            if (currentColorFilters.has(value)) {
                currentColorFilters.delete(value);
            } else {
                currentColorFilters.add(value);
            }
            saveFilterSetToStorage(getProgressFilterStorageKey(), currentColorFilters);
            renderProgressFilters();
            loadPoints();
        });
    }

    const urgencyFilterButtons = document.getElementById('urgencyFilterButtons');
    if (urgencyFilterButtons) {
        urgencyFilterButtons.addEventListener('click', (event) => {
            const button = event.target.closest('.urgency-filter');
            if (!button) return;
            const value = String(button.dataset.urgency || '').trim();
            if (!value) return;
            if (currentUrgencyFilters.has(value)) {
                currentUrgencyFilters.delete(value);
            } else {
                currentUrgencyFilters.add(value);
            }
            saveFilterSetToStorage(FILTER_STORAGE_KEYS.urgency, currentUrgencyFilters);
            renderUrgencyFilters();
            loadPoints();
        });
    }

    const batchFilterButtons = document.getElementById('batchFilterButtons');
    if (batchFilterButtons) {
        batchFilterButtons.addEventListener('click', (event) => {
            const button = event.target.closest('.batch-filter');
            if (!button) return;
            const value = String(button.dataset.batch || '').trim();
            if (!value) return;
            if (currentBatchFilters.has(value)) {
                currentBatchFilters.delete(value);
            } else {
                currentBatchFilters.add(value);
            }
            saveFilterSetToStorage(FILTER_STORAGE_KEYS.batch, currentBatchFilters);
            renderBatchFilters();
            loadPoints();
        });
    }

    // 点击"批次"下拉面板外部时关闭
    document.addEventListener('click', (event) => {
        if (!event.target.closest('.batch-more-wrapper')) {
            document.querySelectorAll('.batch-overflow-panel.open').forEach(panel => panel.classList.remove('open'));
        }
    });

    // Close modals
    document.querySelectorAll('.close-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const modalId = btn.dataset.modal;
            if (!modalId || (modalId === 'changePasswordModal' && isPasswordChangeRequired)) {
                return;
            }
            hideModal(modalId);
        });
    });

    setupWorkloadDialog();

    // Close modal on overlay click
    document.querySelectorAll('.modal').forEach(modal => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                if (modal.id === 'loginModal' || modal.id === 'changePasswordModal') {
                    return;
                }
                if (modal.id === 'changePasswordModal' && isPasswordChangeRequired) {
                    return;
                }
                hideModal(modal.id);
            }
        });
    });

    document.addEventListener('click', (e) => {
        if (!e.target.closest('.user-info')) {
            closeUserMenu();
        }
        if (!e.target.closest('.window-nav-select')) {
            closeAllNavigationMenus();
        }
    });

    MEDIA_STAGES.forEach(stage => {
        const mediaIds = getFormMediaIds(stage);
        const selectBtn = document.getElementById(mediaIds.selectBtnId);
        const pasteBtn = document.getElementById(mediaIds.pasteBtnId);
        const mediaInput = document.getElementById(mediaIds.inputId);

        if (selectBtn && mediaInput) {
            selectBtn.addEventListener('click', () => {
                mediaInput.click();
            });

            mediaInput.addEventListener('change', (e) => {
                updateSelectedFilesPreview(e.target.files, stage);
            });
        }

        if (pasteBtn) {
            pasteBtn.addEventListener('click', () => handlePendingClipboardImage(stage));
        }
    });

    // Note: editPointBtn, deletePointBtn, uploadImageBtn, imageInput 
    // event listeners are now handled in openDetailWindow() as they are
    // part of the floating window template, not the main DOM.

    window.addEventListener('resize', () => {
        updateAdminLinkPosition();
    });

    initMediaViewerControls();
}

function initMediaViewerControls() {
    const prevBtn = document.getElementById('mediaPrevBtn');
    const nextBtn = document.getElementById('mediaNextBtn');
    const closeBottomBtn = document.getElementById('previewCloseBtn');
    const imageModal = document.getElementById('imageModal');
    const previewContainer = imageModal ? imageModal.querySelector('.image-preview-content') : null;

    if (prevBtn) {
        prevBtn.addEventListener('click', () => {
            if (mediaViewerState.index <= 0) return;
            mediaViewerState.index -= 1;
            renderMediaViewer();
        });
    }

    if (nextBtn) {
        nextBtn.addEventListener('click', () => {
            const lastIndex = mediaViewerState.items.length - 1;
            if (mediaViewerState.index >= lastIndex) return;
            mediaViewerState.index += 1;
            renderMediaViewer();
        });
    }

    if (closeBottomBtn) {
        closeBottomBtn.addEventListener('click', () => {
            hideModal('imageModal');
        });
    }

    if (previewContainer) {
        previewContainer.addEventListener('click', (e) => {
            const isMedia = e.target.closest('#previewImage, #previewVideo');
            const isControl = e.target.closest('.media-nav-btn, .close-btn, .preview-close-bottom');
            if (!isMedia && !isControl) {
                hideModal('imageModal');
            }
        });

        previewContainer.addEventListener('wheel', (e) => {
            if (!imageModal || !imageModal.classList.contains('active')) return;
            if (!e.target.closest('#previewImage, #previewVideo')) return;
            e.preventDefault();
            const zoomStep = e.deltaY < 0 ? 0.2 : -0.2;
            setMediaViewerScale(mediaViewerZoomState.scale + zoomStep);
        }, { passive: false });

        previewContainer.addEventListener('mousedown', (e) => {
            if (!imageModal || !imageModal.classList.contains('active')) return;
            if (e.button !== 0) return;
            if (!e.target.closest('#previewImage, #previewVideo')) return;
            if (mediaViewerZoomState.scale <= 1.001) return;
            e.preventDefault();
            startMediaViewerDrag(e.clientX, e.clientY);
        });

        previewContainer.addEventListener('touchstart', (e) => {
            if (!imageModal || !imageModal.classList.contains('active')) return;
            if (!e.target.closest('#previewImage, #previewVideo')) return;
            if (!e.touches || e.touches.length === 0) return;
            if (e.touches.length === 2) {
                mediaViewerZoomState.pinchStartDistance = getTouchDistance(e.touches);
                mediaViewerZoomState.pinchStartScale = mediaViewerZoomState.scale;
                stopMediaViewerDrag();
                return;
            }
            if (mediaViewerZoomState.scale > 1.001) {
                const touch = e.touches[0];
                startMediaViewerDrag(touch.clientX, touch.clientY);
            }
        }, { passive: true });

        previewContainer.addEventListener('touchmove', (e) => {
            if (!imageModal || !imageModal.classList.contains('active')) return;
            if (!e.target.closest('#previewImage, #previewVideo')) return;
            if (!e.touches || e.touches.length === 0) return;
            if (e.touches.length === 2 && mediaViewerZoomState.pinchStartDistance) {
                e.preventDefault();
                const currentDistance = getTouchDistance(e.touches);
                if (!currentDistance) return;
                const nextScale = mediaViewerZoomState.pinchStartScale * (currentDistance / mediaViewerZoomState.pinchStartDistance);
                setMediaViewerScale(nextScale);
                return;
            }
            if (e.touches.length === 1 && mediaViewerZoomState.isDragging) {
                e.preventDefault();
                const touch = e.touches[0];
                updateMediaViewerDrag(touch.clientX, touch.clientY);
            }
        }, { passive: false });

        previewContainer.addEventListener('touchend', (e) => {
            if (e.touches && e.touches.length >= 2) return;
            mediaViewerZoomState.pinchStartDistance = 0;
            mediaViewerZoomState.pinchStartScale = mediaViewerZoomState.scale;
            if (e.touches && e.touches.length === 1 && mediaViewerZoomState.scale > 1.001) {
                const touch = e.touches[0];
                startMediaViewerDrag(touch.clientX, touch.clientY);
                return;
            }
            stopMediaViewerDrag();
        });
    }

    document.addEventListener('mousemove', (e) => {
        if (!imageModal || !imageModal.classList.contains('active')) return;
        updateMediaViewerDrag(e.clientX, e.clientY);
    });

    document.addEventListener('mouseup', () => {
        stopMediaViewerDrag();
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && imageModal && imageModal.classList.contains('active')) {
            hideModal('imageModal');
        }
    });
}

// Check authentication
async function checkAuth() {
    if (!api.token) {
        updateUIForGuest();
        return;
    }

    try {
        const data = await api.getCurrentUser();
        currentUser = data.user;
        updateUIForUser();
        if (currentUser && currentUser.must_change_password) {
            openChangePasswordModal(true);
        }
    } catch (err) {
        await api.logout();
        updateUIForGuest();
    }
}

function setSearchEnabled(enabled) {
    const searchInput = document.getElementById('searchInput');
    const searchBtn = document.getElementById('searchBtn');
    const searchResults = document.getElementById('searchResults');

    if (!searchInput) return;
    const searchContainer = searchInput.closest('.search-container');

    searchInput.disabled = !enabled;
    if (!enabled) {
        searchInput.value = '';
    }

    if (searchBtn) {
        searchBtn.disabled = !enabled;
    }

    if (searchContainer) {
        searchContainer.classList.toggle('disabled', !enabled);
        if (!enabled) {
            searchContainer.classList.remove('expanded');
        }
    }

    if (!enabled && searchResults) {
        searchResults.style.display = 'none';
        searchResults.innerHTML = '';
    }

    if (!enabled) {
        closeMobileSearch();
    }
}

function closeUserMenu() {
    const userMenu = document.getElementById('userMenu');
    if (userMenu) {
        userMenu.style.display = 'none';
    }
}

function validateNewPassword(password) {
    const text = String(password || '');
    if (text.length < 6 || text.length > 20) {
        return '密码长度需为6到20位';
    }
    if (!/^[\x21-\x7E]+$/.test(text)) {
        return '密码只能包含数字、英文大小写及特殊字符';
    }
    if (/^\d+$/.test(text)) {
        return '密码不能全部是数字';
    }
    return '';
}

const modalHideTimers = {};

function openChangePasswordModal(forced = false) {
    isPasswordChangeRequired = !!forced;
    const modal = document.getElementById('changePasswordModal');
    const title = document.getElementById('changePasswordTitle');
    const form = document.getElementById('changePasswordForm');
    if (title) {
        title.textContent = forced ? '首次登录请修改密码' : '修改密码';
    }
    if (form) {
        form.reset();
    }
    if (modal) {
        modal.dataset.forced = forced ? 'true' : 'false';
    }
    showModal('changePasswordModal');
}

async function handleChangePasswordSubmit() {
    const oldPassword = document.getElementById('oldPasswordInput').value;
    const newPassword = document.getElementById('newPasswordInput').value;
    const confirmPassword = document.getElementById('confirmPasswordInput').value;

    const validationError = validateNewPassword(newPassword);
    if (validationError) {
        showToast(validationError, 'error');
        return;
    }
    if (newPassword !== confirmPassword) {
        showToast('两次输入的新密码不一致', 'error');
        return;
    }
    if (oldPassword === newPassword) {
        showToast('新密码不能与当前密码相同', 'error');
        return;
    }

    try {
        await api.changePassword(oldPassword, newPassword);
        isPasswordChangeRequired = false;
        if (currentUser) {
            currentUser.must_change_password = false;
        }
        hideModal('changePasswordModal');
        showToast('密码已修改', 'success');
        await loadPoints();
        loadSearchData();
    } catch (err) {
        showToast(err.message || '修改密码失败', 'error');
    }
}

// Update UI for guest
function updateUIForGuest() {
    currentUser = null;
    pendingLoginCenter = undefined;
    closeAcceptanceWorkloadModal();
    isPasswordChangeRequired = false;
    mapModeRevision++;
    pointLoadRevision++;
    watermarkMode = false;
    watermarkMap?.leave();
    document.body.classList.remove('watermark-mode');
    clearMarkers();
    allLoadedPoints = [];
    ensureViewModeAllowedForCurrentUser();
    closeUserMenu();
    hideModal('changePasswordModal');
    document.getElementById('loginBtn').style.display = 'flex';
    document.getElementById('userInfo').style.display = 'none';
    document.getElementById('adminLink').style.display = 'none';
    setSearchEnabled(false);
    updateAdminLinkPosition();
    searchPointsData = [];
    resetTagFilters();
    updatePointCreationButtons();
    applyModeToggleVisibility();
}

// Update UI for logged-in user
function updateUIForUser() {
    ensureViewModeAllowedForCurrentUser();
    document.getElementById('loginBtn').style.display = 'none';
    document.getElementById('userInfo').style.display = 'flex';
    const userMenuBtn = document.getElementById('userMenuBtn');
    if (userMenuBtn) {
        userMenuBtn.textContent = currentUser.username;
        userMenuBtn.title = currentUser.username;
    }

    // Operational administrators and advanced roles can open the console.
    document.getElementById('adminLink').style.display =
        ((currentUser.can_manage_operations ?? (currentUser.role === 'admin')) ||
            (currentUser.tier ?? currentUser.role) === 'advanced') ? 'block' : 'none';
    requestAnimationFrame(updateAdminLinkPosition);

    setSearchEnabled(true);
    updatePointCreationButtons();
    applyModeToggleVisibility();
}

// Handle login
async function handleLogin() {
    const username = document.getElementById('loginUsername').value;
    const password = document.getElementById('loginPassword').value;

    try {
        const data = await api.login(username, password);
        currentUser = data.user;
        updateUIForUser();
        // Login uses the legacy user shape; /me includes the current role matrix.
        try { currentUser = (await api.getCurrentUser()).user; } catch (err) { /* keep login session */ }
        updateUIForUser();
        await loadRegionCenters();
        const user = currentUser;
        if (user) {
            const center = getDefaultMapCenterForRegion(user.default_region);
            if (map) map.setCenter(center, true);
            else pendingLoginCenter = center;
        }
        hideModal('loginModal');
        showToast('登录成功', 'success');
        document.getElementById('loginForm').reset();

        if (currentUser && currentUser.must_change_password) {
            clearMarkers();
            openChangePasswordModal(true);
        } else {
            await loadPoints();
            loadSearchData();
        }

        // Start auto-logout timer
        resetAutoLogoutTimer();
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// Logout
async function logout() {
    closeAllDetailWindows();
    const pointModal = document.getElementById('pointModal');
    if (pointModal && pointModal.style.display !== 'none') {
        closeEditWindow();
    }
    watermarkMap?.leave();
    await api.logout();
    updateUIForGuest();
    stopAutoLogoutTimer();
    await loadPoints();
    showToast('已退出登录', 'success');
}

// Load points
async function loadPoints(restoredOwnerId) {
    const revision = ++pointLoadRevision;
    if (!currentUser || !api.token || isPasswordChangeRequired) {
        clearMarkers();
        allLoadedPoints = [];
        return;
    }
    if (watermarkMode) {
        if (canUseWatermarkMode()) return watermarkMap?.load(restoredOwnerId);
        return;
    }
    if (!hasActiveMapFilterSelection()) {
        clearMarkers();
        allLoadedPoints = [];
        return;
    }

    try {
        // 选中"未指定批次"时服务端不支持空值过滤，改由前端统一过滤以保留空批次点位
        const batchQuery = currentBatchFilters.has(UNASSIGNED_BATCH_FILTER)
            ? []
            : Array.from(currentBatchFilters);
        const filters = [
            Array.from(currentColorFilters),
            isAcceptanceMode() ? [] : Array.from(currentUrgencyFilters),
            batchQuery
        ];
        if (currentTagFilters.size) filters.push([...currentTagFilters]);
        const points = await api.getPoints(...filters);
        if (revision !== pointLoadRevision) return;
        clearMarkers();
        allLoadedPoints = filterVisiblePointsByActiveFilters(points);
        if (!map) return;
        // 根据点位数量决定是否启用视口裁剪
        viewportCullingEnabled = allLoadedPoints.length > mapDisplayConfig.viewport_culling_threshold;
        refreshVisibleMarkers();
        updateLabelVisibility();
    } catch (err) {
        if (revision === pointLoadRevision) showToast('加载点位失败: ' + err.message, 'error');
    }
}

function getPointFocusZoom() {
    const maxZoom = map && typeof map.getMaxZoom === 'function' ? map.getMaxZoom() : 18;
    return Math.max(3, maxZoom - 3);
}

function centerMapOnPointPosition(pointId, lng, lat) {
    if (!map) return false;

    let targetPosition = null;
    // 优先用索引 O(1) 查找；视口裁剪下 marker 可能未创建，用 ensureMarkerForPoint 强制创建
    const pid = String(pointId);
    let marker = markersById.get(pid);
    if (!marker) {
        marker = ensureMarkerForPoint(pointId);
    }
    if (marker) {
        targetPosition = marker.getPosition();
    } else if (lng !== '' && lat !== '' && Number.isFinite(Number(lng)) && Number.isFinite(Number(lat))) {
        const lngNumber = Number(lng);
        const latNumber = Number(lat);
        const [gcjLng, gcjLat] = wgs84togcj02(lngNumber, latNumber);
        targetPosition = [gcjLng, gcjLat];
    }

    if (!targetPosition) {
        return false;
    }

    map.setZoom(getPointFocusZoom());
    map.setCenter(targetPosition);
    return true;
}

async function focusPointFromUrl() {
    const urlParams = new URLSearchParams(window.location.search);
    const focusId = urlParams.get('focus');
    if (!focusId) return;

    const lng = urlParams.get('lng') || '';
    const lat = urlParams.get('lat') || '';
    let didFocus = centerMapOnPointPosition(focusId, lng, lat);

    if (!didFocus) {
        try {
            const point = await api.getPoint(focusId);
            didFocus = centerMapOnPointPosition(focusId, point && point.lng, point && point.lat);
        } catch (err) {
            console.warn('Focus point lookup failed:', err);
        }
    }

    if (didFocus) {
        window.history.replaceState(window.history.state, document.title, "/");
    }
}

function getMarkerAssetForUrgency(urgencyValue) {
    return MARKER_ASSET_BY_URGENCY[urgencyValue] || MARKER_FALLBACK_ASSET;
}

function getMarkerAssetForColor(colorValue) {
    return MARKER_ASSET_BY_COLOR[colorValue] || MARKER_FALLBACK_ASSET;
}

function getMarkerOffset(size = MARKER_ICON_SIZE, anchor = MARKER_ANCHOR_RATIO) {
    return {
        x: -Math.round(size.width * anchor.x),
        y: -Math.round(size.height * anchor.y)
    };
}

function getPointCoordinateValue(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

function formatPointCoordinate(value) {
    const number = getPointCoordinateValue(value);
    if (number !== null) {
        return number.toFixed(6);
    }

    const text = String(value ?? '').trim();
    return text || '-';
}

function getPointNavigationOptions(point) {
    const lng = getPointCoordinateValue(point && point.lng);
    const lat = getPointCoordinateValue(point && point.lat);
    if (lng === null || lat === null) {
        return null;
    }

    const [gcjLng, gcjLat] = wgs84togcj02(lng, lat);
    const pointName = String((point && point.name) || '目的地').trim() || '目的地';
    const baiduParams = new URLSearchParams({
        location: `${gcjLat.toFixed(6)},${gcjLng.toFixed(6)}`,
        title: pointName,
        content: pointName,
        output: 'html',
        coord_type: 'gcj02',
        src: 'webapp.gis-app'
    });

    return {
        pointName,
        amap: `https://uri.amap.com/navigation?to=${gcjLng.toFixed(6)},${gcjLat.toFixed(6)}`,
        baidu: `http://api.map.baidu.com/marker?${baiduParams.toString()}`
    };
}

function navigateWithUrl(url) {
    if (!url) return;
    window.location.href = url;
}

async function copyTextToClipboard(value) {
    const text = String(value ?? '');
    if (!text.trim()) {
        throw new Error('无可复制内容');
    }

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function' && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return;
    }

    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'readonly');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();

    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);

    if (!copied) {
        throw new Error('当前浏览器不支持自动复制');
    }
}

function bindDetailCopy(element, value, label, coordinate = true) {
    if (!element) return;

    const text = String(value ?? '');
    if (!text.trim() || (coordinate && text === '-')) {
        element.classList.remove('detail-copyable');
        element.removeAttribute('role');
        element.removeAttribute('tabindex');
        element.removeAttribute('title');
        element.onclick = null;
        element.onkeydown = null;
        return;
    }

    const handleCopy = async () => {
        try {
            await copyTextToClipboard(text);
            showToast(`${label}已复制`, 'success');
        } catch (err) {
            showToast(`${label}复制失败: ${err.message}`, 'error');
        }
    };

    element.classList.add('detail-copyable');
    element.setAttribute('role', 'button');
    element.setAttribute('tabindex', '0');
    element.title = `点击复制${label}`;
    element.onclick = () => {
        handleCopy();
    };
    element.onkeydown = (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') {
            return;
        }
        event.preventDefault();
        handleCopy();
    };
}

// Clear all markers
function clearMarkers() {
    if (map && markers.length > 0) {
        map.remove(markers);
    }
    markers = [];
    markersById = new Map();
    pinnedPointIds = new Set();
}

// 构造与高德地图 Bounds.contains 兼容的坐标对象（JS API 2.0 推荐 AMap.LngLat 实例）
function toMapLngLat(lng, lat) {
    const lngNum = Number(lng);
    const latNum = Number(lat);
    if (!Number.isFinite(lngNum) || !Number.isFinite(latNum)) return null;
    const [displayLng, displayLat] = wgs84togcj02(lngNum, latNum);
    if (typeof AMap !== 'undefined' && typeof AMap.LngLat === 'function') {
        return new AMap.LngLat(displayLng, displayLat);
    }
    return [displayLng, displayLat];
}

// 判断点位是否在当前地图视口内
function isPointInViewport(point, bounds) {
    if (!bounds) return true;
    const target = toMapLngLat(point && point.lng, point && point.lat);
    if (!target) return false;
    return bounds.contains(target);
}

// 视口裁剪：只为视口内（或受保护）的点位创建 marker，移除视口外的
function refreshVisibleMarkers() {
    if (!map) return;

    // 未达到裁剪阈值，确保所有点位都有 marker
    if (!viewportCullingEnabled) {
        const toAdd = [];
        allLoadedPoints.forEach(point => {
            const pid = String(point.id);
            if (!markersById.has(pid)) {
                const marker = createMarker(point);
                if (marker) {
                    markersById.set(pid, marker);
                    markers.push(marker);
                    toAdd.push(marker);
                }
            }
        });
        if (toAdd.length > 0) {
            map.add(toAdd);
        }
        return;
    }

    const bounds = map.getBounds();

    // 1. 移除视口外且未受保护的 marker（直接用 marker 自身坐标判断，无需查 allLoadedPoints）
    if (bounds) {
        const toRemove = [];
        const removedIds = [];
        markersById.forEach((marker, pointId) => {
            if (pinnedPointIds.has(pointId)) return;
            const pos = marker.getPosition();
            if (!pos || !bounds.contains(pos)) {
                toRemove.push(marker);
                removedIds.push(pointId);
            }
        });
        if (toRemove.length > 0) {
            map.remove(toRemove);
            removedIds.forEach(id => markersById.delete(id));
            markers = markers.filter(m => !toRemove.includes(m));
        }
    }

    // 2. 为视口内尚未创建的点位创建 marker（此处的视口判断用点位数据）
    const toAdd = [];
    allLoadedPoints.forEach(point => {
        const pid = String(point.id);
        if (markersById.has(pid)) return;
        if (!isPointInViewport(point, bounds)) return;
        const marker = createMarker(point);
        if (marker) {
            markersById.set(pid, marker);
            markers.push(marker);
            toAdd.push(marker);
        }
    });
    if (toAdd.length > 0) {
        map.add(toAdd);
    }
}

// 防抖版视口刷新（拖拽/缩放时高频触发，防抖避免卡顿）
function scheduleViewportRefresh() {
    if (!map) return;
    if (viewportRefreshTimer) {
        clearTimeout(viewportRefreshTimer);
    }
    viewportRefreshTimer = setTimeout(() => {
        viewportRefreshTimer = null;
        refreshVisibleMarkers();
        updateLabelVisibility();
    }, 180);
}

// 根据缩放级别切换标签显示（施工/验收两种视图模式的规则保持一致）
function updateLabelVisibility() {
    if (!map) return;
    const zoom = map.getZoom();
    // "始终显示标签" 优先级最高；否则缩放低于阈值时隐藏（不再依赖视口裁剪是否启用）
    const shouldHide = !mapDisplayConfig.always_show_labels
        && zoom < mapDisplayConfig.label_hide_zoom_threshold;
    const container = document.getElementById('mapContainer');
    if (container) {
        container.classList.toggle('map-container--labels-hidden', shouldHide);
    }
    updateZoomIndicator(zoom, shouldHide);
}

// 更新缩放级别指示器
function updateZoomIndicator(zoom, labelsHidden) {
    const indicator = document.getElementById('zoomIndicator');
    if (!indicator) return;
    // 根据配置决定是否显示
    indicator.style.display = mapDisplayConfig.zoom_indicator_visible ? '' : 'none';
    if (!mapDisplayConfig.zoom_indicator_visible) return;

    const zoomValue = (typeof zoom === 'number' && Number.isFinite(zoom))
        ? zoom.toFixed(1)
        : '-';
    let modeText;
    if (mapDisplayConfig.always_show_labels) {
        modeText = viewportCullingEnabled ? '标签始终显示' : '全部点位';
    } else if (labelsHidden) {
        modeText = '标签已隐藏';
    } else if (viewportCullingEnabled) {
        modeText = '标签显示中';
    } else {
        modeText = '全部点位';
    }
    indicator.innerHTML = `<span class="zoom-value">缩放 ${zoomValue}</span><span class="zoom-label-mode">${escapeHtml(modeText)}</span>`;
}

// 应用从服务器读取的 map_display 配置
function applyMapDisplayConfig(config) {
    if (!config || typeof config !== 'object') return;
    mapDisplayConfig = {
        zoom_indicator_visible: config.zoom_indicator_visible !== false,
        label_hide_zoom_threshold: Number.isFinite(Number(config.label_hide_zoom_threshold))
            ? Number(config.label_hide_zoom_threshold)
            : DEFAULT_LABEL_HIDE_ZOOM_THRESHOLD,
        viewport_culling_threshold: Number.isFinite(Number(config.viewport_culling_threshold))
            ? Number(config.viewport_culling_threshold)
            : DEFAULT_VIEWPORT_CULLING_THRESHOLD,
        always_show_labels: !!config.always_show_labels,
        default_zoom: Number.isFinite(Number(config.default_zoom))
            ? Number(config.default_zoom)
            : DEFAULT_MAP_ZOOM
    };
    // 立即应用一次：更新指示器可见性、重新判断当前点位的裁剪状态、刷新标签显示
    if (map) {
        if (allLoadedPoints.length > 0) {
            viewportCullingEnabled = allLoadedPoints.length > mapDisplayConfig.viewport_culling_threshold;
            refreshVisibleMarkers();
        }
        updateLabelVisibility();
    }
}

// Add marker to map（保留旧 API 名，内部委托给视口裁剪逻辑）
function addMarker(point) {
    if (!point || !map) return;
    const pid = String(point.id);
    if (markersById.has(pid)) return;
    const marker = createMarker(point);
    if (!marker) return;
    markersById.set(pid, marker);
    markers.push(marker);
    map.add(marker);
}

// 创建 marker 对象（不添加到 map，由调用方批量添加）
function createMarker(point) {
    if (!point || !map) return null;
    if (typeof AMap === 'undefined') return null;

    const [displayLng, displayLat] = wgs84togcj02(point.lng, point.lat);
    const markerAsset = getMarkerAssetForPoint(point);
    const markerOffset = getMarkerOffset();
    const content = `
    <div class="custom-marker" style="--marker-width: ${MARKER_ICON_SIZE.width}px; --marker-height: ${MARKER_ICON_SIZE.height}px;">
      <img class="marker-icon-image" src="${markerAsset}" alt="" aria-hidden="true" draggable="false" onerror="this.onerror=null;this.src='${MARKER_FALLBACK_ASSET}';">
      <div class="marker-label">${escapeHtml(point.name)}</div>
    </div>
  `;

    const marker = new AMap.Marker({
        position: [displayLng, displayLat],
        content: content,
        offset: new AMap.Pixel(markerOffset.x, markerOffset.y),
        extData: { id: point.id }
    });
    marker.on('click', () => {
        if (!currentUser) {
            showToast('请先登录后查看点位详情', 'warning');
            showModal('loginModal');
            return;
        }
        openDetailWindow(point.id);
    });

    return marker;
}

// 确保指定 pointId 的 marker 已创建（用于 focus / 搜索定位 / 编辑拖拽）
function ensureMarkerForPoint(pointId) {
    const pid = String(pointId);
    if (markersById.has(pid)) {
        return markersById.get(pid);
    }
    const point = allLoadedPoints.find(p => String(p.id) === pid);
    if (!point) return null;
    const marker = createMarker(point);
    if (!marker) return null;
    markersById.set(pid, marker);
    markers.push(marker);
    if (map) map.add(marker);
    return marker;
}

// Preview media (image or video)
function previewMedia(src, type) {
    const mediaType = type === 'video' ? 'video' : 'image';
    mediaViewerState = { pointId: null, items: [{ src, type: mediaType }], index: 0 };
    renderMediaViewer();
    showModal('imageModal');
}

// Legacy function for backwards compatibility
function previewImage(src) {
    previewMedia(src, 'image');
}

// Delete image
async function deleteImage(pointId, imageId) {
    if (!confirm('确定要删除这张图片吗？')) return;

    try {
        await api.deleteImage(pointId, imageId);
        showToast('图片已删除', 'success');
        // Refresh detail window
        closeDetailWindow(pointId);
        openDetailWindow(pointId);
    } catch (err) {
        showToast('删除失败: ' + err.message, 'error');
    }
}

// Handle media upload (image or video)
async function handleImageUpload(file, stage = 'before') {
    try {
        // Check file type and size limits
        const isVideo = file.type.startsWith('video/');
        const maxSize = isVideo ? MAX_VIDEO_SIZE_BYTES : MAX_IMAGE_SIZE_BYTES;
        const maxSizeMB = isVideo ? MAX_VIDEO_SIZE_MB : MAX_IMAGE_SIZE_MB;

        if (file.size > maxSize) {
            showToast((isVideo ? '视频' : '图片') + '大小不能超过' + maxSizeMB + 'MB', 'error');
            return;
        }

        await api.uploadImage(currentPointId, file, stage);
        showToast('上传成功', 'success');
        // Refresh detail window
        closeDetailWindow(currentPointId);
        openDetailWindow(currentPointId);
        document.getElementById('imageInput').value = '';
    } catch (err) {
        showToast('上传失败: ' + err.message, 'error');
    }
}

// Store pending media files for upload (before saving point)
let pendingMediaFiles = {
    before: [],
    after: [],
    acceptance: [],
    rectification: []
};

function normalizeUrgencyValue(value, fallback = 'minor') {
    if (!value) return fallback;
    const text = (value || '').toString().trim();
    const lower = text.toLowerCase();
    if (['urgent', 'important', 'minor'].includes(lower)) {
        return lower;
    }
    if (['none', 'deferred', 'temporary'].includes(lower)) return 'minor';
    if (text === '建设派单') return 'urgent';
    if (text === '维护派单') return 'important';
    if (text === '待派单') return 'minor';
    if (text === '紧急') return 'urgent';
    if (text === '重要') return 'important';
    if (text === '次要') return 'minor';
    if (text === '无' || text === '已完成' || text === '已完工') return 'minor';
    if (text === '暂缓') return 'minor';
    if (text === '临时处理') return 'minor';
    return fallback;
}

function isUrgencyEnabledColor(color) {
    return URGENCY_ENABLED_COLORS.has((color || '').toString().toLowerCase());
}

function resolveUrgencyForColor(color, urgency, fallback = 'minor') {
    const normalizedUrgency = normalizeUrgencyValue(urgency, fallback);
    return ['urgent', 'important', 'minor'].includes(normalizedUrgency)
        ? normalizedUrgency
        : fallback;
}

function getUrgencyLabelForPoint(point) {
    const urgencyValue = resolveUrgencyForColor(point.color, point.urgency);
    return urgencyLabels[urgencyValue] || '';
}

function getUrgencyColorVar(urgencyValue) {
    const map = {
        urgent: 'var(--urgency-urgent)',
        important: 'var(--urgency-important)',
        minor: 'var(--urgency-minor)',
        temporary: 'var(--point-blue)',
        none: 'var(--point-green)',
        deferred: 'var(--point-red)'
    };
    return map[urgencyValue] || 'var(--urgency-important)';
}

function normalizePointValues(values) {
    const lngValue = Number(values.lng);
    const latValue = Number(values.lat);
    const progressValue = values.color || '';
    if (isAcceptanceMode()) {
        return {
            name: values.name || '',
            acceptance_status: normalizeAcceptanceStatus(values.acceptance_status || progressValue),
            lng: Number.isFinite(lngValue) ? lngValue.toFixed(6) : '',
            lat: Number.isFinite(latValue) ? latValue.toFixed(6) : '',
            reporter: values.reporter || '',
            remark: values.remark || '',
            batch: String(values.batch || '').trim(),
            acceptance_issue: String(values.acceptance_issue || '').trim(),
            acceptance_workload: JSON.stringify(values.acceptance_workload || {}),
            construction_materials: JSON.stringify(values.construction_materials || {})
        };
    }

    const colorValue = progressValue;
    return {
        name: values.name || '',
        color: colorValue,
        urgency: resolveUrgencyForColor(colorValue, values.urgency),
        lng: Number.isFinite(lngValue) ? lngValue.toFixed(6) : '',
        lat: Number.isFinite(latValue) ? latValue.toFixed(6) : '',
        reporter: values.reporter || '',
        remark: values.remark || '',
        batch: String(values.batch || '').trim()
    };
}

function updateUrgencyControlForColor(color, { preserveCurrent = false } = {}) {
    const urgencyGroup = document.getElementById('pointUrgencyGroup');
    const urgencySelect = document.getElementById('pointUrgency');
    if (!urgencySelect) return;

    if (isAcceptanceMode()) {
        urgencySelect.disabled = true;
        if (urgencyGroup) {
            urgencyGroup.classList.add('urgency-disabled');
            urgencyGroup.style.display = 'none';
        }
        return;
    }

    urgencySelect.disabled = false;
    if (urgencyGroup) urgencyGroup.classList.remove('urgency-disabled');

    const currentUrgency = normalizeUrgencyValue(urgencySelect.value, lastActiveUrgency);
    if (['urgent', 'important', 'minor'].includes(currentUrgency)) {
        lastActiveUrgency = currentUrgency;
    }

    if (!preserveCurrent || !['urgent', 'important', 'minor'].includes(currentUrgency)) {
        urgencySelect.value = lastActiveUrgency;
    }
}

function setPointSubmitState(isSubmitting) {
    const submitBtn = document.getElementById('pointSubmitBtn');
    if (!submitBtn) return;

    if (!submitBtn.dataset.defaultText) {
        submitBtn.dataset.defaultText = submitBtn.textContent.trim() || '保存';
    }

    submitBtn.disabled = isSubmitting;
    submitBtn.textContent = isSubmitting ? '保存中...' : submitBtn.dataset.defaultText;
}

function getEditImages(stage) {
    if (!editState) return [];
    const normalizedStage = normalizeMediaStage(stage);
    if (normalizedStage === 'after') {
        return editState.afterImages || [];
    }
    if (normalizedStage === 'acceptance') {
        return editState.acceptanceImages || [];
    }
    return editState.beforeImages || [];
}

function getExistingMediaCount(stage) {
    if (!editState || editState.pointId !== currentPointId) return 0;
    return getEditImages(stage).filter(img => !editState.pendingDeleteIds.has(img.id)).length;
}

function getPendingMediaCount(stage) {
    return pendingMediaFiles[normalizeMediaStage(stage)].length;
}

function getTotalMediaCount(stage) {
    const normalizedStage = normalizeMediaStage(stage);
    const watermarkCount = normalizedStage === 'before' && pendingWatermarkFile ? 1 : 0;
    return getExistingMediaCount(normalizedStage) + getPendingMediaCount(normalizedStage) + watermarkCount;
}

function getFilteredEditImages(stage) {
    if (!editState) return [];
    return getEditImages(stage).filter(img => !editState.pendingDeleteIds.has(img.id));
}

function renderEditExistingMedia(pointId, stage) {
    const normalizedStage = normalizeMediaStage(stage);
    const mediaIds = getFormMediaIds(normalizedStage);
    const existingMediaDiv = document.getElementById(mediaIds.existingPreviewId);
    if (!existingMediaDiv) return;

    existingMediaDiv.innerHTML = '';
    if (!editState || editState.pointId !== pointId) {
        updateUploadButtonState(normalizedStage, getTotalMediaCount(normalizedStage));
        return;
    }

    const visibleImages = getFilteredEditImages(normalizedStage);
    const mediaItems = buildMediaItems(visibleImages);
    const cacheKey = getMediaCacheKey('edit', pointId, normalizedStage);
    pointMediaCache[cacheKey] = mediaItems;

    visibleImages.forEach((img, index) => {
        const isVideo = /\.(mp4|webm|mov|avi|mkv)$/i.test(img.filename);
        const mediaItem = document.createElement('div');
        const deleteControl = canManageMediaStage(normalizedStage, 'delete_media') === false
            ? '' : `<button type="button" class="delete-media-btn" data-point-id="${pointId}" data-image-id="${img.id}">×</button>`;
        mediaItem.className = 'existing-media-item thumbnail';
        mediaItem.dataset.index = index;
        mediaItem.dataset.pointId = pointId;
        mediaItem.dataset.imageId = img.id;
        mediaItem.dataset.cacheKey = cacheKey;

        if (isVideo) {
            mediaItem.innerHTML = `<video src="${mediaItems[index].src}"></video><div class="video-indicator">视频</div>${deleteControl}`;
        } else {
            mediaItem.innerHTML = `<img src="${mediaItems[index].src}" alt="点位图片">${deleteControl}`;
        }
        existingMediaDiv.appendChild(mediaItem);
    });

    existingMediaDiv.onclick = (e) => {
        const deleteBtn = e.target.closest('.delete-media-btn');
        if (deleteBtn) {
            e.stopPropagation();
            const targetPointId = deleteBtn.dataset.pointId;
            const targetImageId = deleteBtn.dataset.imageId;
            if (!targetPointId || !targetImageId) return;
            deleteMediaFromEdit(targetPointId, targetImageId, normalizedStage);
            return;
        }

        const mediaItem = e.target.closest('.existing-media-item');
        if (!mediaItem) return;
        const targetCacheKey = mediaItem.dataset.cacheKey;
        const targetIndex = Number(mediaItem.dataset.index);
        if (!targetCacheKey || Number.isNaN(targetIndex)) return;
        openMediaViewer(targetCacheKey, targetIndex);
    };

    updateUploadButtonState(normalizedStage, getTotalMediaCount(normalizedStage));
}

function renderAllEditExistingMedia(pointId) {
    MEDIA_STAGES.forEach(stage => renderEditExistingMedia(pointId, stage));
}

const CLIPBOARD_IMAGE_EXTENSIONS = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp'
};

async function readClipboardImageFile() {
    if (!window.isSecureContext) {
        throw new Error('从剪贴板添加图片需要通过 HTTPS 访问');
    }
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
        throw new Error('当前浏览器不支持读取剪贴板图片');
    }

    const clipboardItems = await navigator.clipboard.read();
    let foundUnsupportedImage = false;
    for (const item of clipboardItems) {
        const imageType = item.types.find(type => String(type).toLowerCase().startsWith('image/'));
        if (!imageType) continue;

        const normalizedType = String(imageType).toLowerCase();
        const extension = CLIPBOARD_IMAGE_EXTENSIONS[normalizedType];
        if (!extension) {
            foundUnsupportedImage = true;
            continue;
        }

        const blob = await item.getType(imageType);
        if (blob.size > MAX_IMAGE_SIZE_BYTES) {
            throw new Error(`图片大小不能超过${MAX_IMAGE_SIZE_MB}MB`);
        }
        return new File([blob], `clipboard-${Date.now()}.${extension}`, { type: normalizedType });
    }

    if (foundUnsupportedImage) {
        throw new Error('剪贴板图片格式不受支持，请使用 JPG、PNG、GIF 或 WebP 图片');
    }
    throw new Error('剪贴板中没有可添加的图片');
}

function getClipboardReadErrorMessage(error) {
    if (error && error.name === 'NotAllowedError') {
        return '无法读取剪贴板，请允许浏览器访问剪贴板后重试';
    }
    return (error && error.message) || '读取剪贴板图片失败';
}

async function handlePendingClipboardImage(stage) {
    try {
        const file = await readClipboardImageFile();
        if (updateSelectedFilesPreview([file], stage)) {
            showToast('已从剪贴板添加图片', 'success');
        }
    } catch (error) {
        showToast(getClipboardReadErrorMessage(error), 'error');
    }
}

// Update selected files preview with thumbnails
function updateSelectedFilesPreview(files, stage = 'before') {
    const normalizedStage = normalizeMediaStage(stage);
    const mediaIds = getFormMediaIds(normalizedStage);
    const previewContainer = document.getElementById(mediaIds.selectedPreviewId);
    if (!previewContainer) return;

    const newFiles = Array.from(files);
    const existingCount = getExistingMediaCount(normalizedStage);
    const watermarkCount = normalizedStage === 'before' && pendingWatermarkFile ? 1 : 0;
    const currentPendingCount = getPendingMediaCount(normalizedStage);
    const totalCount = existingCount + currentPendingCount + newFiles.length + watermarkCount;

    const mediaLimit = getMediaLimitForStage(normalizedStage);
    if (totalCount > mediaLimit) {
        showToast(`${MEDIA_STAGE_LABELS[normalizedStage]}最多只能选择${mediaLimit}个文件`, 'warning');
        const allowedCount = mediaLimit - existingCount - currentPendingCount - watermarkCount;
        if (allowedCount <= 0) {
            const mediaInput = document.getElementById(mediaIds.inputId);
            if (mediaInput) {
                mediaInput.value = '';
            }
            return false;
        }
        pendingMediaFiles[normalizedStage].push(...newFiles.slice(0, allowedCount));
    } else {
        pendingMediaFiles[normalizedStage].push(...newFiles);
    }

    renderPendingMediaPreview(normalizedStage);
    const mediaInput = document.getElementById(mediaIds.inputId);
    if (mediaInput) {
        mediaInput.value = '';
    }
    return true;
}

// Render pending media files with thumbnails
function renderPendingMediaPreview(stage = 'before') {
    const normalizedStage = normalizeMediaStage(stage);
    const mediaIds = getFormMediaIds(normalizedStage);
    const previewContainer = document.getElementById(mediaIds.selectedPreviewId);
    if (!previewContainer) return;

    previewContainer.innerHTML = '';

    if (normalizedStage === 'before' && pendingWatermarkFile) {
        addMediaThumbnail(previewContainer, pendingWatermarkFile, -1, normalizedStage, true);
    }

    pendingMediaFiles[normalizedStage].forEach((file, index) => {
        addMediaThumbnail(previewContainer, file, index, normalizedStage, false);
    });

    updateUploadButtonState(normalizedStage, getTotalMediaCount(normalizedStage));
}

// Add a thumbnail for a media file
function addMediaThumbnail(container, file, index, stage, isWatermark) {
    const normalizedStage = normalizeMediaStage(stage);
    const item = document.createElement('div');
    item.className = 'selected-file-item';
    item.style.cssText = 'display: inline-block; position: relative; margin: 4px;';

    const isVideo = file.type.startsWith('video/');

    if (isVideo) {
        const video = document.createElement('video');
        video.style.cssText = 'width: 80px; height: 80px; object-fit: cover; border-radius: 4px;';
        video.src = URL.createObjectURL(file);
        video.muted = true;
        video.onloadeddata = () => video.currentTime = 0.5;
        item.appendChild(video);
    } else {
        const img = document.createElement('img');
        img.style.cssText = 'width: 80px; height: 80px; object-fit: cover; border-radius: 4px;';
        const reader = new FileReader();
        reader.onload = (e) => { img.src = e.target.result; };
        reader.readAsDataURL(file);
        item.appendChild(img);
    }

    if (!isWatermark) {
        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.innerHTML = '×';
        removeBtn.style.cssText = 'position: absolute; top: -5px; right: -5px; width: 20px; height: 20px; border-radius: 50%; background: var(--danger); color: white; border: none; cursor: pointer; font-size: 14px; line-height: 1;';
        removeBtn.onclick = () => {
            pendingMediaFiles[normalizedStage].splice(index, 1);
            renderPendingMediaPreview(normalizedStage);
        };
        item.appendChild(removeBtn);
    } else {
        const badge = document.createElement('span');
        badge.textContent = '水印';
        badge.style.cssText = 'position: absolute; bottom: 2px; left: 2px; background: rgba(0,0,0,0.7); color: white; font-size: 10px; padding: 1px 4px; border-radius: 2px;';
        item.appendChild(badge);
    }

    container.appendChild(item);
}

// Clear all pending media files
function clearPendingMediaFiles() {
    pendingMediaFiles = {
        before: [],
        after: [],
        acceptance: [],
        rectification: []
    };
    pendingWatermarkFile = null;

    MEDIA_STAGES.forEach(stage => {
        const mediaIds = getFormMediaIds(stage);
        const previewContainer = document.getElementById(mediaIds.selectedPreviewId);
        if (previewContainer) {
            previewContainer.innerHTML = '';
        }
        const mediaInput = document.getElementById(mediaIds.inputId);
        if (mediaInput) {
            mediaInput.value = '';
        }
        updateUploadButtonState(stage, getTotalMediaCount(stage));
    });
}

// Store watermark image file for later upload
let pendingWatermarkFile = null;

let watermarkOcrPending = false;

function applyWatermarkParseResult(result, file, { attach = true } = {}) {
    if (!openAddPointModal({ useMapCenter: false })) return;
    if (attach) pendingWatermarkFile = file;
    const hasCoordinates = Number.isFinite(result.lng) && Number.isFinite(result.lat) &&
        Math.abs(result.lng) <= 180 && Math.abs(result.lat) <= 90;
    if (hasCoordinates) {
        document.getElementById('pointLng').value = result.lng.toFixed(6);
        document.getElementById('pointLat').value = result.lat.toFixed(6);
        resetGcjConversionOption();
    }
    const name = typeof result.name === 'string' ? result.name.trim() : '';
    if (name) document.getElementById('pointName').value = name;
    renderPendingMediaPreview('before');
    return { hasCoordinates, hasName: !!name };
}

async function processWatermarkImage(file) {
    const editor = document.getElementById('pointModal');
    if (!currentUser || watermarkOcrPending) return;
    const revision = mapModeRevision;
    const owner = currentUser.id;
    const canApply = () => !watermarkMode && revision === mapModeRevision && editor.style.display === 'none' &&
        currentUser?.id === owner && canCreatePointInCurrentMode() && canUploadMediaStage('before');
    if (!canApply()) return;
    watermarkOcrPending = true;
    showToast('正在识别照片中的水印文字…', 'info');
    try {
        const result = await api.parseWatermarkImage(file);
        if (!canApply()) return;
        if (!result?.success) {
            showToast(result?.error || '未能识别水印文字，请手动填写', 'warning');
            return;
        }
        const filled = applyWatermarkParseResult(result, file);
        if (filled?.hasCoordinates && filled?.hasName) {
            showToast('已填入识别结果，请核对坐标和名称后保存', 'success');
        } else {
            showToast('已填入可识别内容，其余请手动填写并核对后保存', 'warning');
        }
    } catch (err) {
        if (!canApply()) return;
        if (err.code === 'WATERMARK_OCR_UNCLEAR') {
            applyWatermarkParseResult({}, file);
            showToast('未能识别清晰的水印文字，请手动填写', 'warning');
        } else {
            showToast(err.message || '图片识别失败，请重试或手动填写', 'error');
        }
    } finally {
        watermarkOcrPending = false;
    }
}

// Open add point modal (Floating)
let tagEditorRevision = 0;
let readClassificationChanges = null;

function canWritePointTags(isEdit) {
    const mode = currentUser?.permissions?.[getCurrentViewMode()];
    const operation = isEdit ? mode?.update : mode?.create;
    return operation?.enabled === true && operation.fields.includes('batch');
}

async function preparePointTags(point) {
    const revision = ++tagEditorRevision;
    readClassificationChanges = null;
    const host = document.getElementById('pointTagPicker');
    const label = document.getElementById('pointTagLabel');
    const group = document.getElementById('pointRegionGroup');
    const select = document.getElementById('pointRegion');
    const writable = canWritePointTags(!!point);
    const movable = !!point && canEditPointField('region');
    group.hidden = select.disabled = true;
    select.onchange = null;
    select.replaceChildren();
    label.textContent = point?.region ? `标签（${point.region}）` : '标签';
    const current = document.createElement('div');
    current.className = 'point-tags';
    window.PointTags.render(current, point?.tags, point?.region);
    host.replaceChildren(current);
    if (!writable && !movable) {
        if (!current.children.length) host.textContent = '无标签（只读）';
        return;
    }
    const status = document.createElement('span');
    status.textContent = '正在获取标签…';
    host.append(status);
    try {
        const config = await api.getPointTagConfig();
        if (revision !== tagEditorRevision) return;
        const { tags, regions, defaultRegion } = window.PointTags.directory(config);
        const limit = config.max_per_point;
        // A new point never sends a region: use the same default as the server.
        let region = point ? point.region : defaultRegion || currentUser.default_region;
        if (regions && !regions.includes(region)) {
            status.textContent = '当前地域不可用，请重新打开点位。';
            return;
        }
        let readSelection;
        function renderRegion() {
            readSelection = null;
            label.textContent = region ? `标签（${region}）` : '标签';
            const moved = point && point.region !== region;
            const selected = moved ? [] : point?.tag_ids || [];
            const available = window.PointTags.inRegion(tags, region);
            host.replaceChildren();
            if (!writable) {
                if (!moved && current.children.length) host.append(current);
                else host.textContent = '无标签（只读）';
            } else if (!Number.isInteger(limit) || limit < 1 || limit > 24 ||
                selected.some(id => !available.some(tag => tag.id === id))) {
                host.textContent = '标签目录已变化，请重新打开点位后修改标签。';
            } else if (!available.length) {
                host.textContent = '暂无可选标签';
            } else {
                readSelection = window.PointTags.picker(host, available, { selected, limit, region });
            }
        }
        if (movable && regions?.length > 1) {
            window.PointTags.regionOptions(select, regions, region);
            group.hidden = select.disabled = false;
            select.onchange = () => {
                if (!regions.includes(select.value)) {
                    select.value = region;
                    return;
                }
                region = select.value;
                renderRegion();
            };
        }
        renderRegion();
        readClassificationChanges = () => {
            const changes = {};
            if (point && region !== point.region) {
                if (!canEditPointField('region')) throw new Error('当前角色无法修改点位地域');
                changes.region = region;
            }
            const ids = canWritePointTags(!!point) ? readSelection?.() : undefined;
            if (ids !== undefined) changes.tag_ids = ids;
            return changes;
        };
    } catch {
        status.textContent = '标签加载失败，保存时将保留原值。请重新打开表单重试。';
    }
}

function openAddPointModal({ useMapCenter = true } = {}) {
    if (document.getElementById('pointModal').style.display !== 'none') {
        showToast('请先保存或关闭当前编辑窗口', 'warning');
        bringToFront(document.getElementById('pointModal'));
        return false;
    }

    editState = null;
    isAddingPoint = true;
    currentPointId = null;
    document.getElementById('pointModalTitle').textContent = '添加点位';
    document.getElementById('pointId').value = '';
    document.getElementById('pointForm').reset();
    renderPointQuantitySections();
    const urgencySelect = document.getElementById('pointUrgency');
    if (urgencySelect) {
        lastActiveUrgency = 'minor';
        urgencySelect.value = lastActiveUrgency;
    }
    const submitBtn = document.getElementById('pointSubmitBtn');
    if (submitBtn) {
        submitBtn.textContent = '保存';
        submitBtn.dataset.defaultText = submitBtn.textContent;
    }
    isPointSubmitting = false;
    setPointSubmitState(false);

    renderProgressSelect(isAcceptanceMode() ? 'pending_acceptance' : 'blue');
    applyPointFormMode(isAcceptanceMode() ? 'pending_acceptance' : 'blue');

    MEDIA_STAGES.forEach(stage => {
        const mediaIds = getFormMediaIds(stage);
        const selectedPreview = document.getElementById(mediaIds.selectedPreviewId);
        const existingPreview = document.getElementById(mediaIds.existingPreviewId);
        if (selectedPreview) selectedPreview.innerHTML = '';
        if (existingPreview) existingPreview.innerHTML = '';
    });
    clearPendingMediaFiles();

    MEDIA_STAGES.forEach(stage => {
        updateUploadButtonState(stage, getTotalMediaCount(stage));
    });

    // Set default coordinates to map center (convert GCJ02 -> WGS84)
    if (useMapCenter) {
        const center = map.getCenter();
        const centerLng = typeof center.getLng === 'function' ? center.getLng() : center.lng;
        const centerLat = typeof center.getLat === 'function' ? center.getLat() : center.lat;
        const [storeLng, storeLat] = gcj02towgs84(centerLng, centerLat);
        document.getElementById('pointLng').value = storeLng.toFixed(6);
        document.getElementById('pointLat').value = storeLat.toFixed(6);
    }
    setGcjConversionVisibility(true);
    resetGcjConversionOption({ disabled: true });

    setupEditWindow();
    applyPointFieldPermissions(true);
    preparePointTags();
    return true;
}

// Open edit point modal (Floating)
async function openEditPointModal(pointId) {
    if (document.getElementById('pointModal').style.display !== 'none' && currentPointId !== pointId) {
        showToast('请先保存或关闭当前编辑窗口', 'warning');
        bringToFront(document.getElementById('pointModal'));
        return;
    }

    try {
        // If editing from detail window, we might want to close that specific detail window or keep it open?
        // Let's keep it open but maybe focus edit window.
        // Or close it to avoid confusion? Requirement didn't specify. Keeping it open is fine.

        const revision = mapModeRevision;
        const point = await api.getPoint(pointId);
        if (revision !== mapModeRevision) return;
        isAddingPoint = false;
        currentPointId = pointId;
        editState = {
            pointId,
            original: normalizePointValues(point),
            beforeImages: getPointMediaByStage(point, 'before').slice(),
            afterImages: getPointMediaByStage(point, 'after').slice(),
            acceptanceImages: getPointMediaByStage(point, 'acceptance').slice(),
            pendingDeleteIds: new Set()
        };
        renderPointQuantitySections(point);

        document.getElementById('pointModalTitle').textContent = '编辑点位';
        document.getElementById('pointId').value = pointId;
        document.getElementById('pointName').value = point.name;
        renderProgressSelect(isAcceptanceMode() ? point.acceptance_status : point.color);
        const resolvedUrgency = resolveUrgencyForColor(point.color, point.urgency);
        const urgencySelect = document.getElementById('pointUrgency');
        if (urgencySelect) {
            urgencySelect.value = resolvedUrgency;
            if (isUrgencyEnabledColor(point.color)) {
                lastActiveUrgency = resolvedUrgency;
            }
        }

        // Set coordinates
        document.getElementById('pointLng').value = point.lng;
        document.getElementById('pointLat').value = point.lat;
        setGcjConversionVisibility(false);

        document.getElementById('pointReporter').value = point.reporter || '';
        document.getElementById('pointRemark').value = point.remark || '';
        const submitBtn = document.getElementById('pointSubmitBtn');
        if (submitBtn) {
            submitBtn.textContent = '保存';
            submitBtn.dataset.defaultText = submitBtn.textContent;
        }
        isPointSubmitting = false;
        setPointSubmitState(false);
        applyPointFormMode(isAcceptanceMode() ? point.acceptance_status : point.color);
        updateUrgencyControlForColor(point.color, { preserveCurrent: true });

        // 设置批次与验收问题（仅验收模式）
        renderBatchOptions(point.batch || '');
        const acceptanceIssueInput = document.getElementById('pointAcceptanceIssue');
        if (acceptanceIssueInput) {
            acceptanceIssueInput.value = point.acceptance_issue || '';
        }

        clearPendingMediaFiles();

        renderAllEditExistingMedia(pointId);

        setupEditWindow();
        applyPointFieldPermissions(false);
        preparePointTags(point);

        // Setup existing marker for dragging
        enableMarkerDragging(pointId);

    } catch (err) {
        showToast('获取点位信息失败: ' + err.message, 'error');
    }
}

function setupEditWindow() {
    const windowEl = document.getElementById('pointModal');
    windowEl.style.display = 'flex';
    windowEl.style.top = '100px';
    windowEl.style.transform = 'none';
    const modalWidth = windowEl.offsetWidth || 360;
    const centeredLeft = Math.max(16, Math.round((window.innerWidth - modalWidth) / 2));
    windowEl.style.left = centeredLeft + 'px';

    makeDraggable(windowEl, document.getElementById('pointWindowHeader'));
    bringToFront(windowEl);

    // Setup close handler
    const closeBtn = windowEl.querySelector('.window-close-btn');
    closeBtn.onclick = closeEditWindow;
}

function closeEditWindow() {
    tagEditorRevision++;
    readClassificationChanges = null;
    const windowEl = document.getElementById('pointModal');
    windowEl.style.display = 'none';
    setGcjConversionVisibility(true);
    disableMarkerDragging();
    isAddingPoint = false;
    editState = null;
    renderPointQuantitySections();
    clearPendingMediaFiles();
}

// Marker Dragging Logic
let dragMarker = null;

function enableMarkerDragging(pointId) {
    if (!canEditPointField('lng') || !canEditPointField('lat')) return;
    // 用索引 O(1) 查找；视口裁剪下 marker 可能未创建，强制创建并加入受保护集合
    const pid = String(pointId);
    let marker = markersById.get(pid);
    if (!marker) {
        marker = ensureMarkerForPoint(pointId);
    }
    if (!marker) return;

    // 标记为受保护，避免拖拽过程中被视口裁剪移除
    pinnedPointIds.add(pid);

    dragMarker = marker;
    dragMarker.setDraggable(true);
    dragMarker.setCursor('move');

    dragMarker.on('dragging', onMarkerDrag);
    dragMarker.on('dragend', onMarkerDrag);
}

function disableMarkerDragging() {
    if (dragMarker) {
        const pid = String(dragMarker.getExtData().id);
        dragMarker.setDraggable(false);
        dragMarker.setCursor('pointer');
        dragMarker.off('dragging', onMarkerDrag);
        dragMarker.off('dragend', onMarkerDrag);
        dragMarker = null;
        // 拖拽结束，解除受保护标记，恢复视口裁剪正常工作
        pinnedPointIds.delete(pid);
    }
}

function onMarkerDrag(e) {
    // Convert GCJ02 to WGS84 for input
    const [lng, lat] = gcj02towgs84(e.lnglat.getLng(), e.lnglat.getLat());
    document.getElementById('pointLng').value = lng.toFixed(6);
    document.getElementById('pointLat').value = lat.toFixed(6);
    resetGcjConversionOption({ disabled: true });
}

// Update upload button state based on media count
function updateUploadButtonState(stage, currentCount) {
    const mediaIds = getFormMediaIds(stage);
    const selectBtn = document.getElementById(mediaIds.selectBtnId);
    const pasteBtn = document.getElementById(mediaIds.pasteBtnId);
    const mediaInput = document.getElementById(mediaIds.inputId);
    if (!selectBtn || !mediaInput) return;

    const mediaLimit = getMediaLimitForStage(stage);
    const denied = canManageMediaStage(stage, 'upload_media') === false;
    if (currentCount >= mediaLimit || denied) {
        selectBtn.textContent = denied ? '当前角色无上传权限' : `已达上传上限 (${mediaLimit}个)`;
        selectBtn.disabled = true;
        if (pasteBtn) pasteBtn.disabled = true;
        mediaInput.disabled = true;
    } else {
        selectBtn.textContent = '选择文件（图片≤20MB，视频≤50MB）';
        selectBtn.disabled = false;
        if (pasteBtn) pasteBtn.disabled = false;
        mediaInput.disabled = false;
    }
}

// Delete media from edit modal
async function deleteMediaFromEdit(pointId, imageId, stage) {
    if (!confirm('确定要删除这个文件吗？')) return;

    editState.pendingDeleteIds.add(imageId);
    renderEditExistingMedia(pointId, stage);
}

function normalizeUploadFailureReason(reason) {
    const text = String(reason || '').trim();
    return text || '未知原因';
}

function buildUploadFailureMessage(totalCount, failures) {
    const failCount = Array.isArray(failures) ? failures.length : 0;
    const successCount = Math.max(0, Number(totalCount || 0) - failCount);
    let message = `媒体上传完成。\n\n成功：${successCount} 个\n失败：${failCount} 个`;

    if (failCount === 0) {
        return message;
    }

    message += '\n\n失败详情：\n';
    failures.forEach((failure, index) => {
        const fileName = failure && failure.fileName ? failure.fileName : '未命名文件';
        const stage = failure && failure.stage ? failure.stage : 'before';
        const reason = normalizeUploadFailureReason(failure && failure.reason);
        const stageLabel = MEDIA_STAGE_SHORT_LABELS[stage] || MEDIA_STAGE_LABELS[stage] || stage;
        message += `\n${index + 1}. ${fileName}（${stageLabel}）\n原因：${reason}\n`;
    });

    return message.trim();
}

function showUploadFailureModal(message) {
    const detailsEl = document.getElementById('uploadFailureDetails');
    if (!detailsEl) {
        alert(message);
        return;
    }

    detailsEl.textContent = String(message || '').trim();
    showModal('uploadFailureModal');
}

function buildQuantityRows(fields, values = {}, readonly = false) {
    return fields.map(field => `
        <label class="acceptance-workload-row">
            <span class="acceptance-workload-label">${escapeHtml(field.label)}</span>
            <input
                class="acceptance-workload-input"
                ${window.QuantityInput.attributes(field, values?.[field.key])}
                data-key="${field.key}"
                value="${escapeHtml(String(values?.[field.key] ?? ''))}"
                ${readonly ? 'disabled' : ''}
            >
        </label>
    `).join('');
}

function renderPointQuantitySections(point) {
    const sections = document.getElementById('pointQuantitySections');
    if (!sections) return;
    const visible = Boolean(point && isAcceptanceMode());
    const readonly = !canEditPointField('acceptance_workload');
    sections.hidden = !visible;
    document.getElementById('pointWorkloadFields').innerHTML = visible
        ? buildQuantityRows(window.AcceptanceWorkloadConfig?.fields || [], point.acceptance_workload, readonly) : '';
    document.getElementById('pointMaterialFields').innerHTML = visible
        ? buildQuantityRows(window.ConstructionMaterialConfig?.fields || [], point.construction_materials, readonly) : '';
}

function canWriteConstructionWorkload() {
    return !watermarkMode && getCurrentViewMode() === 'construction'
        && Array.isArray(currentUser?.permissions?.construction?.update?.fields)
        && canEditPointField('acceptance_workload');
}

function maybeOpenConstructionWorkload(previousColor, savedPoint, revision) {
    if (revision === mapModeRevision && previousColor && previousColor !== savedPoint?.color
        && ['green', 'yellow'].includes(savedPoint?.color) && canWriteConstructionWorkload()) {
        openAcceptanceWorkloadModal(savedPoint, { construction: true });
    }
}

function setupWorkloadDialog() {
    const dialog = document.getElementById('acceptanceWorkloadModal');
    if (!dialog) return;
    const dismissAcceptance = () => {
        if (workloadModalSession && !workloadModalSession.construction && !workloadModalSession.saving) {
            closeAcceptanceWorkloadModal();
        }
    };
    ['acceptanceWorkloadCloseBtn', 'acceptanceWorkloadCancelBtn'].forEach(id => {
        document.getElementById(id).addEventListener('click', dismissAcceptance);
    });
    document.getElementById('acceptanceWorkloadSkipBtn').addEventListener('click', () => {
        if (workloadModalSession?.construction && !workloadModalSession.saving) closeAcceptanceWorkloadModal();
    });
    dialog.addEventListener('cancel', event => {
        event.preventDefault();
        dismissAcceptance();
    });
    dialog.addEventListener('click', event => {
        if (event.target === dialog) dismissAcceptance();
    });
    for (const container of [dialog, document.getElementById('pointQuantitySections')]) {
        container.addEventListener('input', event => {
            if (!event.target.matches('input[data-key]')) return;
            window.QuantityInput.check(event.target);
            if (container === dialog) updateWorkloadSaveAvailability();
        });
    }
    dialog.addEventListener('submit', event => {
        event.preventDefault();
        saveAcceptanceWorkload();
    });
}

function closeAcceptanceWorkloadModal() {
    workloadModalSession = null;
    const dialog = document.getElementById('acceptanceWorkloadModal');
    if (dialog?.open) dialog.close();
}

function setWorkloadDialogStatus(message) {
    const status = document.getElementById('acceptanceWorkloadStatus');
    status.textContent = message;
    status.hidden = !message;
}

function dialogMaterialsChanged(session) {
    const inputs = document.getElementById('constructionMaterialDialogForm').querySelectorAll('input[data-key]');
    return [...inputs].some(input => {
        const before = session.initialMaterials[input.dataset.key];
        const value = input.value.trim();
        if (before == null || before === '') return value !== '';
        return value === '' || Number(value) !== Number(before);
    });
}

function updateWorkloadSaveAvailability() {
    const session = workloadModalSession;
    const save = document.getElementById('acceptanceWorkloadSaveBtn');
    if (!session || !save) return;
    const inputs = document.getElementById('acceptanceWorkloadForm').querySelectorAll('input[data-key]');
    const materialInputs = session.construction
        ? document.getElementById('constructionMaterialDialogForm').querySelectorAll('input[data-key]') : [];
    const hasEntry = [...inputs, ...materialInputs].some(input => input.value.trim() !== '');
    save.disabled = session.saving || save.hidden || (!hasEntry &&
        (session.construction || (session.quickFill && !dialogMaterialsChanged(session))));
}

function openAcceptanceWorkloadModal(point, { construction = false, quickFill = false } = {}) {
    const dialog = document.getElementById('acceptanceWorkloadModal');
    const form = document.getElementById('acceptanceWorkloadForm');
    if (!dialog || !form || !window.AcceptanceWorkloadConfig) {
        showToast('工作量配置加载失败', 'error');
        return;
    }
    if (!point?.id || dialog.open) return;

    if (quickFill && (!canQuickFillWorkload() || hasAcceptanceWorkload(point))) return;
    const readonly = !quickFill && !canEditPointField('acceptance_workload');
    const materialSection = document.getElementById('constructionMaterialDialog');
    const materialForm = document.getElementById('constructionMaterialDialogForm');
    if (!materialSection || !materialForm || !window.ConstructionMaterialConfig) {
        showToast('施工材料配置加载失败', 'error');
        return;
    }
    workloadModalSession = { pointId: point.id, mode: getCurrentViewMode(), construction, quickFill, saving: false,
        hadWorkload: hasAcceptanceWorkload(point), initialMaterials: point.construction_materials || {} };
    form.innerHTML = buildQuantityRows(window.AcceptanceWorkloadConfig.fields, point.acceptance_workload, readonly);
    materialSection.hidden = false;
    materialForm.innerHTML = buildQuantityRows(window.ConstructionMaterialConfig.fields, point.construction_materials, readonly);
    const title = document.getElementById('acceptanceWorkloadTitle');
    title.textContent = construction ? '施工工作量与施工消耗材料填写'
        : quickFill ? '补填验收工作量和施工材料' : '验收工作量填写';
    document.getElementById('acceptanceWorkloadCloseBtn').hidden = construction;
    const cancelBtn = document.getElementById('acceptanceWorkloadCancelBtn');
    cancelBtn.hidden = construction;
    cancelBtn.textContent = readonly ? '关闭' : '取消';
    const skipBtn = document.getElementById('acceptanceWorkloadSkipBtn');
    skipBtn.hidden = !construction;
    skipBtn.disabled = false;
    const saveBtn = document.getElementById('acceptanceWorkloadSaveBtn');
    saveBtn.hidden = readonly;
    updateWorkloadSaveAvailability();
    setWorkloadDialogStatus('');
    dialog.showModal();
    if (construction) title.focus({ preventScroll: true });
    form.parentElement.scrollTop = 0;
}

function collectQuantityForm(formId) {
    const form = document.getElementById(formId);
    if (!form) return {};
    const payload = {};
    form.querySelectorAll('input[data-key]').forEach(input => {
        const rawValue = String(input.value || '').trim();
        if (!window.QuantityInput.check(input)) {
            input.reportValidity();
            throw new Error(input.validationMessage);
        }
        if (rawValue !== '') {
            payload[input.dataset.key] = Number(rawValue);
        }
    });

    return payload;
}

function collectAcceptanceWorkloadForm(formId = 'acceptanceWorkloadForm') {
    return collectQuantityForm(formId);
}

function collectConstructionMaterialForm(formId) {
    return collectQuantityForm(formId);
}

async function saveAcceptanceWorkload() {
    const session = workloadModalSession;
    if (!session || session.saving || session.mode !== getCurrentViewMode() || watermarkMode) return;
    if (session.quickFill ? !canQuickFillWorkload() : !canEditPointField('acceptance_workload')) return;
    const saveBtn = document.getElementById('acceptanceWorkloadSaveBtn');
    const skipBtn = document.getElementById('acceptanceWorkloadSkipBtn');
    try {
        const workload = collectAcceptanceWorkloadForm();
        const materials = collectConstructionMaterialForm('constructionMaterialDialogForm');
        const hasWorkload = Object.keys(workload).length > 0;
        const hasMaterials = Object.keys(materials).length > 0;
        if (session.construction && !hasWorkload && !hasMaterials) return;
        const payload = {};
        if (!session.construction || hasWorkload || session.hadWorkload) payload.acceptance_workload = workload;
        const sendMaterials = session.construction
            ? hasMaterials || Object.keys(session.initialMaterials).length > 0
            : dialogMaterialsChanged(session);
        if (session.quickFill && !hasWorkload && !sendMaterials) return;
        if (sendMaterials) payload.construction_materials = materials;
        session.saving = saveBtn.disabled = skipBtn.disabled = true;
        setWorkloadDialogStatus(sendMaterials ? '正在保存工作量和施工材料…' : '正在保存工作量…');
        if (session.quickFill) await api.quickFillAcceptanceWorkload(session.pointId, payload);
        else await api.updatePoint(session.pointId, payload);
        if (workloadModalSession !== session) return;
        closeAcceptanceWorkloadModal();
        showToast(session.construction ? '施工填报已保存' : session.quickFill ? '验收补填已保存' : '工作量已保存', 'success');
        if (activeDetailWindows.some(w => w.id === session.pointId)) {
            closeDetailWindow(session.pointId);
            openDetailWindow(session.pointId);
        }
    } catch (err) {
        if (workloadModalSession === session) setWorkloadDialogStatus(err.message || '工作量保存失败');
    } finally {
        if (workloadModalSession === session) {
            session.saving = skipBtn.disabled = false;
            updateWorkloadSaveAvailability();
        }
    }
}

// Handle point submission
function isCoordinateWithinAllowedRange(value) {
    if (String(value).trim() === '') return false;
    const parsedValue = Number(value);
    return Number.isFinite(parsedValue) && parsedValue >= -180 && parsedValue <= 180;
}

function markRequirementErrorHandled(error) {
    if (error && typeof error === 'object') {
        try {
            error.requirementsHandled = true;
        } catch (err) {
            // 某些宿主错误对象不可扩展；仍以返回值/提示控制，不影响主流程。
        }
    }
    return error;
}

function isRequirementErrorHandled(error) {
    return !!(error && error.requirementsHandled === true);
}

async function requestPointWriteWithRequirementOverride(requestFn, options = {}) {
    try {
        return await requestFn(false);
    } catch (error) {
        if (!PointRequirements.isUnmet(error)) {
            throw error;
        }

        const hasPendingFiles = options.hasPendingFiles === true;
        if (!PointRequirements.canOverride(error)) {
            const hint = hasPendingFiles ? '' : '；请先上传对应阶段的图片/视频或补填验收工作量后重试';
            showToast(PointRequirements.formatError(error) + hint, 'error');
            throw markRequirementErrorHandled(error);
        }

        const approved = typeof window !== 'undefined' && typeof window.confirm === 'function'
            ? window.confirm(options.confirmMessage || PointRequirements.buildConfirmMessage(error))
            : false;
        if (!approved) {
            showToast(options.cancelledMessage || '已取消保存，已选择的文件仍保留', 'info');
            throw markRequirementErrorHandled(error);
        }

        try {
            return await requestFn(true);
        } catch (retryError) {
            if (PointRequirements.isUnmet(retryError) && !PointRequirements.canOverride(retryError)) {
                showToast(PointRequirements.formatError(retryError), 'error');
            } else {
                showToast('强制保存失败: ' + (retryError && retryError.message ? retryError.message : '请求失败'), 'error');
            }
            throw markRequirementErrorHandled(retryError);
        }
    }
}

function recordUploadedEditMedia(pointId, stage, uploaded) {
    if (!editState || editState.pointId !== pointId || !uploaded || !uploaded.id) return;
    const keyMap = { before: 'beforeImages', after: 'afterImages', acceptance: 'acceptanceImages' };
    const key = keyMap[stage];
    if (!key || !Array.isArray(editState[key])) return;
    editState[key].push({
        id: uploaded.id,
        filename: uploaded.filename,
        stage: uploaded.stage || stage
    });
    renderEditExistingMedia(pointId, stage);
}

async function uploadPendingMediaEntries(entries, targetPointId) {
    const uploadFailures = [];
    if (!Array.isArray(entries) || entries.length === 0) return uploadFailures;

    showToast('正在上传 ' + entries.length + ' 个文件...', 'info');
    const uploadedByStage = new Map();

    for (const mediaEntry of entries) {
        const file = mediaEntry.file;
        try {
            const isVideo = file.type.startsWith('video/');
            const maxSize = isVideo ? MAX_VIDEO_SIZE_BYTES : MAX_IMAGE_SIZE_BYTES;
            const maxSizeMB = isVideo ? MAX_VIDEO_SIZE_MB : MAX_IMAGE_SIZE_MB;

            if (file.size > maxSize) {
                uploadFailures.push({
                    fileName: file.name,
                    stage: mediaEntry.stage,
                    reason: (isVideo ? '视频' : '图片') + '大小不能超过' + maxSizeMB + 'MB'
                });
                continue;
            }
            const uploaded = await api.uploadImage(targetPointId, file, mediaEntry.stage);
            if (!uploadedByStage.has(mediaEntry.stage)) {
                uploadedByStage.set(mediaEntry.stage, []);
            }
            uploadedByStage.get(mediaEntry.stage).push(mediaEntry);
            recordUploadedEditMedia(targetPointId, mediaEntry.stage, uploaded);
        } catch (err) {
            console.error('Upload failed:', err);
            uploadFailures.push({
                fileName: file.name,
                stage: mediaEntry.stage,
                reason: normalizeUploadFailureReason(err && err.message)
            });
        }
    }

    // 上传成功后立即从待上传队列移除，避免 PUT 失败重试时重复上传。
    uploadedByStage.forEach((uploadedEntries, stage) => {
        uploadedEntries.forEach(entry => {
            if (entry.isWatermark) {
                if (pendingWatermarkFile === entry.file) pendingWatermarkFile = null;
                return;
            }
            const list = pendingMediaFiles[stage];
            if (!list) return;
            const index = list.indexOf(entry.file);
            if (index !== -1) list.splice(index, 1);
        });
        renderPendingMediaPreview(stage);
    });

    if (uploadFailures.length > 0) {
        const successCount = entries.length - uploadFailures.length;
        showToast(
            successCount > 0
                ? `${successCount} 个文件上传成功，${uploadFailures.length} 个失败`
                : `${uploadFailures.length} 个文件上传失败`,
            'warning'
        );
    } else {
        showToast('媒体文件上传成功', 'success');
    }

    return uploadFailures;
}

async function handlePointSubmit() {
    if (isPointSubmitting) {
        showToast('正在保存，请勿重复点击', 'warning');
        return;
    }

    const name = document.getElementById('pointName').value;
    const progressValue = document.getElementById('pointColor').value;
    const urgency = document.getElementById('pointUrgency').value;
    const lng = document.getElementById('pointLng').value;
    const lat = document.getElementById('pointLat').value;
    const reporter = document.getElementById('pointReporter').value;
    const remark = document.getElementById('pointRemark').value;
    const batchSelect = document.getElementById('pointBatch');
    const batch = batchSelect ? batchSelect.value : '';
    const acceptanceIssueInput = document.getElementById('pointAcceptanceIssue');
    const acceptanceIssue = acceptanceIssueInput ? acceptanceIssueInput.value : '';

    if (!isCoordinateWithinAllowedRange(lng) || !isCoordinateWithinAllowedRange(lat)) {
        showToast('经纬度只允许录入 -180 到 180 之间的值', 'error');
        const invalidInput = !isCoordinateWithinAllowedRange(lng)
            ? document.getElementById('pointLng')
            : document.getElementById('pointLat');
        if (invalidInput) invalidInput.focus();
        return;
    }

    const parsedLng = Number(lng);
    const parsedLat = Number(lat);
    const color = isAcceptanceMode() ? 'blue' : progressValue;
    const acceptanceStatus = isAcceptanceMode() ? normalizeAcceptanceStatus(progressValue) : 'pending_acceptance';
    const resolvedUrgency = resolveUrgencyForColor(color, urgency);
    if (!isAcceptanceMode() && isUrgencyEnabledColor(color)) {
        lastActiveUrgency = resolvedUrgency;
    }

    const quantities = {};
    if (isAcceptanceMode() && currentPointId && canEditPointField('acceptance_workload')) {
        try {
            if (window.AcceptanceWorkloadConfig) quantities.acceptance_workload = collectAcceptanceWorkloadForm('pointWorkloadFields');
            if (window.ConstructionMaterialConfig) quantities.construction_materials = collectConstructionMaterialForm('pointMaterialFields');
        } catch (err) {
            showToast(err.message, 'error');
            return;
        }
    }
    const normalizedForm = normalizePointValues({
        name,
        color: progressValue,
        acceptance_status: acceptanceStatus,
        urgency: resolvedUrgency,
        lng: parsedLng,
        lat: parsedLat,
        reporter,
        remark,
        batch,
        acceptance_issue: acceptanceIssue,
        ...quantities
    });

    const pointData = isAcceptanceMode()
        ? {
            name,
            acceptance_status: acceptanceStatus,
            batch,
            acceptance_issue: acceptanceStatus === 'rectification_required' ? acceptanceIssue : '',
            lng: normalizedForm.lng,
            lat: normalizedForm.lat,
            reporter,
            remark
        }
        : {
            name,
            color,
            urgency: resolvedUrgency,
            batch,
            lng: normalizedForm.lng,
            lat: normalizedForm.lat,
            reporter,
            remark
        };

    // Combine all pending files (watermark + manually selected)
    const allPendingFiles = [];
    if (pendingWatermarkFile) {
        allPendingFiles.push({ file: pendingWatermarkFile, stage: 'before', isWatermark: true });
    }
    MEDIA_STAGES.forEach(stage => {
        pendingMediaFiles[stage].forEach(file => {
            allPendingFiles.push({ file, stage });
        });
    });

    const pendingDeleteIds = editState && editState.pointId === currentPointId
        ? Array.from(editState.pendingDeleteIds)
        : [];

    const isEdit = !!currentPointId;
    const roleMode = currentUser && currentUser.permissions && currentUser.permissions[getCurrentViewMode()];
    if (roleMode) {
        const operation = isEdit ? roleMode.update : roleMode.create;
        if (!operation || operation.enabled !== true) {
            showToast('当前角色没有该模式下的点位写入权限', 'error');
            return;
        }
        const writable = new Set(operation.fields || []);
        Object.keys(pointData).forEach(field => {
            if (!writable.has(field)) delete pointData[field];
        });
    }
    for (const [key, values] of Object.entries(quantities)) {
        if (normalizedForm[key] !== editState?.original?.[key]) pointData[key] = values;
    }
    if (readClassificationChanges) {
        try {
            Object.assign(pointData, readClassificationChanges());
        } catch (err) {
            showToast(err.message, 'error');
            return;
        }
    }
    let fieldsChanged = pointData.tag_ids !== undefined || pointData.region !== undefined;
    if (isEdit) {
        const original = editState ? editState.original : null;
        if (!original) {
            fieldsChanged = true;
        } else {
            fieldsChanged = fieldsChanged || Object.keys(pointData).some(key => original[key] !== normalizedForm[key]);
        }

        const hasChanges = fieldsChanged || pendingDeleteIds.length > 0 || allPendingFiles.length > 0;
        if (!hasChanges) {
            showToast('没有信息被修改', 'info');
            closeEditWindow();
            return;
        }
    }

    const revision = mapModeRevision;
    const previousColor = editState?.original?.color;
    isPointSubmitting = true;
    setPointSubmitState(true);

    try {
        let targetPointId;
        let completedPoint;
        let uploadFailureMessage = '';

        if (isEdit) {
            targetPointId = currentPointId;

            // 先上传本次待保存媒体，再发 PUT：服务端在修改状态时按已存在的阶段媒体校验。
            // 绝不能先 PUT 再上传，否则缺项校验会把本次新增媒体误判为不存在。
            if (allPendingFiles.length > 0) {
                const editUploadFailures = await uploadPendingMediaEntries(allPendingFiles, targetPointId);
                if (editUploadFailures.length > 0) {
                    uploadFailureMessage = buildUploadFailureMessage(allPendingFiles.length, editUploadFailures);
                }
            }

            if (fieldsChanged) {
                if (pendingDeleteIds.length) pointData.pending_media_delete_ids = pendingDeleteIds;
                const saved = await requestPointWriteWithRequirementOverride(
                    forceRequirements => api.updatePoint(currentPointId, pointData, { forceRequirements }),
                    {
                        hasPendingFiles: allPendingFiles.length > 0,
                        cancelledMessage: '已取消保存，已上传的文件和表单内容仍保留'
                    }
                );
                if (!isAcceptanceMode()) completedPoint = saved;
            }
            showToast('点位更新成功', 'success');
        } else {
            // 创建时整改前媒体与点位在同一次 POST 中保存；其余阶段在创建成功后上传。
            const beforeMediaFiles = allPendingFiles.filter(entry => entry.stage === 'before').map(entry => entry.file);
            if (beforeMediaFiles.length && !canUploadMediaStage('before')) {
                showToast('当前模式无整改前附件上传权限，请移除附件后重试', 'error');
                return;
            }
            const result = await requestPointWriteWithRequirementOverride(
                forceRequirements => api.createPoint(pointData, {
                    beforeMedia: beforeMediaFiles,
                    forceRequirements
                }),
                {
                    hasPendingFiles: beforeMediaFiles.length > 0,
                    cancelledMessage: '已取消创建，已选择的文件仍保留'
                }
            );
            targetPointId = result.id;
            showToast('点位创建成功', 'success');

            // 整改前媒体已随创建请求落库，后续不得重复上传。
            pendingMediaFiles.before = [];
            if (pendingWatermarkFile && beforeMediaFiles.includes(pendingWatermarkFile)) {
                pendingWatermarkFile = null;
            }
            const remainingPendingEntries = allPendingFiles.filter(entry => entry.stage !== 'before');
            if (remainingPendingEntries.length > 0) {
                const createUploadFailures = await uploadPendingMediaEntries(remainingPendingEntries, targetPointId);
                if (createUploadFailures.length > 0) {
                    uploadFailureMessage = buildUploadFailureMessage(remainingPendingEntries.length, createUploadFailures);
                }
            }
        }

        if (pendingDeleteIds.length > 0) {
            let deleteFailCount = 0;
            for (const imageId of pendingDeleteIds) {
                try {
                    await api.deleteImage(targetPointId, imageId);
                } catch (err) {
                    deleteFailCount++;
                }
            }
            if (deleteFailCount > 0) {
                showToast(deleteFailCount + ' 个文件删除失败', 'warning');
            }
        }

        if (isEdit) {
            const detailIdx = activeDetailWindows.findIndex(w => w.id === targetPointId);
            if (detailIdx !== -1) {
                closeDetailWindow(targetPointId);
                openDetailWindow(targetPointId);
            }
        }

        closeEditWindow();
        document.getElementById('pointForm').reset();
        clearPendingMediaFiles();
        await loadPoints();
        window.reloadSearchData?.();
        if (uploadFailureMessage) {
            showUploadFailureModal(uploadFailureMessage);
        }
        maybeOpenConstructionWorkload(previousColor, completedPoint, revision);
    } catch (err) {
        if (!isRequirementErrorHandled(err)) {
            showToast(err.message || '保存失败', 'error');
        }
    } finally {
        isPointSubmitting = false;
        setPointSubmitState(false);
    }
}

// Handle delete point
async function handleDeletePoint(pointId) {
    if (!confirm('确定要删除这个点位吗？相关的图片也会被删除吗？')) return;

    try {
        await api.deletePoint(pointId);
        showToast('点位已删除', 'success');

        closeDetailWindow(pointId);

        // If edit window for this point is open, close it too
        if (currentPointId === pointId) {
            closeEditWindow();
        }

        await loadPoints();
        window.reloadSearchData?.();
    } catch (err) {
        showToast('删除失败: ' + err.message, 'error');
    }
}

function closeDetailWindow(pointId) {
    const index = activeDetailWindows.findIndex(w => w.id === pointId);
    if (index !== -1) {
        const windowEl = activeDetailWindows[index].element;
        windowEl.remove();
        activeDetailWindows.splice(index, 1);
    }
}

// Handle image upload from Detail Window
async function handleDetailImageUpload(e, pointId, stage) {
    const files = Array.from((e.target && e.target.files) || []);
    if (files.length === 0) return;

    try {
        await uploadDetailMediaFiles(files, pointId, stage);
    } finally {
        e.target.value = '';
    }
}

async function handleDetailClipboardImage(pointId, stage) {
    try {
        const file = await readClipboardImageFile();
        await uploadDetailMediaFiles([file], pointId, stage);
    } catch (error) {
        showToast(getClipboardReadErrorMessage(error), 'error');
    }
}

async function uploadDetailMediaFiles(files, pointId, stage) {
    if (!Array.isArray(files) || files.length === 0) return;

    const normalizedStage = normalizeMediaStage(stage);
    const cacheKey = getMediaCacheKey('detail', pointId, normalizedStage);
    let currentCount = (pointMediaCache[cacheKey] || []).length;
    const mediaLimit = getMediaLimitForStage(normalizedStage);
    let successCount = 0;
    const uploadFailures = [];

    showToast('正在上传 ' + files.length + ' 个文件...', 'info');

    for (const file of files) {
        try {
            if (currentCount >= mediaLimit) {
                uploadFailures.push({
                    fileName: file.name,
                    stage: normalizedStage,
                    reason: `${MEDIA_STAGE_LABELS[normalizedStage]}最多只能上传${mediaLimit}个文件`
                });
                continue;
            }

            const isVideo = file.type.startsWith('video/');
            const maxSize = isVideo ? MAX_VIDEO_SIZE_BYTES : MAX_IMAGE_SIZE_BYTES;
            const maxSizeMB = isVideo ? MAX_VIDEO_SIZE_MB : MAX_IMAGE_SIZE_MB;

            if (file.size > maxSize) {
                uploadFailures.push({
                    fileName: file.name,
                    stage: normalizedStage,
                    reason: (isVideo ? '视频' : '图片') + '大小不能超过' + maxSizeMB + 'MB'
                });
                continue;
            }

            await api.uploadImage(pointId, file, normalizedStage);
            currentCount += 1;
            successCount += 1;
        } catch (err) {
            uploadFailures.push({
                fileName: file.name,
                stage: normalizedStage,
                reason: normalizeUploadFailureReason(err && err.message)
            });
        }
    }

    if (successCount > 0) {
        closeDetailWindow(pointId);
        openDetailWindow(pointId);
    }

    if (uploadFailures.length > 0) {
        showToast(
            successCount > 0
                ? `${successCount} 个文件上传成功，${uploadFailures.length} 个失败`
                : `${uploadFailures.length} 个文件上传失败`,
            'warning'
        );
        showUploadFailureModal(buildUploadFailureMessage(files.length, uploadFailures));
    } else {
        showToast(successCount > 1 ? `成功上传 ${successCount} 个文件` : '上传成功', 'success');
    }
}

// Modal helpers for basic modals (Login, Image Preview)
function showModal(id) {
    const el = document.getElementById(id);
    if (el) {
        if (modalHideTimers[id]) {
            clearTimeout(modalHideTimers[id]);
            modalHideTimers[id] = null;
        }
        el.style.display = 'flex';
        el.classList.add('active');
        requestAnimationFrame(() => {
            el.style.opacity = '1';
        });
    }
}

function hideModal(id) {
    const el = document.getElementById(id);
    if (el) {
        if (modalHideTimers[id]) {
            clearTimeout(modalHideTimers[id]);
        }
        el.style.opacity = '0';
        modalHideTimers[id] = setTimeout(() => {
            el.style.display = 'none';
            el.classList.remove('active');
            modalHideTimers[id] = null;
            if (id === 'pointModal') {
                isAddingPoint = false;
            }
            if (id === 'imageModal') {
                resetMediaViewer();
            }
        }, 300);
    }
}


// Toast notification
function showToast(message, type = 'info') {
    const container = document.getElementById('toast');
    if (!container) return;

    container.className = 'toast-container';
    const toast = document.createElement('div');
    toast.className = 'toast-message show ' + type;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => {
            toast.remove();
        }, 300);
    }, 3000);
}

// Auto Logout -------------------------
let autoLogoutTimer;
const AUTO_LOGOUT_DELAY = 15 * 60 * 1000; // 15 minutes

function resetAutoLogoutTimer() {
    clearTimeout(autoLogoutTimer);
    // Only set timer if user is logged in (token exists)
    if (localStorage.getItem('token')) {
        autoLogoutTimer = setTimeout(() => {
            if (localStorage.getItem('token')) {
                logout();
                showToast('长时间未操作，自动退出登录', 'info');
            }
        }, AUTO_LOGOUT_DELAY);
    }
}

function stopAutoLogoutTimer() {
    clearTimeout(autoLogoutTimer);
    autoLogoutTimer = null;
}

function initAutoLogout() {
    let lastReset = 0;
    const throttleDelay = 2000; // Check/reset at most every 2 seconds

    const resetActivity = () => {
        const now = Date.now();
        if (now - lastReset > throttleDelay) {
            if (localStorage.getItem('token')) {
                resetAutoLogoutTimer();
            }
            lastReset = now;
        }
    };

    ['mousemove', 'keydown', 'click', 'touchstart', 'scroll'].forEach(event => {
        document.addEventListener(event, resetActivity);
    });

    // Initial check
    resetAutoLogoutTimer();
}

// Initialize things
initAutoLogout();
initSearch(); // Start search functionality

// ==========================================
// Search Functionality (Added by DevOps Agent)
// ==========================================
function isMobileViewport() {
    return window.matchMedia && window.matchMedia('(max-width: 768px)').matches;
}

function openMobileSearch() {
    document.body.classList.add('mobile-search-open');
}

function closeMobileSearch() {
    document.body.classList.remove('mobile-search-open');
}

function updateAdminLinkPosition() {
    const adminLink = document.getElementById('adminLink');
    const userInfo = document.getElementById('userInfo');

    if (!adminLink || !userInfo) return;

    if (adminLink.style.display === 'none' || userInfo.style.display === 'none') {
        adminLink.style.left = '';
        adminLink.style.right = '';
        adminLink.style.top = '';
        adminLink.style.height = '';
        adminLink.style.width = '';
        adminLink.style.lineHeight = '';
        return;
    }

    const rect = userInfo.getBoundingClientRect();
    const gap = 8;
    const availableWidth = window.innerWidth - rect.right - gap * 2;
    const targetWidth = Math.max(78, Math.min(Math.round(rect.width), availableWidth));
    adminLink.style.width = targetWidth + 'px';
    adminLink.style.height = Math.round(rect.height) + 'px';
    adminLink.style.lineHeight = Math.round(rect.height) + 'px';
    const maxLeft = window.innerWidth - targetWidth - gap;
    const left = Math.min(rect.right + gap, maxLeft);

    adminLink.style.left = Math.max(gap, left) + 'px';
    adminLink.style.top = rect.top + 'px';
    adminLink.style.right = 'auto';
}

function resetTagFilters() {
    currentTagFilters.clear();
    const host = document.getElementById('tagFilterButtons');
    if (host) {
        host.hidden = true;
        host.replaceChildren();
    }
}

async function loadSearchData() {
    if (watermarkMode) return;
    const revision = mapModeRevision;
    const request = ++searchLoadRevision;
    const isCurrent = () => revision === mapModeRevision && request === searchLoadRevision;
    console.log('[Search] Loading points data...');
    try {
        // Expose
        window.reloadSearchData = loadSearchData;

        const token = localStorage.getItem('token');
        if (!token) {
            console.warn('[Search] No token found. Login required.');
            searchPointsData = [];
            return;
        }

        // Fetch all points for local search (fast filtering)
        const response = await api.getPoints('', '');
        if (!isCurrent()) return;
        searchPointsData = Array.isArray(response) ? response : (response.points || []);
        console.log(`[Search] Loaded ${searchPointsData.length} points.`);
    } catch (e) {
        if (!isCurrent()) return;
        searchPointsData = [];
        console.error('Failed to load search data', e);
    }
    const host = document.getElementById('tagFilterButtons');
    if (host) {
        await window.PointTags.populateFilter(host, searchPointsData, [...currentTagFilters], ids => {
            currentTagFilters = new Set(ids);
            loadPoints();
        }, isCurrent);
    }
}

function initSearch() {
    console.log('[Search] Initializing UI...');

    const searchInput = document.getElementById('searchInput');
    const searchResults = document.getElementById('searchResults');
    const searchBtn = document.getElementById('searchBtn');

    if (!searchInput || !searchResults) return;
    const searchContainer = searchInput.closest('.search-container');

    setSearchEnabled(!!api.token);

    if (searchBtn) {
        searchBtn.addEventListener('click', (e) => {
            if (searchInput.disabled) return;

            if (!isMobileViewport()) {
                searchInput.focus();
                return;
            }

            e.preventDefault();

            if (!document.body.classList.contains('mobile-search-open')) {
                openMobileSearch();
                requestAnimationFrame(() => searchInput.focus());
                return;
            }

            if (!searchInput.value.trim()) {
                closeMobileSearch();
                searchResults.style.display = 'none';
                if (searchContainer) searchContainer.classList.remove('expanded');
            } else {
                searchInput.focus();
            }
        });
    }

    // Real-time search - also add expanded class when typing
    searchInput.addEventListener('input', (e) => {
        const value = e.target.value.trim();
        handleSearch(value);
        // Expand when there's content
        if (value && searchContainer) {
            searchContainer.classList.add('expanded');
        }
    });

    // Focus handler (show results if value exists)
    searchInput.addEventListener('focus', (e) => {
        if (e.target.value.trim()) {
            searchResults.style.display = 'block';
            if (searchContainer) searchContainer.classList.add('expanded');
        }
    });

    searchResults.addEventListener('click', (e) => {
        const item = e.target.closest('.search-result-item');
        if (!item || !item.dataset.id) return;
        flyToPoint(item.dataset.id, item.dataset.lng, item.dataset.lat);
    });

    // Close on click outside search-section ONLY
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.control-main .search-section')) {
            searchResults.style.display = 'none';
            // Only collapse when clicking truly outside
            if (searchContainer) searchContainer.classList.remove('expanded');
            if (isMobileViewport() && !searchInput.value.trim()) {
                closeMobileSearch();
            }
        }
    });

    if (window.matchMedia) {
        const mediaQuery = window.matchMedia('(max-width: 768px)');
        const handleMediaChange = (event) => {
            if (!event.matches) {
                closeMobileSearch();
            }
        };
        if (mediaQuery.addEventListener) {
            mediaQuery.addEventListener('change', handleMediaChange);
        } else if (mediaQuery.addListener) {
            mediaQuery.addListener(handleMediaChange);
        }
    }
}

function handleSearch(query) {
    const resultsContainer = document.getElementById('searchResults');
    const searchInput = document.getElementById('searchInput');

    if (searchInput && searchInput.disabled) {
        resultsContainer.style.display = 'none';
        return;
    }

    if (!query) {
        resultsContainer.style.display = 'none';
        return;
    }

    const lowerQuery = query.toLowerCase();

    // Filter points
    const results = searchPointsData.filter(p => {
        const status = isAcceptanceMode()
            ? (searchAcceptanceLabels[normalizeAcceptanceStatus(p.acceptance_status)] || '未知')
            : (searchColorLabels[p.color] || '未知');
        const urgency = isAcceptanceMode() ? '' : getUrgencyLabelForPoint(p);
        const name = p.name || '';
        const reporter = p.reporter || '';
        const remark = p.remark || '';

        return name.toLowerCase().includes(lowerQuery) ||
            (p.tags?.length && window.PointTags.inRegion(p.tags, p.region).some(tag => tag.name.toLowerCase().includes(lowerQuery))) ||
            reporter.toLowerCase().includes(lowerQuery) ||
            remark.toLowerCase().includes(lowerQuery) ||
            status.includes(lowerQuery) ||
            urgency.includes(lowerQuery);
    });

    // Render results
    if (results.length === 0) {
        resultsContainer.innerHTML = '<div class="search-result-item" style="cursor: default; color: var(--text-secondary); text-align: center; padding: 15px;">未找到匹配的点位</div>';
    } else {
        resultsContainer.innerHTML = results.slice(0, 10).map(p => { // Limit to 10 results
            const status = isAcceptanceMode()
                ? (searchAcceptanceLabels[normalizeAcceptanceStatus(p.acceptance_status)] || '待验收')
                : (searchColorLabels[p.color] || '未知');
            const urgencyValue = resolveUrgencyForColor(p.color, p.urgency);
            const urgencyText = urgencyLabels[urgencyValue] || '待派单';
            const urgencyColorVar = getUrgencyColorVar(urgencyValue);
            const colorVar = isAcceptanceMode()
                ? getAcceptanceStatusColorVar(p.acceptance_status)
                : `var(--point-${p.color || 'blue'})`;
            const safeId = escapeHtml(String(p.id));
            const lngValue = Number.isFinite(Number(p.lng)) ? Number(p.lng) : '';
            const latValue = Number.isFinite(Number(p.lat)) ? Number(p.lat) : '';

            return `
                <div class="search-result-item" data-id="${safeId}" data-lng="${lngValue}" data-lat="${latValue}">
                    <div class="result-header">
                        <span class="result-name">${escapeHtml(p.name)}</span>
                        <span class="result-status" style="color: ${colorVar}; border: 1px solid ${colorVar};">${status}</span>
                    </div>
                    <div class="point-tags"></div>
                    ${isAcceptanceMode() ? '' : `
                    <div class="result-meta">
                        <span class="result-urgency" style="--urgency-color: ${urgencyColorVar};">${escapeHtml(urgencyText)}</span>
                    </div>`}
                </div>
            `;
        }).join('');
        resultsContainer.querySelectorAll('.point-tags').forEach((node, i) => {
            window.PointTags.render(node, results[i].tags, results[i].region);
        });
    }

    resultsContainer.style.display = 'block';
}
function flyToPoint(id, lng, lat) {
    // 1. Close search UI
    document.getElementById('searchResults').style.display = 'none';
    if (isMobileViewport()) {
        closeMobileSearch();
    }

    centerMapOnPointPosition(id, lng, lat);
}

function escapeHtml(text) {
    if (!text) return '';
    return text.toString()
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}
