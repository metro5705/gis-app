// Admin Console - Main Script
let currentUser = null;
let selectedPointIds = new Set();
let selectedRecycleBinIds = new Set();
let consoleRegions = [];
const consoleLoadVersion = { points: 0, logs: 0, recycleBin: 0, users: 0 };
let pendingExportScope = 'all';
let adminBatches = [];
let embeddedViewMode = null;
const DASHBOARD_UNSPECIFIED_BATCH = '__unspecified__';
// 看板下钻弹窗当前上下文（用于交叉统计卡片点击后过滤明细）
let currentDashboardDetail = null;

// Role labels
const roleLabels = {
    normal: '普通用户',
    advanced: '高级用户',
    manager: '管理员',
    admin: '超级管理员'
};

// Log type labels
const logTypeLabels = {
    login: '用户登录',
    logout: '用户登出',
    point_create: '创建点位',
    point_update: '更新点位',
    point_delete: '删除点位',
    point_batch_import: '批量导入',
    point_batch_delete: '批量删除',
    point_batch_status_update: '批量修改',
    media_upload: '上传媒体',
    media_delete: '删除媒体',
    user_create: '创建用户',
    user_update: '更新用户',
    user_delete: '删除用户',
    settings_update: '系统设置'
};

// Progress/Status labels (was color)
const colorLabels = {
    green: '已完工',
    yellow: '待割接',
    blue: '待施工',
    temporary: '临时处理',
    red: '无法完工'
};
const urgencyLabels = {
    urgent: '建设派单',
    important: '维护派单',
    minor: '待派单',
    none: '待派单',
    deferred: '待派单',
    temporary: '待派单'
};
const acceptanceStatusOrder = Array.isArray(window.PointViewMode && window.PointViewMode.ACCEPTANCE_STATUS_ORDER)
    ? window.PointViewMode.ACCEPTANCE_STATUS_ORDER.slice()
    : ['pending_acceptance', 'rectification_required', 'accepted'];
const acceptanceStatusLabels = {
    pending_acceptance: '待验收',
    rectification_required: '验收需整改',
    accepted: '验收通过',
    ...(window.PointViewMode && window.PointViewMode.ACCEPTANCE_STATUS_LABELS
        ? window.PointViewMode.ACCEPTANCE_STATUS_LABELS
        : {})
};
const ACCEPTANCE_STATUS_LABEL_TO_VALUE = Object.entries(acceptanceStatusLabels).reduce((acc, [key, label]) => {
    acc[label] = key;
    return acc;
}, {});
const CONSTRUCTION_PROGRESS_FILTER_OPTIONS = [
    { value: '', label: '全部' },
    { value: 'green', label: '已完工' },
    { value: 'yellow', label: '待割接' },
    { value: 'blue', label: '待施工' },
    { value: 'temporary', label: '临时处理' },
    { value: 'red', label: '无法完工' }
];
const ACCEPTANCE_PROGRESS_FILTER_OPTIONS = [
    { value: '', label: '全部' },
    { value: 'pending_acceptance', label: '待验收' },
    { value: 'rectification_required', label: '验收需整改' },
    { value: 'accepted', label: '验收通过' }
];
const CONSTRUCTION_MEDIA_EXPORT_KEYS = [
    '整治前照片1',
    '整治前照片2',
    '整治前照片3',
    '整治后照片1',
    '整治后照片2',
    '整治后照片3'
];
const CONSTRUCTION_FEE_LABEL = '隐患施工费（元）';
const ACCEPTANCE_MEDIA_EXPORT_KEYS = [
    ...CONSTRUCTION_MEDIA_EXPORT_KEYS,
    '验收照片1',
    '验收照片2',
    '验收照片3',
    '验收照片4',
    '验收照片5',
    '验收照片6',
    '验收照片7',
    '验收照片8',
    '验收照片9'
];
const URGENCY_ENABLED_COLORS = new Set(['green', 'yellow', 'blue', 'temporary', 'red']);
const FORCED_URGENCY_BY_COLOR = {};
const POINTS_PAGE_SIZE = 20;
const POINTS_FILTER_DEFAULTS = { color: '', urgency: '', batch: '', tagIds: [], keyword: '' };
const REGION_OPTIONS = ['冷水滩', '祁阳', '零陵', '东安', '双牌', '道县', '宁远', '新田', '蓝山', '江永', '江华'];
const DEFAULT_REGION = '宁远';
let pointsState = {
    allPoints: [],
    filteredPoints: [],
    currentPage: 1,
    pageSize: POINTS_PAGE_SIZE,
    feeSort: 'none',
    filters: { ...POINTS_FILTER_DEFAULTS }
};

function syncUrgencyOptionLabels() {
    const pointsUrgencyFilter = document.getElementById('pointsUrgencyFilter');
    if (!pointsUrgencyFilter) return;
}

function normalizeAcceptanceStatus(value, fallback = 'pending_acceptance') {
    if (value === undefined || value === null || value === '') {
        return fallback;
    }

    const text = String(value).trim();
    const lower = text.toLowerCase();
    if (acceptanceStatusOrder.includes(lower)) {
        return lower;
    }
    return ACCEPTANCE_STATUS_LABEL_TO_VALUE[text] || fallback;
}

function getAcceptanceStatusLabel(value) {
    return acceptanceStatusLabels[normalizeAcceptanceStatus(value)] || acceptanceStatusLabels.pending_acceptance;
}

function getActiveProgressFilterOptions() {
    return isAcceptanceMode()
        ? ACCEPTANCE_PROGRESS_FILTER_OPTIONS
        : CONSTRUCTION_PROGRESS_FILTER_OPTIONS;
}

function getProgressFieldValue(point) {
    return isAcceptanceMode()
        ? normalizeAcceptanceStatus(point && point.acceptance_status)
        : normalizeColorValue(point && point.color, 'blue');
}

function getProgressLabel(point) {
    return isAcceptanceMode()
        ? getAcceptanceStatusLabel(point && point.acceptance_status)
        : (colorLabels[normalizeColorValue(point && point.color, 'blue')] || '未知');
}

function getAcceptanceStatusBadgeClass(value) {
    const normalized = normalizeAcceptanceStatus(value);
    if (normalized === 'accepted') return 'green';
    if (normalized === 'rectification_required') return 'blue';
    return 'yellow';
}

function buildAcceptanceWorkloadFromRow(normalizedRow) {
    const config = window.AcceptanceWorkloadConfig;
    if (!config || !Array.isArray(config.fields)) {
        return {};
    }

    const workload = {};
    config.fields.forEach(field => {
        const value = pickRowValue(normalizedRow, [field.key, field.label]);
        if (value !== '') {
            workload[field.key] = value;
        }
    });
    return workload;
}

function getProgressBadgeClass(point) {
    return isAcceptanceMode()
        ? getAcceptanceStatusBadgeClass(point && point.acceptance_status)
        : normalizeColorValue(point && point.color, 'blue');
}

function renderPointsColorFilterOptions() {
    const pointsColorFilter = document.getElementById('pointsColorFilter');
    if (!pointsColorFilter) return;

    const currentValue = pointsColorFilter.value;
    const options = getActiveProgressFilterOptions();
    pointsColorFilter.innerHTML = options.map(option => `
        <option value="${option.value}">${option.label}</option>
    `).join('');
    pointsColorFilter.value = options.some(option => option.value === currentValue) ? currentValue : '';
}

function renderPointsBatchFilterOptions() {
    const batchFilter = document.getElementById('pointsBatchFilter');
    if (!batchFilter) return;

    const currentValue = batchFilter.value;
    batchFilter.innerHTML = [
        '<option value="">全部</option>',
        ...adminBatches.map(option => `<option value="${escapeHtml(option)}">${escapeHtml(option)}</option>`)
    ].join('');
    if (adminBatches.includes(currentValue)) {
        batchFilter.value = currentValue;
    } else {
        batchFilter.value = '';
    }
}

function renderBatchStatusProgressOptions() {
    const progressSelect = document.getElementById('batchStatusProgress');
    if (!progressSelect) return;

    const options = getActiveProgressFilterOptions().filter(option => option.value);
    progressSelect.innerHTML = options.map(option => `
        <option value="${option.value}">${option.label}</option>
    `).join('');
    if (options.length > 0 && !options.some(option => option.value === progressSelect.value)) {
        progressSelect.value = options[0].value;
    }
}

function updateBatchStatusModeUI() {
    renderBatchStatusProgressOptions();
    renderBatchStatusBatchOptions();

    const urgencyGroup = document.getElementById('batchStatusUrgencyGroup');
    if (urgencyGroup) {
        urgencyGroup.style.display = isAcceptanceMode() ? 'none' : '';
    }
    const batchGroup = document.getElementById('batchStatusBatchGroup');
    if (batchGroup) {
        // 施工/验收模式均支持批量修改批次（与点位编辑的 batch 语义一致）
        batchGroup.style.display = '';
    }
}

function renderBatchStatusBatchOptions() {
    const batchSelect = document.getElementById('batchStatusBatch');
    if (!batchSelect) return;
    const currentValue = batchSelect.value;
    batchSelect.innerHTML = [
        '<option value="">未指定批次</option>',
        ...adminBatches.map(option => `<option value="${escapeHtml(option)}">${escapeHtml(option)}</option>`)
    ].join('');
    if (currentValue && adminBatches.includes(currentValue)) {
        batchSelect.value = currentValue;
    } else {
        batchSelect.value = '';
    }
}

function updateBatchStatusSelectDisabled() {
    for (const [control, field] of [
        ['Progress', isAcceptanceMode() ? 'acceptance_status' : 'color'],
        ['Urgency', 'urgency'], ['Batch', 'batch']
    ]) {
        const checkbox = document.getElementById(`batchStatus${control}Enabled`);
        if (checkbox) {
            checkbox.disabled = !canUpdateConsoleField(field);
            if (checkbox.disabled) checkbox.checked = false;
        }
    }
    const progressEnabled = document.getElementById('batchStatusProgressEnabled')?.checked;
    const urgencyEnabled = document.getElementById('batchStatusUrgencyEnabled')?.checked;
    const batchEnabled = document.getElementById('batchStatusBatchEnabled')?.checked;
    const progressSelect = document.getElementById('batchStatusProgress');
    const urgencySelect = document.getElementById('batchStatusUrgency');
    const batchSelect = document.getElementById('batchStatusBatch');

    if (progressSelect) {
        progressSelect.disabled = !progressEnabled;
    }
    if (urgencySelect) {
        urgencySelect.disabled = !urgencyEnabled;
    }
    if (batchSelect) {
        batchSelect.disabled = !batchEnabled;
    }
}

function applyPointsFilterMode() {
    renderPointsColorFilterOptions();
    renderPointsBatchFilterOptions();

    const urgencyFilter = document.getElementById('pointsUrgencyFilter');
    const urgencyLabel = urgencyFilter ? urgencyFilter.closest('.filter-label') : null;
    if (urgencyLabel) {
        urgencyLabel.style.display = isAcceptanceMode() ? 'none' : '';
    }

    const searchInput = document.getElementById('pointsSearchInput');
    if (searchInput) {
        searchInput.placeholder = isAcceptanceMode()
            ? '搜索名称/标签/验收进度/上报人/创建者/备注'
            : '搜索名称/标签/进度/派单状态/上报人/创建者/备注';
    }
}

function getCurrentViewMode() {
    if (embeddedViewMode) return embeddedViewMode;
    if (window.PointViewMode && typeof window.PointViewMode.getViewMode === 'function') {
        return window.PointViewMode.getViewMode();
    }
    return 'construction';
}

function isAcceptanceMode() {
    return getCurrentViewMode() === 'acceptance';
}

function isConstructionMode() {
    return !isAcceptanceMode();
}

// 所有已登录用户均可进入验收模式查看；写权限由各操作单独判定
function canUseAcceptanceMode() {
    return !!currentUser;
}

function canAccessSystemSettings() {
    return currentUser?.is_admin ?? (currentUser?.role === 'admin');
}

function canManageConsoleOperations() {
    return currentUser?.can_manage_operations ?? canAccessSystemSettings();
}

function canAccessConsole() {
    return !!currentUser && (canManageConsoleOperations() || (currentUser.tier ?? currentUser.role) === 'advanced');
}

function canModifyCurrentViewMode(operation) {
    if (!currentUser) return false;
    const permissions = currentUser.permissions?.[getCurrentViewMode()];
    if (permissions) return operation === 'delete' ? permissions.delete === true : permissions.create?.enabled === true;
    if (isAcceptanceMode()) {
        return canAccessSystemSettings();
    }
    return canAccessConsole();
}

function canUpdateConsoleField(field) {
    const update = currentUser?.permissions?.[getCurrentViewMode()]?.update;
    return update ? update.enabled === true && update.fields.includes(field) : canAccessSystemSettings();
}

function canBatchUpdatePoints() {
    if (!canManageConsoleOperations()) return false;
    const fields = isAcceptanceMode() ? ['acceptance_status', 'batch'] : ['color', 'urgency', 'batch'];
    return fields.some(canUpdateConsoleField);
}

function normalizeBooleanValue(value) {
    if (typeof value === 'boolean') {
        return value;
    }
    if (value === undefined || value === null) {
        return false;
    }
    const text = String(value).trim().toLowerCase();
    if (['true', '1', 'yes', 'y', 'on', '是', '真'].includes(text)) {
        return true;
    }
    if (['false', '0', 'no', 'n', 'off', '', '否', '假'].includes(text)) {
        return false;
    }
    return Boolean(value);
}

function normalizeRegion(value, fallback = DEFAULT_REGION) {
    const text = String(value || '').trim();
    return REGION_OPTIONS.includes(text) ? text : fallback;
}

function getUserRegionRootName() {
    return window.AdminConfiguration?.state.root?.name || '永州市';
}

function normalizeUserRegions(value, fallback = [DEFAULT_REGION]) {
    const rawValues = Array.isArray(value) ? value : [value];
    const normalized = [];
    const rootName = getUserRegionRootName();
    rawValues.forEach(item => {
        const name = String(item || '').trim();
        const region = name === rootName ? name : normalizeRegion(name, '');
        if (region && !normalized.includes(region)) {
            normalized.push(region);
        }
    });
    return normalized.length > 0 ? normalized : fallback.slice();
}

function normalizeDefaultRegion(value, regions) {
    const normalizedRegions = normalizeUserRegions(regions);
    const defaultRegion = String(value || '').trim();
    return defaultRegion && normalizedRegions.includes(defaultRegion)
        ? defaultRegion
        : normalizedRegions[0];
}

function normalizeAcceptanceVisibility(point) {
    if (!point) return false;
    return normalizeBooleanValue(point.visible_in_acceptance);
}

function getPointsTableColspan() {
    return isAcceptanceMode() ? 13 : 12;
}

function applyPointsTableMode() {
    const table = document.getElementById('pointsTable');
    if (!table) return;
    const mode = getCurrentViewMode();
    const acceptance = mode === 'acceptance';
    table.dataset.viewMode = mode;
    const feeHeading = table.querySelector('.construction-fee-column');
    if (feeHeading) {
        feeHeading.hidden = !acceptance;
        feeHeading.setAttribute('aria-sort', acceptance ? pointsState.feeSort : 'none');
    }
}

function updateModeToggle() {
    const modeToggleBtn = document.getElementById('modeToggleBtn');
    if (!modeToggleBtn) return;

    const canToggleMode = canUseAcceptanceMode();
    modeToggleBtn.style.display = canToggleMode ? 'inline-flex' : 'none';
    modeToggleBtn.textContent = isAcceptanceMode() ? '验收模式' : '施工模式';
}

function updateAdminOnlyPointActions() {
    const tagButton = document.getElementById('editPointTagsBtn');
    if (tagButton) tagButton.hidden = !canManageConsoleOperations();
    const batchStatusBtn = document.getElementById('batchStatusBtn');
    const importBtn = document.getElementById('importBtn');
    if (batchStatusBtn) {
        batchStatusBtn.hidden = !canBatchUpdatePoints();
    }
    if (importBtn) {
        importBtn.disabled = !canModifyCurrentViewMode('create');
        importBtn.title = importBtn.disabled ? '当前角色无法在此模式导入点位' : '';
    }
}

function applyViewModeUI() {
    syncUrgencyOptionLabels();
    applyPointsFilterMode();
    updateBatchStatusModeUI();
    updateModeToggle();
    updateAdminOnlyPointActions();
    applyPointsTableMode();
    const dashboardDetailTable = document.getElementById('dashboardDetailTable');
    if (dashboardDetailTable) {
        dashboardDetailTable.dataset.viewMode = getCurrentViewMode();
    }
}

async function handleViewModeToggle() {
    if (!canUseAcceptanceMode() || !window.PointViewMode) {
        return;
    }

    const nextMode = isAcceptanceMode() ? 'construction' : 'acceptance';
    window.PointViewMode.setViewMode(nextMode);
    selectedPointIds.clear();
    pointsState.filters = { ...POINTS_FILTER_DEFAULTS };
    pointsState.feeSort = 'none';
    pointsState.currentPage = 1;
    const colorFilter = document.getElementById('pointsColorFilter');
    const urgencyFilter = document.getElementById('pointsUrgencyFilter');
    const batchFilter = document.getElementById('pointsBatchFilter');
    const searchInput = document.getElementById('pointsSearchInput');
    if (colorFilter) colorFilter.value = '';
    if (urgencyFilter) urgencyFilter.value = '';
    if (batchFilter) batchFilter.value = '';
    if (searchInput) searchInput.value = '';

    applyViewModeUI();
    updateSelectedCount();
    updateBatchDeleteState();
    await loadPoints(true);
    showToast(`已切换到${isAcceptanceMode() ? '验收模式' : '施工模式'}`, 'success');
}

function syncThemeFromStorage() {
    const embedded = document.body?.classList.contains('dashboard-embed');
    const savedTheme = !embedded && localStorage.getItem('theme') === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', savedTheme);
}

window.addEventListener('storage', (event) => {
    if (event.key === 'theme') {
        syncThemeFromStorage();
    }
});
window.addEventListener('pageshow', syncThemeFromStorage);
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
        syncThemeFromStorage();
    }
});

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
    syncThemeFromStorage();
    if (document.body.classList.contains('dashboard-embed')) {
        await initEmbeddedDashboard();
        return;
    }
    const returnLink = document.getElementById('returnToMapLink');
    if (returnLink && window.MapReturnState) returnLink.href = window.MapReturnState.returnHref();
    applyViewModeUI();
    await checkAuth();
    if (!canAccessConsole()) return;
    if (window.AdminConfiguration) {
        try { await window.AdminConfiguration.loadRegions(); }
        catch (err) { showToast('加载地域配置失败：' + err.message, 'error'); }
    }
    await loadAdminBatches();
    initConsoleRegionFilter();
    initEventListeners();
    await switchTab('dashboard');
});

async function initEmbeddedDashboard() {
    const modeToggle = document.getElementById('modeToggleBtn');
    const displayMode = document.getElementById('dashboardViewMode');
    const modal = document.getElementById('dashboardDetailModal');
    const closeButton = modal.querySelector('.close-btn');
    const status = document.getElementById('dashboardEmbedStatus');
    const grid = document.querySelector('#dashboardPanel .panel-body');
    const canAccept = document.body.dataset.acceptance === 'true';
    const canConstruct = document.body.dataset.construction === 'true';
    // Embedded WebViews may disable localStorage and sessionStorage entirely.
    const fixedMode = document.body.dataset.viewMode;
    embeddedViewMode = fixedMode || (!canConstruct && canAccept ? 'acceptance' : 'construction');
    // Legacy apps can show the compact details but cannot handle a native navigation link.
    document.body.dataset.nativeLocator = String(Boolean(fixedMode) &&
        new URLSearchParams(window.location?.search).get('native_locator') === '1');

    initDashboardListeners();
    const closeDetails = () => hideModal(modal.id);
    closeButton.addEventListener('click', closeDetails);
    modal.addEventListener('click', event => { if (event.target === modal) closeDetails(); });
    modal.addEventListener('keydown', event => { if (event.key === 'Escape') closeDetails(); });

    async function refresh() {
        if (modeToggle) {
            modeToggle.textContent = isAcceptanceMode() ? '验收模式' : '施工模式';
            modeToggle.disabled = true;
        }
        displayMode.disabled = true;
        grid.hidden = true;
        status.textContent = '正在加载看板…';
        try {
            const params = new URLSearchParams({ view_mode: getCurrentViewMode() });
            const response = await fetch(`/mobile-dashboard/points?${params}`);
            if (!response.ok) {
                throw new Error(response.status === 401 ? '会话已失效，请返回 App 后重新打开看板' :
                    response.status === 403 ? '没有权限查看此看板' : '看板加载失败，请重试');
            }
            pointsState.allPoints = normalizeAdminPoints(await response.json());
            renderDashboard();
            status.textContent = '';
            grid.hidden = false;
            displayMode.disabled = false;
        } catch (err) {
            pointsState.allPoints = [];
            status.textContent = err.message || '看板加载失败，请重试';
        } finally {
            if (modeToggle) modeToggle.disabled = false;
        }
    }

    if (modeToggle && !fixedMode) {
        modeToggle.style.display = canAccept && canConstruct ? 'inline-flex' : 'none';
        modeToggle.addEventListener('click', async () => {
            embeddedViewMode = isAcceptanceMode() ? 'construction' : 'acceptance';
            closeDetails();
            await refresh();
        });
    }
    await refresh();
}

async function loadAdminBatches() {
    try {
        // 用公开接口获取批次列表，advanced 用户也能读取（/settings 仅 admin 可访问）
        const data = await api.getPublicSettings();
        if (data && Array.isArray(data.batches)) {
            adminBatches = [...data.batches];
        }
    } catch (err) {
        adminBatches = [];
    }
    renderPointsBatchFilterOptions();
}

// Check authentication and authorization
async function checkAuth() {
    if (!api.token) {
        window.location.href = '/';
        return;
    }

    try {
        const data = await api.getCurrentUser();
        currentUser = data.user;

        if (!canAccessConsole()) {
            showToast('权限不足', 'error');
            setTimeout(() => {
                window.location.href = '/';
            }, 1500);
            return;
        }

        const usernameEl = document.getElementById('username');
        if (usernameEl) {
            usernameEl.textContent = currentUser.username;
            usernameEl.title = currentUser.username;
        }
        document.getElementById('userRoleBadge').textContent = currentUser.role_name || roleLabels[currentUser.role] || currentUser.role;
        document.getElementById('userRoleBadge').className = `user-role ${currentUser.role}`;
        applyViewModeUI();

        // Role-based tab visibility
        const logsTabBtn = document.getElementById('logsTabBtn');
        const recycleBinTabBtn = document.getElementById('recycleBinTabBtn');
        const settingsTabBtn = document.getElementById('settingsTabBtn');
        const dashboardTabBtn = document.getElementById('dashboardTabBtn');
        const dashboardPanel = document.getElementById('dashboardPanel');

        if (recycleBinTabBtn) recycleBinTabBtn.hidden = !canManageConsoleOperations();
        if (logsTabBtn) logsTabBtn.hidden = !canManageConsoleOperations();
        if (settingsTabBtn) settingsTabBtn.hidden = !canAccessSystemSettings();
        const settingsLogFilter = document.querySelector('#logTypeFilter option[value="settings_update"]');
        if (settingsLogFilter) settingsLogFilter.hidden = !canAccessSystemSettings();
        if (dashboardTabBtn) dashboardTabBtn.style.display = 'inline-flex';
        if (dashboardPanel) dashboardPanel.style.display = '';
    } catch (err) {
        window.location.href = '/';
    }
}

// Initialize event listeners
function initEventListeners() {
    // Tab navigation
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const tabId = btn.dataset.tab;
            switchTab(tabId);
        });
    });

    const modeToggleBtn = document.getElementById('modeToggleBtn');
    if (modeToggleBtn) {
        modeToggleBtn.addEventListener('click', handleViewModeToggle);
    }

    // Point management
    document.getElementById('editPointTagsBtn')?.addEventListener('click', () => openPointTagEditor());
    const importBtn = document.getElementById('importBtn');
    const importFile = document.getElementById('importFile');
    if (importBtn && importFile) {
        importBtn.addEventListener('click', () => importFile.click());
        importFile.addEventListener('change', (e) => {
            if (e.target.files.length > 0) {
                handleImport(e.target.files[0]);
                e.target.value = '';
            }
        });
    }

    const exportAllBtn = document.getElementById('exportAllBtn');
    const exportSelectedBtn = document.getElementById('exportSelectedBtn');
    const exportFormatSelect = document.getElementById('exportFormatSelect');
    if (exportAllBtn && exportFormatSelect) {
        exportAllBtn.addEventListener('click', () => {
            openExportFormatPicker('all');
        });
    }
    if (exportSelectedBtn && exportFormatSelect) {
        exportSelectedBtn.addEventListener('click', () => {
            if (exportSelectedBtn.disabled) return;
            openExportFormatPicker('selected');
        });
    }
    if (exportFormatSelect) {
        exportFormatSelect.addEventListener('change', async (e) => {
            const format = e.target.value;
            if (!format) return;
            exportFormatSelect.classList.remove('open');
            await handleExport(format, pendingExportScope);
            e.target.selectedIndex = 0;
        });
        exportFormatSelect.addEventListener('blur', () => {
            exportFormatSelect.classList.remove('open');
            exportFormatSelect.selectedIndex = 0;
        });
    }

    const batchDeleteBtn = document.getElementById('batchDeleteBtn');
    if (batchDeleteBtn) {
        batchDeleteBtn.addEventListener('click', handleBatchDelete);
    }
    const batchStatusBtn = document.getElementById('batchStatusBtn');
    if (batchStatusBtn) {
        batchStatusBtn.addEventListener('click', openBatchStatusModal);
    }

    const selectAllPoints = document.getElementById('selectAllPoints');
    if (selectAllPoints) {
        selectAllPoints.addEventListener('change', (e) => {
            handleSelectAllPointsChange(e.target.checked);
        });
    }

    document.getElementById('pointsFeeSortBtn')?.addEventListener('click', handlePointsFeeSortClick);

    const pointsTableBody = document.getElementById('pointsTableBody');
    if (pointsTableBody) {
        pointsTableBody.addEventListener('click', (e) => {
            const regionBtn = e.target.closest('.edit-point-region-btn');
            if (regionBtn) {
                const pointId = regionBtn.dataset.pointId;
                if (pointId) openPointRegionModal(pointId);
                return;
            }
            const jumpBtn = e.target.closest('.jump-to-point-btn');
            if (!jumpBtn) return;
            const pointId = jumpBtn.dataset.pointId;
            if (!pointId) return;
            jumpToPoint(pointId);
        });
        pointsTableBody.addEventListener('change', (e) => {
            const checkbox = e.target.closest('.point-checkbox, .acceptance-visible-checkbox');
            if (!checkbox) return;
            if (checkbox.classList.contains('acceptance-visible-checkbox')) {
                handleAcceptanceVisibleCheckboxChange(checkbox);
                return;
            }
            handlePointCheckboxChange(checkbox);
        });
    }

    const pointsColorFilter = document.getElementById('pointsColorFilter');
    if (pointsColorFilter) {
        pointsColorFilter.addEventListener('change', handlePointsFilterChange);
    }
    const pointsUrgencyFilter = document.getElementById('pointsUrgencyFilter');
    if (pointsUrgencyFilter) {
        pointsUrgencyFilter.addEventListener('change', handlePointsFilterChange);
    }
    const pointsBatchFilter = document.getElementById('pointsBatchFilter');
    if (pointsBatchFilter) {
        pointsBatchFilter.addEventListener('change', handlePointsFilterChange);
    }
    const pointsSearchInput = document.getElementById('pointsSearchInput');
    if (pointsSearchInput) {
        pointsSearchInput.addEventListener('input', handlePointsSearchInput);
    }

    const pointsPagination = document.getElementById('pointsPagination');
    if (pointsPagination) {
        pointsPagination.addEventListener('click', handlePaginationClick);
    }

    initDashboardListeners();
    const dashboardDetailTableBody = document.getElementById('dashboardDetailTableBody');
    if (dashboardDetailTableBody) {
        dashboardDetailTableBody.addEventListener('click', (e) => {
            const jumpBtn = e.target.closest('.jump-to-point-btn');
            if (!jumpBtn) return;
            const pointId = jumpBtn.dataset.pointId;
            if (!pointId) return;
            jumpToPoint(pointId);
        });
    }

    // User management (admin only)
    const addUserBtn = document.getElementById('addUserBtn');
    if (addUserBtn) addUserBtn.addEventListener('click', openAddUserModal);

    const userForm = document.getElementById('userForm');
    if (userForm) {
        userForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            await handleUserSubmit();
        });
    }
    const userRegions = document.getElementById('userRegions');
    if (userRegions) {
        userRegions.addEventListener('change', event => {
            const group = event.target.closest('.user-region-group');
            if (group) updateUserRegionCount(group);
            const currentDefault = document.getElementById('userDefaultRegion')?.value || DEFAULT_REGION;
            updateDefaultRegionOptions(getSelectedUserRegions(), currentDefault);
        });
    }

    const usersTableBody = document.getElementById('usersTableBody');
    if (usersTableBody) {
        usersTableBody.addEventListener('click', (e) => {
            const editBtn = e.target.closest('.btn-edit');
            const deleteBtn = e.target.closest('.btn-delete');
            if (!editBtn && !deleteBtn) return;
            const actionBtn = editBtn || deleteBtn;
            const userId = actionBtn.dataset.userId || '';
            if (!userId) {
                const row = actionBtn.closest('tr');
                if (!row || !row.cells.length) return;
                const fallbackId = row.cells[0].textContent.trim();
                if (!fallbackId) return;
                if (editBtn) {
                    editUser(fallbackId);
                } else {
                    deleteUser(fallbackId);
                }
                return;
            }
            if (editBtn) {
                editUser(userId);
            } else {
                deleteUser(userId);
            }
        });
    }

    const pointRegionForm = document.getElementById('pointRegionForm');
    if (pointRegionForm) {
        pointRegionForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            await handlePointRegionSubmit();
        });
    }
    const batchStatusForm = document.getElementById('batchStatusForm');
    if (batchStatusForm) {
        batchStatusForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            await handleBatchStatusSubmit();
        });
    }
    const batchStatusProgressEnabled = document.getElementById('batchStatusProgressEnabled');
    if (batchStatusProgressEnabled) {
        batchStatusProgressEnabled.addEventListener('change', updateBatchStatusSelectDisabled);
    }
    const batchStatusUrgencyEnabled = document.getElementById('batchStatusUrgencyEnabled');
    if (batchStatusUrgencyEnabled) {
        batchStatusUrgencyEnabled.addEventListener('change', updateBatchStatusSelectDisabled);
    }
    const batchStatusBatchEnabled = document.getElementById('batchStatusBatchEnabled');
    if (batchStatusBatchEnabled) {
        batchStatusBatchEnabled.addEventListener('change', updateBatchStatusSelectDisabled);
    }

    // Log filter
    const logTypeFilter = document.getElementById('logTypeFilter');
    if (logTypeFilter) {
        logTypeFilter.addEventListener('change', () => loadLogs(1));
    }

    const logSearchInput = document.getElementById('logSearchInput');
    if (logSearchInput) {
        let logSearchTimer = null;
        logSearchInput.addEventListener('input', () => {
            clearTimeout(logSearchTimer);
            logSearchTimer = setTimeout(() => loadLogs(1), 300);
        });
    }

    const logsPagination = document.getElementById('logsPagination');
    if (logsPagination) {
        logsPagination.addEventListener('click', handlePaginationClick);
    }

    const refreshRecycleBinBtn = document.getElementById('refreshRecycleBinBtn');
    if (refreshRecycleBinBtn) {
        refreshRecycleBinBtn.addEventListener('click', loadRecycleBin);
    }
    const recycleBinSearchInput = document.getElementById('recycleBinSearchInput');
    if (recycleBinSearchInput) {
        let searchTimer = null;
        recycleBinSearchInput.addEventListener('input', () => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(loadRecycleBin, 300);
        });
    }
    const recycleBinTableBody = document.getElementById('recycleBinTableBody');
    if (recycleBinTableBody) {
        recycleBinTableBody.addEventListener('click', handleRecycleBinAction);
        recycleBinTableBody.addEventListener('change', handleRecycleBinSelectionChange);
    }
    const selectAllRecycleBinItems = document.getElementById('selectAllRecycleBinItems');
    if (selectAllRecycleBinItems) {
        selectAllRecycleBinItems.addEventListener('change', handleSelectAllRecycleBinItems);
    }
    const batchDeleteRecycleBinBtn = document.getElementById('batchDeleteRecycleBinBtn');
    if (batchDeleteRecycleBinBtn) {
        batchDeleteRecycleBinBtn.addEventListener('click', handleBatchDeleteRecycleBinItems);
    }

    // Close modals
    document.querySelectorAll('.close-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            hideModal(btn.dataset.modal);
        });
    });

    document.querySelectorAll('.modal').forEach(modal => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                hideModal(modal.id);
            }
        });
    });
}

// Jump to point on map
function jumpToPoint(pointId) {
    const point = pointsState.allPoints.find(item => String(item.id) === String(pointId));
    const params = new URLSearchParams({ focus: String(pointId) });
    if (point && Number.isFinite(Number(point.lng)) && Number.isFinite(Number(point.lat))) {
        params.set('lng', String(point.lng));
        params.set('lat', String(point.lat));
    }
    const targetUrl = `/?${params.toString()}`;
    const newWindow = window.open(targetUrl, '_blank');
    if (!newWindow || newWindow.closed || typeof newWindow.closed === 'undefined') {
        window.location.href = targetUrl;
    }
}

function startConsoleLoad(panel) {
    const version = ++consoleLoadVersion[panel];
    const scope = consoleRegions;
    return () => consoleLoadVersion[panel] === version && consoleRegions === scope;
}

function setConsoleRegions(next) {
    if (next.length === consoleRegions.length && next.every(name => consoleRegions.includes(name))) return false;
    consoleRegions = next;
    const label = document.getElementById('consoleRegionSummary');
    label.textContent = next.length === 0 ? '全部地域' : next.length === 1 ? next[0] : `已选 ${next.length} 项`;
    label.title = next.join('、');

    selectedPointIds.clear();
    selectedRecycleBinIds.clear();
    pointsState.allPoints = [];
    pointsState.filteredPoints = [];
    pointsState.currentPage = 1;
    updateSelectedCount();
    updateBatchDeleteState();
    return true;
}

function createConsoleRegionOption(name, caption = name) {
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.dataset.regionName = name;
    checkbox.checked = consoleRegions.includes(name);
    const label = document.createElement('label');
    label.append(checkbox, document.createTextNode(caption));
    return { checkbox, label };
}

function createConsoleRegionGroup({ parent, children }) {
    const group = document.createElement('div');
    group.className = 'console-region-group';
    if (!children.length) {
        group.append(createConsoleRegionOption(parent.name).label);
        return group;
    }

    const all = document.createElement('input');
    all.type = 'checkbox';
    all.title = `选择${parent.name}下全部二级地域`;
    all.setAttribute('aria-label', all.title);
    const fold = document.createElement('details');
    const summary = document.createElement('summary');
    summary.title = parent.name;
    summary.textContent = parent.name;
    const options = document.createElement('div');
    options.className = 'console-region-children';
    const checkboxes = children.map(({ name }) => {
        const { checkbox, label } = createConsoleRegionOption(name);
        options.append(label);
        return checkbox;
    });
    // The group is a shortcut for its children. Keep exact parent attribution selectable separately.
    options.append(createConsoleRegionOption(parent.name, `仅${parent.name}直属`).label);
    function updateGroupCheck() {
        all.checked = checkboxes.every(checkbox => checkbox.checked);
        all.indeterminate = !all.checked && checkboxes.some(checkbox => checkbox.checked);
    }
    options.addEventListener('change', updateGroupCheck);
    all.addEventListener('change', () => {
        for (const checkbox of checkboxes) checkbox.checked = all.checked;
        updateGroupCheck();
    });
    updateGroupCheck();
    fold.append(summary, options);
    group.append(all, fold);
    return group;
}

function initConsoleRegionFilter() {
    const picker = document.getElementById('consoleRegionPicker');
    if (currentUser.is_admin !== true) {
        const label = document.getElementById('consoleDefaultRegion');
        label.textContent = `默认地域：${currentUser.default_region || '未设置'}`;
        label.title = label.textContent;
        label.hidden = false;
        return;
    }

    const summary = picker.querySelector('summary');
    const options = document.getElementById('consoleRegionOptions');
    const apply = document.getElementById('applyConsoleRegions');
    const close = () => { picker.open = false; summary.focus(); };
    picker.hidden = false;
    picker.addEventListener('toggle', () => {
        if (!picker.open) return;
        const groups = window.AdminConfiguration?.getRegionGroups() || [];
        options.replaceChildren(...groups.map(createConsoleRegionGroup));
        apply.disabled = groups.length === 0;
        if (!groups.length) options.textContent = '地域标签暂不可用，请刷新页面后重试。';
    });
    picker.addEventListener('keydown', event => {
        if (event.key === 'Escape' && picker.open) {
            event.preventDefault();
            close();
        }
    });
    document.addEventListener('click', event => {
        if (picker.open && !picker.contains(event.target)) picker.open = false;
    });

    function applySelection(names) {
        close();
        if (!setConsoleRegions(names)) return;
        const tab = document.querySelector('.admin-tabs .tab-btn.active')?.dataset.tab;
        if (tab === 'logs') loadLogs(1);
        else if (tab === 'recycleBin') loadRecycleBin();
        else if (tab === 'settings') loadUsers();
        else loadPoints();
    }
    apply.addEventListener('click', () => {
        applySelection(Array.from(options.querySelectorAll('input[data-region-name]:checked'), input => input.dataset.regionName));
    });
    document.getElementById('resetConsoleRegions').addEventListener('click', () => applySelection([]));
}

function syncConsoleRegionSelection() {
    if (!consoleRegions.length) return;
    // Region settings may have renamed or removed a selected label.
    const groups = window.AdminConfiguration?.getRegionGroups() || [];
    if (!groups.length) return;
    const names = new Set(groups.flatMap(({ parent, children }) => [parent, ...children].map(region => region.name)));
    setConsoleRegions(consoleRegions.filter(name => names.has(name)));
}

function consoleRegionCaption(region) {
    return region ? `<small class="console-region-caption">${escapeHtml(region)}</small>` : '';
}

// Switch tab
async function switchTab(tabId) {
    if (tabId === 'dashboard' && !canAccessConsole()) {
        tabId = 'points';
    }
    if (tabId === 'settings' && !canAccessSystemSettings()) {
        tabId = 'points';
    }
    if (['logs', 'recycleBin'].includes(tabId) && !canManageConsoleOperations()) {
        tabId = 'points';
    }

    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tabId);
    });

    document.querySelectorAll('.tab-panel').forEach(panel => {
        panel.classList.remove('active');
    });

    const nextPanel = document.getElementById(`${tabId}Panel`);
    if (nextPanel) nextPanel.classList.add('active');
    syncConsoleRegionSelection();
    applyPointsTableMode();

    if (tabId === 'dashboard') {
        await loadPoints(true);
    } else if (tabId === 'points') {
        await loadPoints();
    } else if (tabId === 'logs') {
        loadLogs(1);
    } else if (tabId === 'recycleBin') {
        loadRecycleBin();
    } else if (tabId === 'settings') {
        if (window.AdminConfiguration) await window.AdminConfiguration.load();
        if (window.SettingsPanel) {
            await window.SettingsPanel.load();
        }
        await loadUsers();
    }
}

// =============== Recycle Bin ===============

function updateRecycleBinSelectionState() {
    const checkboxes = Array.from(document.querySelectorAll('.recycle-select-checkbox'));
    checkboxes.forEach(checkbox => {
        checkbox.checked = selectedRecycleBinIds.has(checkbox.dataset.recycleId);
    });

    const selectedCount = checkboxes.filter(checkbox => checkbox.checked).length;
    const selectAllCheckbox = document.getElementById('selectAllRecycleBinItems');
    if (selectAllCheckbox) {
        selectAllCheckbox.checked = checkboxes.length > 0 && selectedCount === checkboxes.length;
        selectAllCheckbox.indeterminate = selectedCount > 0 && selectedCount < checkboxes.length;
        selectAllCheckbox.disabled = checkboxes.length === 0;
    }

    const batchDeleteButton = document.getElementById('batchDeleteRecycleBinBtn');
    if (batchDeleteButton) {
        batchDeleteButton.disabled = selectedCount === 0;
        batchDeleteButton.textContent = selectedCount > 0
            ? `批量永久删除（${selectedCount}）`
            : '批量永久删除';
    }
}

function handleRecycleBinSelectionChange(event) {
    const checkbox = event.target.closest('.recycle-select-checkbox');
    if (!checkbox) return;
    const id = checkbox.dataset.recycleId;
    if (!id) return;

    if (checkbox.checked) {
        selectedRecycleBinIds.add(id);
    } else {
        selectedRecycleBinIds.delete(id);
    }
    updateRecycleBinSelectionState();
}

function handleSelectAllRecycleBinItems(event) {
    document.querySelectorAll('.recycle-select-checkbox').forEach(checkbox => {
        const id = checkbox.dataset.recycleId;
        checkbox.checked = event.target.checked;
        if (!id) return;
        if (event.target.checked) {
            selectedRecycleBinIds.add(id);
        } else {
            selectedRecycleBinIds.delete(id);
        }
    });
    updateRecycleBinSelectionState();
}

async function loadRecycleBin() {
    if (!canManageConsoleOperations()) return;
    const tbody = document.getElementById('recycleBinTableBody');
    if (!tbody) return;
    const isCurrent = startConsoleLoad('recycleBin');
    selectedRecycleBinIds.clear();
    tbody.innerHTML = '<tr><td colspan="7" class="loading">加载中...</td></tr>';
    updateRecycleBinSelectionState();

    try {
        const searchInput = document.getElementById('recycleBinSearchInput');
        const search = searchInput ? searchInput.value.trim() : '';
        const data = await api.getRecycleBinItems(search, consoleRegions);
        if (!isCurrent()) return;
        const items = Array.isArray(data.items) ? data.items : [];
        if (items.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" class="loading">回收站为空</td></tr>';
            updateRecycleBinSelectionState();
            return;
        }

        tbody.innerHTML = items.map(item => {
            const isPoint = item.item_type === 'point';
            const typeLabel = isPoint ? '点位' : item.media_type === 'video' ? '视频' : '图片';
            const content = isPoint
                ? `
                    <div class="recycle-item-text">
                        <strong>${escapeHtml(item.point_name || '未命名点位')}</strong>
                        <span>包含 ${escapeHtml(String(item.media_count || 0))} 个媒体文件</span>
                    </div>
                `
                : `
                    <div class="recycle-media-content">
                        <a class="recycle-media-preview" href="${escapeHtml(item.media_url)}" target="_blank" rel="noopener" title="打开媒体">
                            ${item.media_type === 'video'
                                ? '<span class="recycle-video-icon">▶</span>'
                                : `<img src="${escapeHtml(item.media_url)}" alt="已删除图片" loading="lazy">`}
                        </a>
                        <span class="recycle-filename">${escapeHtml(item.filename || '-')}</span>
                    </div>
                `;

            return `
                <tr>
                    <td><input type="checkbox" class="recycle-select-checkbox" data-recycle-id="${escapeHtml(item.id)}" aria-label="选择回收站项目"></td>
                    <td><span class="recycle-type-badge ${escapeHtml(item.item_type)}">${typeLabel}</span></td>
                    <td>${content}</td>
                    <td>${escapeHtml(item.point_name || '-')}${consoleRegionCaption(item.region)}</td>
                    <td>${escapeHtml(item.deleted_by_username || '未知用户')}</td>
                    <td>${escapeHtml(formatDateTime(item.deleted_at))}</td>
                    <td>
                        <div class="table-actions recycle-row-actions">
                            <button class="btn-sm btn-restore recycle-restore-btn" data-recycle-id="${escapeHtml(item.id)}">还原</button>
                            <button class="btn-sm btn-delete recycle-delete-btn" data-recycle-id="${escapeHtml(item.id)}">永久删除</button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
        updateRecycleBinSelectionState();
    } catch (err) {
        if (!isCurrent()) return;
        tbody.innerHTML = '<tr><td colspan="7" class="loading">加载失败</td></tr>';
        updateRecycleBinSelectionState();
        showToast('加载回收站失败: ' + err.message, 'error');
    }
}

async function handleBatchDeleteRecycleBinItems() {
    if (!canManageConsoleOperations()) return;
    const ids = Array.from(selectedRecycleBinIds);
    if (ids.length === 0) return;
    if (!confirm(`将永久删除选中的 ${ids.length} 个项目，删除后无法恢复，确定继续吗？`)) return;

    const button = document.getElementById('batchDeleteRecycleBinBtn');
    if (button) button.disabled = true;
    try {
        const result = await api.permanentlyDeleteRecycleBinItems(ids);
        showToast(`已永久删除 ${result.deleted_count || ids.length} 个项目`, 'success');
        await loadRecycleBin();
    } catch (err) {
        updateRecycleBinSelectionState();
        showToast('批量永久删除失败: ' + err.message, 'error');
    }
}

async function handleRecycleBinAction(event) {
    const restoreButton = event.target.closest('.recycle-restore-btn');
    const deleteButton = event.target.closest('.recycle-delete-btn');
    const button = restoreButton || deleteButton;
    if (!button || !canManageConsoleOperations()) return;

    const id = button.dataset.recycleId;
    if (!id) return;
    button.disabled = true;

    try {
        if (restoreButton) {
            await api.restoreRecycleBinItem(id);
            showToast('已还原', 'success');
        } else {
            if (!confirm('永久删除后无法恢复，确定继续吗？')) {
                button.disabled = false;
                return;
            }
            await api.permanentlyDeleteRecycleBinItem(id);
            showToast('已永久删除', 'success');
        }
        await loadRecycleBin();
    } catch (err) {
        button.disabled = false;
        showToast((restoreButton ? '还原失败: ' : '永久删除失败: ') + err.message, 'error');
    }
}

// =============== Points Management ===============

const VALID_COLORS = ['green', 'yellow', 'blue', 'temporary', 'red'];
const COLOR_LABEL_TO_VALUE = {
    '已完工': 'green',
    '待割接': 'yellow',
    '待施工': 'blue',
    '临时处理': 'temporary',
    '无法完工': 'red'
};
const VALID_URGENCY = ['urgent', 'important', 'minor'];
const URGENCY_LABEL_TO_VALUE = {
    '建设派单': 'urgent',
    '维护派单': 'important',
    '待派单': 'minor',
    '紧急': 'urgent',
    '重要': 'important',
    '次要': 'minor',
    '无': 'minor',
    '已完成': 'minor',
    '已完工': 'minor',
    '暂缓': 'minor',
    '临时处理': 'minor'
};

function escapeHtml(value) {
    const str = String(value ?? '');
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function normalizeColorValue(value, fallback = 'blue') {
    if (value === undefined || value === null || value === '') {
        return fallback;
    }
    const text = String(value).trim();
    const lower = text.toLowerCase();
    if (VALID_COLORS.includes(lower)) {
        return lower;
    }
    return COLOR_LABEL_TO_VALUE[text] || fallback;
}

function normalizeUrgencyValue(value, fallback = 'minor') {
    if (value === undefined || value === null || value === '') {
        return fallback;
    }
    const text = String(value).trim();
    const lower = text.toLowerCase();
    if (VALID_URGENCY.includes(lower)) {
        return lower;
    }
    if (['none', 'deferred', 'temporary'].includes(lower)) {
        return 'minor';
    }
    return URGENCY_LABEL_TO_VALUE[text] || fallback;
}

function resolveUrgencyForColor(color, urgency, fallback = 'minor') {
    const normalizedUrgency = normalizeUrgencyValue(urgency, fallback);
    return ['urgent', 'important', 'minor'].includes(normalizedUrgency)
        ? normalizedUrgency
        : fallback;
}

function pickRowValue(row, keys) {
    if (!row || !Array.isArray(keys)) return '';
    for (const key of keys) {
        if (!key) continue;
        const direct = row[key];
        if (direct !== undefined && direct !== null && String(direct).trim() !== '') {
            return direct;
        }
        const lower = row[String(key).toLowerCase()];
        if (lower !== undefined && lower !== null && String(lower).trim() !== '') {
            return lower;
        }
    }
    return '';
}

function getFileExtension(fileName) {
    const name = String(fileName || '');
    const idx = name.lastIndexOf('.');
    return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

function formatCoord(value) {
    const num = Number(value);
    return Number.isFinite(num) ? num.toFixed(6) : '-';
}

function formatDateTime(value) {
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime())
        ? date.toLocaleString('zh-CN')
        : '-';
}

function parseDateValue(value) {
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime()) ? date : null;
}

function getDashboardDateRanges(nowValue = new Date()) {
    const now = parseDateValue(nowValue) || new Date();
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);

    const weekStart = new Date(todayStart);
    const day = weekStart.getDay();
    const diffToMonday = day === 0 ? 6 : day - 1;
    weekStart.setDate(weekStart.getDate() - diffToMonday);

    const monthStart = new Date(todayStart.getFullYear(), todayStart.getMonth(), 1);

    return {
        now,
        weekStart,
        monthStart,
        elapsedMonthDays: Math.max(now.getDate(), 1)
    };
}

function isDateWithinRange(value, start, end) {
    const date = parseDateValue(value);
    if (!date || !start || !end) return false;
    return date >= start && date <= end;
}

function sortPointsByDateField(points, field = 'created_at') {
    return (points || []).slice().sort((a, b) => {
        const bTime = parseDateValue(b && b[field]);
        const aTime = parseDateValue(a && a[field]);
        const bValue = bTime ? bTime.getTime() : 0;
        const aValue = aTime ? aTime.getTime() : 0;
        return bValue - aValue;
    });
}

function matchesPointSearch(point, keyword) {
    if (!keyword) return true;

    const lowerQuery = String(keyword).trim().toLowerCase();
    if (!lowerQuery) return true;

    const status = getProgressLabel(point);
    const urgency = isAcceptanceMode()
        ? ''
        : (urgencyLabels[resolveUrgencyForColor(point.color, point.urgency)] || '');
    const name = String(point.name || '');
    const reporter = String(point.reporter || '');
    const creator = String(point.creator_name || point.creator_id || '');
    const remark = String(point.remark || '');

    return name.toLowerCase().includes(lowerQuery)
        || (point.tags?.length && window.PointTags.inRegion(point.tags, point.region).some(tag => tag.name.toLowerCase().includes(lowerQuery)))
        || reporter.toLowerCase().includes(lowerQuery)
        || creator.toLowerCase().includes(lowerQuery)
        || remark.toLowerCase().includes(lowerQuery)
        || status.includes(lowerQuery)
        || urgency.includes(lowerQuery);
}

function isDashboardActive() {
    const panel = document.getElementById('dashboardPanel');
    return !!panel && panel.classList.contains('active');
}

function getCurrentPagePoints() {
    const startIndex = (pointsState.currentPage - 1) * pointsState.pageSize;
    const endIndex = startIndex + pointsState.pageSize;
    return pointsState.filteredPoints.slice(startIndex, endIndex);
}

function getVisiblePointsForCurrentMode() {
    return pointsState.allPoints.filter(point => {
        if (isAcceptanceMode() && !normalizeAcceptanceVisibility(point)) {
            return false;
        }
        return true;
    });
}

function pruneSelectedPointIds(validPoints) {
    const validIds = new Set((validPoints || []).map(p => p.id));
    selectedPointIds.forEach(id => {
        if (!validIds.has(id)) {
            selectedPointIds.delete(id);
        }
    });
}

function normalizeAdminPoints(data) {
    return Array.isArray(data) ? data.map(point => {
        const color = normalizeColorValue(point.color, 'blue');
        const progressTime = parseDateValue(point.status_changed_at) || parseDateValue(point.created_at);
        const dispatchTime = parseDateValue(point.urgency_changed_at);
        const dispatchIsLatest = dispatchTime && (!progressTime || dispatchTime > progressTime);
        return {
            ...point,
            dispatch_activity_at: dispatchIsLatest ? dispatchTime : progressTime,
            dispatch_activity_by: dispatchIsLatest ? (point.urgency_changed_by || '未知') : point.status_changed_by,
            color,
            urgency: resolveUrgencyForColor(color, point.urgency),
            acceptance_status: normalizeAcceptanceStatus(point.acceptance_status),
            visible_in_acceptance: normalizeBooleanValue(point.visible_in_acceptance)
        };
    }) : [];
}

function setConsoleDashboardStatus(message) {
    document.getElementById('dashboardEmbedStatus').textContent = message;
    document.querySelector('#dashboardPanel .panel-body').hidden = Boolean(message);
}

async function loadPoints(forceReload = false) {
    const isCurrent = startConsoleLoad('points');
    const tagFilter = document.getElementById('pointsTagFilter');
    if (tagFilter) tagFilter.hidden = true;
    const tbody = document.getElementById('pointsTableBody');
    if (tbody) {
        tbody.innerHTML = `<tr><td colspan="${getPointsTableColspan()}" class="loading">加载中...</td></tr>`;
    }

    if (isDashboardActive()) setConsoleDashboardStatus('正在加载看板…');
    try {
        const data = await api.getConsolePoints(consoleRegions);
        if (!isCurrent()) return;
        pointsState.allPoints = normalizeAdminPoints(data);
        pruneSelectedPointIds(pointsState.allPoints);

        if (forceReload) {
            pointsState.filters = { ...POINTS_FILTER_DEFAULTS };
            pointsState.currentPage = 1;
            const colorFilter = document.getElementById('pointsColorFilter');
            const urgencyFilter = document.getElementById('pointsUrgencyFilter');
            const batchFilter = document.getElementById('pointsBatchFilter');
            const searchInput = document.getElementById('pointsSearchInput');
            if (colorFilter) colorFilter.value = '';
            if (urgencyFilter) urgencyFilter.value = '';
            if (batchFilter) batchFilter.value = '';
            if (searchInput) searchInput.value = '';
        }

        applyPointsFilters({ resetPage: forceReload });
        renderPointsTable();
        if (isDashboardActive()) {
            renderDashboard();
            setConsoleDashboardStatus('');
        }
        if (tagFilter && !isDashboardActive()) {
            await window.PointTags.populateFilter(tagFilter, getVisiblePointsForCurrentMode(), pointsState.filters.tagIds, ids => {
                pointsState.filters.tagIds = ids;
                handlePointsFilterChange();
            }, isCurrent);
        }
    } catch (err) {
        if (!isCurrent()) return;
        if (isDashboardActive()) {
            window.AcceptanceReport?.render(null, []);
            setConsoleDashboardStatus('加载看板失败，请刷新或重试');
        }
        showToast('加载点位失败: ' + err.message, 'error');
        pointsState.allPoints = [];
        pointsState.filteredPoints = [];
        pointsState.currentPage = 1;
        selectedPointIds.clear();
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="${getPointsTableColspan()}" class="loading">加载失败</td></tr>`;
        }
        renderPagination('pointsPagination', 1, 0, 'points');
        updateSelectedCount();
        updateBatchDeleteState();
    }
}

function applyPointsFilters(options = {}) {
    const { resetPage = false } = options;
    const { color, urgency, batch, tagIds, keyword } = pointsState.filters;
    const selectedTags = new Set(tagIds);

    const filtered = pointsState.allPoints.filter(point => {
        if (isAcceptanceMode() && !normalizeAcceptanceVisibility(point)) {
            return false;
        }
        if (color && getProgressFieldValue(point) !== color) {
            return false;
        }
        if (!isAcceptanceMode() && urgency && resolveUrgencyForColor(point.color, point.urgency) !== urgency) {
            return false;
        }
        if (batch && String(point.batch || '').trim() !== batch) {
            return false;
        }
        if (selectedTags.size && !window.PointTags.matchesFilter(point, selectedTags)) return false;
        if (!matchesPointSearch(point, keyword)) {
            return false;
        }
        return true;
    });

    if (isAcceptanceMode() && pointsState.feeSort !== 'none') {
        const direction = pointsState.feeSort === 'descending' ? -1 : 1;
        // Sort the filtered copy, leaving API order intact for ties and the default view.
        filtered.sort((a, b) => {
            const aFee = a.construction_fee == null ? NaN : Number(a.construction_fee);
            const bFee = b.construction_fee == null ? NaN : Number(b.construction_fee);
            if (!Number.isFinite(aFee)) return Number.isFinite(bFee) ? 1 : 0;
            if (!Number.isFinite(bFee)) return -1;
            return (aFee - bFee) * direction;
        });
    }
    pointsState.filteredPoints = filtered;

    const totalPages = Math.ceil(filtered.length / pointsState.pageSize);
    pointsState.totalPages = totalPages;

    if (resetPage) {
        pointsState.currentPage = 1;
    } else if (totalPages === 0) {
        pointsState.currentPage = 1;
    } else if (pointsState.currentPage > totalPages) {
        pointsState.currentPage = totalPages;
    }

    renderPagination('pointsPagination', pointsState.currentPage, pointsState.totalPages, 'points');
}

function handlePointsFeeSortClick() {
    if (!isAcceptanceMode()) return;

    const nextSort = { none: 'descending', descending: 'ascending', ascending: 'none' };
    pointsState.feeSort = nextSort[pointsState.feeSort];
    applyPointsFilters({ resetPage: true });
    renderPointsTable();
}

function handlePointsFilterChange() {
    const colorFilter = document.getElementById('pointsColorFilter');
    const urgencyFilter = document.getElementById('pointsUrgencyFilter');
    const batchFilter = document.getElementById('pointsBatchFilter');
    const searchInput = document.getElementById('pointsSearchInput');
    pointsState.filters = {
        color: isAcceptanceMode()
            ? normalizeAcceptanceStatus(colorFilter ? colorFilter.value : '', '')
            : normalizeColorValue(colorFilter ? colorFilter.value : '', ''),
        urgency: isAcceptanceMode()
            ? ''
            : normalizeUrgencyValue(urgencyFilter ? urgencyFilter.value : '', ''),
        batch: batchFilter ? batchFilter.value.trim() : '',
        tagIds: pointsState.filters.tagIds,
        keyword: searchInput ? searchInput.value.trim() : ''
    };

    applyPointsFilters({ resetPage: true });
    renderPointsTable();
    if (isDashboardActive()) {
        renderDashboard();
    }
}

function handlePointsSearchInput() {
    handlePointsFilterChange();
}

function changePointsPage(page) {
    const requestedPage = Number(page) || 1;
    const totalPages = pointsState.totalPages || 0;
    if (totalPages <= 1) {
        pointsState.currentPage = 1;
        renderPagination('pointsPagination', pointsState.currentPage, totalPages, 'points');
        renderPointsTable();
        return;
    }
    const safePage = Math.min(Math.max(1, requestedPage), totalPages);
    if (safePage === pointsState.currentPage) return;
    pointsState.currentPage = safePage;
    renderPagination('pointsPagination', pointsState.currentPage, totalPages, 'points');
    renderPointsTable();
}

function formatConstructionFee(fee) {
    return fee ?? '未填写工作量';
}

function renderPointsTable() {
    const tbody = document.getElementById('pointsTableBody');
    if (!tbody) return;

    applyPointsTableMode();
    const currentPagePoints = getCurrentPagePoints();
    tbody.innerHTML = '';

    if (pointsState.filteredPoints.length === 0) {
        tbody.innerHTML = `<tr><td colspan="${getPointsTableColspan()}" class="loading">暂无点位</td></tr>`;
        updateSelectAllCheckbox();
        updateSelectedCount();
        updateBatchDeleteState();
        return;
    }

    currentPagePoints.forEach(point => {
        const tr = document.createElement('tr');
        const progressLabel = getProgressLabel(point);
        const progressBadgeClass = getProgressBadgeClass(point);
        const urgencyValue = resolveUrgencyForColor(point.color, point.urgency);
        const urgencyLabel = urgencyLabels[urgencyValue] || urgencyValue;
        const isChecked = selectedPointIds.has(point.id) ? 'checked' : '';
        const acceptanceVisibleChecked = normalizeAcceptanceVisibility(point) ? 'checked' : '';
        const acceptanceCheckboxDisabled = isAcceptanceMode() || !canUpdateConsoleField('visible_in_acceptance');
        const urgencyContent = isAcceptanceMode()
            ? '<span class="muted-text">-</span>'
            : `<span class="urgency-badge ${escapeHtml(urgencyValue)}">${escapeHtml(urgencyLabel)}</span>`;
        const regionAction = canUpdateConsoleField('region')
            ? `<button class="btn-sm btn-region edit-point-region-btn" data-point-id="${escapeHtml(point.id)}">地域</button>`
            : '';
        const feeCell = isAcceptanceMode()
            ? `<td class="construction-fee-cell">${escapeHtml(formatConstructionFee(point.construction_fee))}</td>`
            : '';

        tr.innerHTML = `
            <td class="selection-cell"><input type="checkbox" class="point-checkbox" data-point-id="${escapeHtml(point.id)}" ${isChecked}></td>
            <td class="acceptance-visible-cell"><input type="checkbox" class="acceptance-visible-checkbox" data-point-id="${escapeHtml(point.id)}" ${acceptanceVisibleChecked} ${acceptanceCheckboxDisabled ? 'disabled' : ''}></td>
            <td>${escapeHtml(point.name)}${consoleRegionCaption(point.region)}<div class="point-tags"></div></td>
            <td><span class="color-badge ${escapeHtml(progressBadgeClass)}">${escapeHtml(progressLabel)}</span></td>
            <td class="urgency-cell">${urgencyContent}</td>
            <td class="batch-cell">${escapeHtml(point.batch || '-')}</td>
            <td>${formatCoord(point.lng)}</td>
            <td>${formatCoord(point.lat)}</td>
            <td>${escapeHtml(point.creator_name || '未知')}</td>
            <td>${escapeHtml(formatDateTime(point.created_at))}</td>
            <td>${escapeHtml(formatDateTime(point.completed_at))}</td>
            ${feeCell}
            <td>
                <div class="table-actions points-row-actions">
                    ${regionAction}
                    <button class="btn-sm btn-edit jump-to-point-btn" data-point-id="${escapeHtml(point.id)}">定位</button>
                </div>
            </td>
        `;
        if (point.tags?.length) window.PointTags.render(tr.querySelector('.point-tags'), point.tags, point.region);
        tbody.appendChild(tr);
    });

    updateSelectAllCheckbox();
    updateSelectedCount();
    updateBatchDeleteState();
}

function createDashboardDetailRow(point, timeField = 'created_at') {
    const tr = document.createElement('tr');
    const progressLabel = getProgressLabel(point);
    const progressBadgeClass = getProgressBadgeClass(point);
    const urgencyValue = resolveUrgencyForColor(point.color, point.urgency);
    const urgencyLabel = urgencyLabels[urgencyValue] || urgencyValue;
    const timeValue = point[timeField] || point.created_at;
    // 修改者：与时间列对应的操作人（验收模式取验收状态修改者）
    const operatorField = timeField === 'dispatch_activity_at' ? 'dispatch_activity_by'
        : timeField === 'acceptance_changed_at' ? 'acceptance_changed_by' : 'status_changed_by';
    const operatorValue = point[operatorField] || point.status_changed_by || point.creator_name || '未知';
    const urgencyContent = isAcceptanceMode()
        ? '<span class="muted-text">-</span>'
        : `<span class="urgency-badge ${escapeHtml(urgencyValue)}">${escapeHtml(urgencyLabel)}</span>`;

    tr.innerHTML = `
        <td class="detail-name-cell">${escapeHtml(point.name)}</td>
        <td class="detail-progress-cell"><span class="color-badge ${escapeHtml(progressBadgeClass)}">${escapeHtml(progressLabel)}</span></td>
        <td class="detail-urgency-cell urgency-cell">${urgencyContent}</td>
        <td class="detail-lng-cell">${formatCoord(point.lng)}</td>
        <td class="detail-lat-cell">${formatCoord(point.lat)}</td>
        <td class="detail-creator-cell">${escapeHtml(operatorValue)}</td>
        <td class="detail-time-cell">${escapeHtml(formatDateTime(timeValue))}</td>
        <td class="detail-action-cell">
            <button class="btn-sm btn-edit jump-to-point-btn" data-point-id="${escapeHtml(point.id)}">定位</button>
        </td>
    `;
    return tr;
}

function handleSelectAllPointsChange(checked) {
    const currentPagePoints = getCurrentPagePoints();
    currentPagePoints.forEach(point => {
        if (checked) {
            selectedPointIds.add(point.id);
        } else {
            selectedPointIds.delete(point.id);
        }
    });
    renderPointsTable();
}

function handlePointCheckboxChange(checkbox) {
    const pointId = checkbox ? checkbox.dataset.pointId : '';
    if (!pointId) return;
    if (checkbox.checked) {
        selectedPointIds.add(pointId);
    } else {
        selectedPointIds.delete(pointId);
    }
    updateSelectAllCheckbox();
    updateSelectedCount();
    updateBatchDeleteState();
}

async function handleAcceptanceVisibleCheckboxChange(checkbox) {
    const pointId = checkbox ? checkbox.dataset.pointId : '';
    if (!pointId || !isConstructionMode() || !canUpdateConsoleField('visible_in_acceptance')) return;

    const point = pointsState.allPoints.find(item => String(item.id) === String(pointId));
    const nextValue = !!checkbox.checked;
    if (point) {
        point.visible_in_acceptance = nextValue;
    }

    try {
        await api.updatePoint(pointId, {
            visible_in_acceptance: nextValue
        });
        showToast(nextValue ? '已设为验收可见' : '已取消验收可见', 'success');
    } catch (err) {
        if (point) {
            point.visible_in_acceptance = !nextValue;
        }
        checkbox.checked = !nextValue;
        showToast('更新验收可见状态失败: ' + err.message, 'error');
    }
}

async function openPointRegionModal(pointId) {
    if (!canUpdateConsoleField('region')) {
        showToast('当前角色无法修改点位地域', 'error');
        return;
    }

    const point = pointsState.allPoints.find(item => String(item.id) === String(pointId));
    if (!point) {
        showToast('点位不存在', 'error');
        return;
    }

    const select = document.getElementById('pointRegionSelect');
    const request = api.getPointTagConfig();
    select.pendingRequest = request;
    try {
        const { regions } = window.PointTags.directory(await request);
        if (select.pendingRequest !== request || !pointsState.allPoints.includes(point)) return;
        const allowed = regions || REGION_OPTIONS;
        if (!allowed.includes(point.region)) throw new Error('点位地域不可用，请刷新后重试');
        document.getElementById('pointRegionPointId').value = point.id;
        window.PointTags.regionOptions(select, allowed, point.region);
        showModal('pointRegionModal');
    } catch (err) {
        if (select.pendingRequest === request) showToast('获取点位地域失败: ' + err.message, 'error');
    }
}

async function handlePointRegionSubmit() {
    if (!canUpdateConsoleField('region')) {
        showToast('当前角色无法修改点位地域', 'error');
        return;
    }

    const pointId = document.getElementById('pointRegionPointId').value;
    const select = document.getElementById('pointRegionSelect');
    const region = select.value;
    if (!pointId || !region || ![...select.children].some(option => option.value === region)) return;

    try {
        await api.updatePoint(pointId, { region });
        showToast('点位地域已更新', 'success');
        hideModal('pointRegionModal');
        await loadPoints(true);
    } catch (err) {
        showToast('更新点位地域失败: ' + err.message, 'error');
    }
}

function updateSelectAllCheckbox() {
    const selectAll = document.getElementById('selectAllPoints');
    if (!selectAll) return;

    const currentPagePoints = getCurrentPagePoints();
    if (currentPagePoints.length === 0) {
        selectAll.checked = false;
        selectAll.indeterminate = false;
        selectAll.disabled = true;
        return;
    }

    selectAll.disabled = false;
    const selectedCountOnPage = currentPagePoints.filter(p => selectedPointIds.has(p.id)).length;
    selectAll.checked = selectedCountOnPage === currentPagePoints.length;
    selectAll.indeterminate = selectedCountOnPage > 0 && selectedCountOnPage < currentPagePoints.length;
}

function updateSelectedCount() {
    const selectedCount = document.getElementById('selectedCount');
    if (!selectedCount) return;
    selectedCount.textContent = `已选中 ${selectedPointIds.size} 项`;
}

function updateBatchDeleteState() {
    const batchDeleteBtn = document.getElementById('batchDeleteBtn');
    const batchStatusBtn = document.getElementById('batchStatusBtn');
    const exportSelectedBtn = document.getElementById('exportSelectedBtn');
    const hasSelectedPoints = selectedPointIds.size > 0;

    if (batchDeleteBtn) {
        batchDeleteBtn.disabled = !hasSelectedPoints || !canModifyCurrentViewMode('delete');
    }
    if (batchStatusBtn) {
        batchStatusBtn.disabled = !hasSelectedPoints;
    }
    if (exportSelectedBtn) {
        exportSelectedBtn.disabled = !hasSelectedPoints;
    }
    updateAdminOnlyPointActions();
}

function openExportFormatPicker(scope = 'all') {
    const exportFormatSelect = document.getElementById('exportFormatSelect');
    if (!exportFormatSelect) return;

    pendingExportScope = scope === 'selected' ? 'selected' : 'all';
    exportFormatSelect.classList.add('open');
    exportFormatSelect.focus();
    exportFormatSelect.click();
}

function getPointsForExport(scope = 'all') {
    const visiblePoints = pointsState.allPoints.filter(point => {
        if (isAcceptanceMode() && !normalizeAcceptanceVisibility(point)) {
            return false;
        }
        return true;
    });

    if (scope === 'selected') {
        return visiblePoints.filter(point => selectedPointIds.has(point.id));
    }
    return visiblePoints.slice();
}

function buildPointExportData(points) {
    return points.map(point => ({
        name: point.name,
        color: point.color,
        urgency: resolveUrgencyForColor(point.color, point.urgency),
        visible_in_acceptance: normalizeAcceptanceVisibility(point),
        lng: point.lng,
        lat: point.lat,
        reporter: point.reporter || '',
        remark: point.remark || '',
        created_at: point.created_at || null,
        completed_at: point.completed_at || null
    }));
}

function copyExportColumns(targetRow, sourceRow, keys) {
    keys.forEach(key => {
        if (Object.prototype.hasOwnProperty.call(sourceRow, key)) {
            targetRow[key] = sourceRow[key];
        }
    });
}

function appendRemainingExportColumns(targetRow, sourceRow, excludedKeys) {
    Object.keys(sourceRow || {}).forEach(key => {
        if (excludedKeys.has(key)) {
            return;
        }
        targetRow[key] = sourceRow[key];
    });
}

function buildPointExportRows(points, acceptance = isAcceptanceMode()) {
    return points.map(point => {
        if (acceptance) {
            const row = {
                '点位ID': point.serial_id || '',
                '名称': point.name || '',
                '标签': point.tags || '',
                '进度': point.progress || getAcceptanceStatusLabel(point.acceptance_status),
                '经度': point.lng,
                '纬度': point.lat,
                '上报人': point.reporter || '',
                '备注': point.remark || '',
                '完工时间': formatDateTime(point.completed_at),
                '验收时间': formatDateTime(point.accepted_at),
                '整改时间': formatDateTime(point.rectified_at)
            };
            copyExportColumns(row, point, ACCEPTANCE_MEDIA_EXPORT_KEYS);
            const excludedKeys = new Set([
                'serial_id',
                'name',
                'tags',
                'tag_ids',
                'progress',
                'lng',
                'lat',
                'reporter',
                'remark',
                'completed_at',
                'accepted_at',
                'rectified_at',
                'construction_fee',
                ...ACCEPTANCE_MEDIA_EXPORT_KEYS
            ]);
            appendRemainingExportColumns(row, point, excludedKeys);
            row[CONSTRUCTION_FEE_LABEL] = formatConstructionFee(point.construction_fee);
            return row;
        }

        const urgencyValue = resolveUrgencyForColor(point.color, point.urgency);
        const row = {
            '点位ID': point.serial_id || '',
            '名称': point.name || '',
            '标签': point.tags || '',
            '进度': colorLabels[normalizeColorValue(point.color, 'blue')] || point.color || '',
            '派单状态': urgencyLabels[urgencyValue] || point.urgency || '',
            '经度': point.lng,
            '纬度': point.lat,
            '上报人': point.reporter || '',
            '备注': point.remark || '',
            '创建时间': formatDateTime(point.created_at),
            '状态修改时间': formatDateTime(point.status_changed_at),
            '完工时间': formatDateTime(point.completed_at)
        };
        copyExportColumns(row, point, CONSTRUCTION_MEDIA_EXPORT_KEYS);
        for (const { key, label } of window.ConstructionMaterialConfig?.fields || []) {
            row[label] = point[`material_${key}`] ?? 0;
        }
        return row;
    });
}

function buildPointExportWorksheet(rows, acceptance) {
    if (!acceptance || !rows.length) return XLSX.utils.json_to_sheet(rows);

    // Keep the fee last even if later rows contain extra media/workload columns.
    const columns = new Set(rows.flatMap(Object.keys));
    columns.delete(CONSTRUCTION_FEE_LABEL);
    const header = [...columns, CONSTRUCTION_FEE_LABEL];
    const sheet = XLSX.utils.json_to_sheet(rows, { header });
    rows.forEach((row, index) => {
        const fee = row[CONSTRUCTION_FEE_LABEL];
        if (/^\d+\.\d{2}$/.test(fee)) {
            const address = XLSX.utils.encode_cell({ r: index + 1, c: header.length - 1 });
            sheet[address] = { t: 'n', v: Number(fee), z: '0.00' };
        }
    });
    return sheet;
}

function buildPointExportWorkbook(rows, acceptance) {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, buildPointExportWorksheet(rows, acceptance), 'Points');
    if (!acceptance && window.ConstructionMaterialConfig) {
        // Sum in thousandths so the displayed amounts match the entered decimals exactly.
        const totals = window.ConstructionMaterialConfig.fields.map(({ label }) => [label,
            rows.reduce((sum, row) => sum + Math.round(row[label] * 1000), 0) / 1000]);
        // SheetJS stores these quantities as numeric cells: https://docs.sheetjs.com/docs/api/utilities/array/
        const sheet = XLSX.utils.aoa_to_sheet([['施工材料', '合计'], ...totals]);
        sheet['!cols'] = [{ wch: 28 }, { wch: 14 }];
        XLSX.utils.book_append_sheet(workbook, sheet, '施工材料汇总');
    }
    return workbook;
}

function dashboardMetric(label, count, badgeClass, badgeText, detail = null) {
    return { label, count, badgeClass, badgeText, detail };
}

function buildDashboardCount({ label, count, detail }, chart = false, share = '') {
    const text = escapeHtml(String(count));
    const countClass = chart ? 'dashboard-chart-count' : 'dashboard-card-count';
    const shareLabel = share ? `，占${escapeHtml(share)}` : '';
    return detail && detail.group && detail.value
        ? `<button type="button" class="${countClass} dashboard-card-count-btn" aria-label="查看${escapeHtml(label)}点位明细，${text}个${shareLabel}" data-group="${escapeHtml(detail.group)}" data-value="${escapeHtml(detail.value)}" data-label="${escapeHtml(label)}">${text}</button>`
        : `<span class="${countClass}">${text}</span>`;
}

function buildDashboardCard(metric) {
    const { label, badgeClass, badgeText } = metric;
    return `
        <div class="dashboard-card">
            <div class="dashboard-card-label">${escapeHtml(label)}</div>
            ${buildDashboardCount(metric)}
            <div class="dashboard-card-badge">
                <span class="${escapeHtml(badgeClass)}">${escapeHtml(badgeText)}</span>
            </div>
        </div>
    `;
}

const DASHBOARD_CHART_COLORS = Object.freeze({
    green: '#16a36d', yellow: '#bd8108', blue: '#307bd6', temporary: '#8357cf', red: '#cf4962',
    urgent: '#d65940', important: '#307bd6', minor: '#687d94'
});
const DASHBOARD_CHART_PALETTE = ['#307bd6', '#16a36d', '#8357cf', '#d65940', '#bd8108', '#138b94', '#cf4962', '#687d94'];
const DASHBOARD_PIE_RADIUS = 19;
const DASHBOARD_PIE_LABEL_GAP = 11;
const DASHBOARD_PIE_LABEL_MARGIN = 8;
const DASHBOARD_PIE_MAX_CALLOUTS = 12;

function buildDashboardSeries(metrics, view, emptyText = '暂无点位数据') {
    const empty = `<div class="dashboard-empty">${escapeHtml(emptyText)}</div>`;
    if (!metrics.length) return empty;
    if (view !== 'bar' && view !== 'pie') return metrics.map(buildDashboardCard).join('');

    const pie = view === 'pie';
    const rows = metrics.map((metric, index) => ({
        metric,
        count: Number(metric.count),
        color: DASHBOARD_CHART_COLORS[metric.badgeClass.split(' ').pop()] || DASHBOARD_CHART_PALETTE[index % DASHBOARD_CHART_PALETTE.length]
    })).filter(row => !pie || row.count > 0);
    const max = rows.reduce((largest, row) => Math.max(largest, row.count), 0);
    const total = rows.reduce((sum, row) => sum + row.count, 0);
    if (pie && !total) return empty;

    const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 1 });
    if (pie) return buildDashboardPie(rows, total, percent);

    const list = `<ul class="dashboard-chart-list" role="list">${rows.map(({ metric, color, count }) => `
        <li class="dashboard-chart-row">
            <span class="dashboard-chart-name"><i aria-hidden="true" style="background: ${color}"></i>${escapeHtml(metric.label)}</span>
            <span class="dashboard-bar-track" aria-hidden="true" style="--bar-color: ${color}"><i style="width: ${max ? count / max * 100 : 0}%"></i></span>
            <span class="dashboard-chart-value">${buildDashboardCount(metric, true)}</span>
        </li>`).join('')}</ul>`;
    return `<div class="dashboard-chart dashboard-chart-bar">${list}</div>`;
}

// 饼图标注布局：左右两侧各一列，按扇区中点角度放置；同侧相邻标注至少间隔一个行高，
// 空间不足时整体上下平移并重新排布，避免小占比扇区标注互相遮挡。
// 顶/底附近的扇区允许换边，以便两侧标注数量尽量均衡，减少引线交叉。
function balanceDashboardPieSides(items) {
    const countSide = side => items.filter(item => item.side === side).length;
    let guard = items.length;
    while (guard > 0) {
        guard -= 1;
        const leftCount = countSide('left');
        const rightCount = countSide('right');
        if (Math.abs(leftCount - rightCount) <= 1) break;
        const from = leftCount > rightCount ? 'left' : 'right';
        const candidate = items
            .filter(item => item.side === from && Math.abs(item.dx) <= 0.45)
            .sort((a, b) => Math.abs(a.dx) - Math.abs(b.dx) || a.index - b.index)[0];
        if (!candidate) break;
        candidate.side = from === 'left' ? 'right' : 'left';
    }
}

function layoutDashboardPieCallouts(rows, total) {
    const centerX = 50;
    let consumed = 0;
    const items = rows.map((row, index) => {
        const start = consumed / total;
        consumed += row.count;
        const mid = rows.length === 1 ? 0.25 : (start + consumed / total) / 2;
        const angle = mid * Math.PI * 2;
        const dx = Math.sin(angle);
        const dy = -Math.cos(angle);
        return {
            index,
            side: rows.length === 1 || dx >= 0 ? 'right' : 'left',
            dx,
            dy,
            y: 0
        };
    });
    balanceDashboardPieSides(items);

    const sideCounts = items.reduce((counts, item) => {
        counts[item.side] += 1;
        return counts;
    }, { left: 0, right: 0 });
    const sideMaximum = Math.max(sideCounts.left, sideCounts.right);
    const height = Math.max(
        60,
        (sideMaximum - 1) * DASHBOARD_PIE_LABEL_GAP + DASHBOARD_PIE_LABEL_MARGIN * 2
    );
    const centerY = height / 2;
    const positions = new Array(rows.length);

    ['left', 'right'].forEach(side => {
        const group = items
            .filter(item => item.side === side)
            .sort((a, b) => (a.dy - b.dy) || (a.index - b.index));

        group.forEach(item => {
            item.y = centerY + item.dy * (DASHBOARD_PIE_RADIUS + 9);
        });

        let nextY = DASHBOARD_PIE_LABEL_MARGIN;
        group.forEach(item => {
            item.y = Math.max(item.y, nextY);
            nextY = item.y + DASHBOARD_PIE_LABEL_GAP;
        });

        const last = group[group.length - 1];
        const overflow = last ? last.y - (height - DASHBOARD_PIE_LABEL_MARGIN) : 0;
        if (overflow > 0) {
            group.forEach(item => {
                item.y -= overflow;
            });
            for (let index = 1; index < group.length; index += 1) {
                group[index].y = Math.max(group[index].y, group[index - 1].y + DASHBOARD_PIE_LABEL_GAP);
            }
        }

        group.forEach(item => {
            positions[item.index] = {
                side: item.side,
                y: item.y,
                arc: {
                    x: centerX + item.dx * (DASHBOARD_PIE_RADIUS + 0.6),
                    y: centerY + item.dy * (DASHBOARD_PIE_RADIUS + 0.6)
                },
                bend: {
                    x: centerX + item.dx * (DASHBOARD_PIE_RADIUS + 5),
                    y: centerY + item.dy * (DASHBOARD_PIE_RADIUS + 5)
                }
            };
        });
    });

    return { height, positions };
}

function buildDashboardPieLabel(metric, share, color, position = null) {
    const sideClass = position ? ` dashboard-pie-label--${position.side}` : '';
    const style = position
        ? ` style="--pie-color: ${color}; top: ${(position.y / position.height * 100).toFixed(2)}%;"`
        : ` style="--pie-color: ${color};"`;
    return `<div class="dashboard-pie-label${sideClass}"${style}>
        <span class="dashboard-pie-label-name" title="${escapeHtml(metric.label)}">${escapeHtml(metric.label)}</span>
        <span class="dashboard-pie-label-value">${buildDashboardCount(metric, true, share)}<span class="dashboard-pie-label-share">${share}</span></span>
    </div>`;
}

function buildDashboardPieDisc(rows, total) {
    let consumed = 0;
    const sectors = rows.map(({ color, count }) => {
        const start = consumed / total * 100;
        consumed += count;
        return `${color} ${start}% ${consumed / total * 100}%`;
    });
    return `<div class="dashboard-pie-disc-wrap" aria-hidden="true">
        <div class="dashboard-pie-disc" style="background: conic-gradient(${sectors.join(', ')})"></div>
        <span class="dashboard-pie-total"><b>${escapeHtml(String(total))}</b><small>总计</small></span>
    </div>`;
}

function buildDashboardPie(rows, total, percent) {
    const shares = rows.map(row => percent.format(row.count / total));
    const compact = rows.length > DASHBOARD_PIE_MAX_CALLOUTS;
    const disc = buildDashboardPieDisc(rows, total);
    const caption = `<figcaption class="dashboard-pie-sr">饼图：共${total}个点位，${rows.length}个分类，标注数字为点位数与占比。</figcaption>`;

    if (compact) {
        // 分类过多时不再绕饼排标注，改为饼图下方紧贴的两列紧凑标注，仍与图例颜色一一对应。
        const labels = rows.map((row, index) => buildDashboardPieLabel(row.metric, shares[index], row.color)).join('');
        return `<figure class="dashboard-chart dashboard-chart-pie" data-pie-mode="compact">
            <div class="dashboard-pie-plot dashboard-pie-plot--compact">
                ${disc}
                <div class="dashboard-pie-labels">${labels}</div>
            </div>
            ${caption}
        </figure>`;
    }

    const { height, positions } = layoutDashboardPieCallouts(rows, total);
    const leaders = rows.map((row, index) => {
        const position = positions[index];
        if (!position) return '';
        const edgeX = position.side === 'left' ? 24.5 : 75.5;
        const elbowX = position.side === 'left' ? 27 : 73;
        const points = [
            position.arc,
            position.bend,
            { x: elbowX, y: position.y },
            { x: edgeX, y: position.y }
        ].map(point => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' ');
        return `<g class="dashboard-pie-leader">
            <circle cx="${position.arc.x.toFixed(2)}" cy="${position.arc.y.toFixed(2)}" r="0.7" fill="${row.color}"></circle>
            <polyline class="dashboard-pie-link" points="${points}" style="stroke: ${row.color}"></polyline>
        </g>`;
    }).join('');
    const labels = rows.map((row, index) => buildDashboardPieLabel(
        row.metric,
        shares[index],
        row.color,
        { ...positions[index], height }
    )).join('');

    return `<figure class="dashboard-chart dashboard-chart-pie" data-pie-mode="callout">
        <div class="dashboard-pie-plot" style="--pie-aspect: ${height};">
            <svg class="dashboard-pie-links" viewBox="0 0 100 ${height}" preserveAspectRatio="none" aria-hidden="true" focusable="false">${leaders}</svg>
            ${disc}
            <div class="dashboard-pie-labels">${labels}</div>
        </div>
        ${caption}
    </figure>`;
}

function getDashboardDetailConfig(group, value, label) {
    const pointsForMode = getVisiblePointsForCurrentMode();
    const crossDimension = getCrossDimensionForGroup(group);

    if (group === 'acceptance_status') {
        // 验收模式：创建时间改为修改时间（验收状态变更时间）
        const points = pointsForMode.filter(point => normalizeAcceptanceStatus(point.acceptance_status) === value);
        return {
            title: `${label}点位明细`,
            timeHeader: '修改时间',
            timeField: 'acceptance_changed_at',
            points: sortPointsByDateField(points, 'acceptance_changed_at'),
            crossDimension
        };
    }

    if (group === 'color') {
        // "待割接/临时处理/无法完工"显示修改时间（变为当前状态的时间）；已完工仍显示完工时间
        const usesStatusChangedAt = ['yellow', 'temporary', 'red'].includes(value);
        const timeField = value === 'green'
            ? 'completed_at'
            : usesStatusChangedAt
                ? 'status_changed_at'
                : 'created_at';
        const timeHeader = value === 'green'
            ? '完工时间'
            : usesStatusChangedAt
                ? '修改时间'
                : '创建时间';
        const points = pointsForMode.filter(point => point.color === value);
        return {
            title: `${label}点位明细`,
            timeHeader,
            timeField,
            points: sortPointsByDateField(points, timeField),
            crossDimension
        };
    }

    if (group === 'urgency') {
        // 派单明细的修改时间取施工进度与派单状态两者中较晚的变更。
        const timeField = 'dispatch_activity_at';
        const points = pointsForMode.filter(point => resolveUrgencyForColor(point.color, point.urgency) === value);
        return {
            title: `${label}点位明细`,
            timeHeader: '修改时间',
            timeField,
            points: sortPointsByDateField(points, timeField),
            crossDimension
        };
    }

    if (group === 'batch') {
        // 批次下钻：创建时间改为修改时间（含已完工）；验收模式取验收状态变更时间
        const timeField = isAcceptanceMode() ? 'acceptance_changed_at' : 'status_changed_at';
        const points = value === DASHBOARD_UNSPECIFIED_BATCH
            ? pointsForMode.filter(point => !String(point.batch || '').trim())
            : pointsForMode.filter(point => String(point.batch || '').trim() === value);
        return {
            title: `${label}点位明细`,
            timeHeader: '修改时间',
            timeField,
            points: sortPointsByDateField(points, timeField),
            crossDimension
        };
    }

    if (group === 'stat') {
        const { now, weekStart } = getDashboardDateRanges();

        if (value === 'week-created') {
            const points = pointsForMode.filter(point => isDateWithinRange(point.created_at, weekStart, now));
            return {
                title: `${label}明细`,
                timeHeader: '创建时间',
                timeField: 'created_at',
                points: sortPointsByDateField(points, 'created_at'),
                crossDimension
            };
        }

        if (value === 'week-completed') {
            const points = pointsForMode.filter(point => isDateWithinRange(point.completed_at, weekStart, now));
            return {
                title: `${label}明细`,
                timeHeader: '完工时间',
                timeField: 'completed_at',
                points: sortPointsByDateField(points, 'completed_at'),
                crossDimension
            };
        }
    }

    return null;
}

function openDashboardDetailModal(group, value, label) {
    const titleEl = document.getElementById('dashboardDetailTitle');
    const timeHeaderEl = document.getElementById('dashboardDetailTimeHeader');
    const tbody = document.getElementById('dashboardDetailTableBody');
    const table = document.getElementById('dashboardDetailTable');
    const crossSection = document.getElementById('dashboardCrossSection');
    const crossTitle = document.getElementById('dashboardCrossTitle');
    const crossGrid = document.getElementById('dashboardCrossGrid');
    if (!titleEl || !timeHeaderEl || !tbody || !table) return;

    const detailConfig = getDashboardDetailConfig(group, value, label);
    if (!detailConfig) return;

    titleEl.textContent = detailConfig.title;
    currentDashboardDetail = detailConfig;
    if (!embeddedViewMode) {
        timeHeaderEl.textContent = detailConfig.timeHeader;
        table.dataset.viewMode = getCurrentViewMode();
    }

    // 交叉统计区：点击统计值后可在弹窗内按另一维度进一步筛选统计
    if (crossSection && crossTitle && crossGrid) {
        if (detailConfig.crossDimension) {
            const crossGroups = getCrossGroups(detailConfig.points, detailConfig.crossDimension);
            crossSection.style.display = '';
            crossTitle.textContent = detailConfig.crossDimension === 'batch' ? '按批次统计' : '按进度状态统计';
            if (embeddedViewMode && crossGroups.length) {
                const all = { label: '全部', count: detailConfig.points.length };
                crossGrid.innerHTML = buildMobileDashboardCrossButton(all) + crossGroups
                    .map(group => buildMobileDashboardCrossButton(group, detailConfig.crossDimension)).join('');
            } else {
                crossGrid.innerHTML = crossGroups.length
                    ? crossGroups.map(group => buildDashboardCrossCard(group, detailConfig.crossDimension)).join('')
                    : '<div class="dashboard-empty">暂无交叉统计数据</div>';
            }
        } else {
            crossSection.style.display = 'none';
            crossGrid.innerHTML = '';
        }
    }

    renderCurrentDashboardDetailRows(detailConfig.points);

    showModal('dashboardDetailModal');
    if (embeddedViewMode) {
        if (crossGrid) crossGrid.scrollLeft = 0;
        document.getElementById('dashboardDetailModal').querySelector('.panel-body').scrollTop = 0;
    }
}

// 交叉统计维度映射：进度值 → 批次；派单状态值 / 批次值 → 进度状态
function getCrossDimensionForGroup(group) {
    if (group === 'color' || group === 'acceptance_status') return 'batch';
    if (group === 'urgency' || group === 'batch') return 'progress';
    return null;
}

function getCrossGroups(points, dimension) {
    if (dimension === 'batch') {
        const byBatch = new Map();
        for (const point of points) {
            const batch = String(point.batch || '').trim();
            if (!byBatch.has(batch)) byBatch.set(batch, []);
            byBatch.get(batch).push(point);
        }
        // The embedded page deliberately doesn't fetch the console's batch registry.
        return [...new Set([...adminBatches, ...byBatch.keys()].filter(Boolean)), '']
            .filter(batch => byBatch.has(batch))
            .map(batch => ({ value: batch || DASHBOARD_UNSPECIFIED_BATCH, label: batch || '未指定批次',
                count: byBatch.get(batch).length, points: byBatch.get(batch) }));
    }

    if (dimension === 'progress') {
        const groups = [];
        if (isAcceptanceMode()) {
            acceptanceStatusOrder.forEach(status => {
                const matched = points.filter(point => normalizeAcceptanceStatus(point.acceptance_status) === status);
                if (matched.length) {
                    groups.push({ value: status, label: getAcceptanceStatusLabel(status), count: matched.length, points: matched });
                }
            });
        } else {
            const colorOrder = ['green', 'yellow', 'blue', 'temporary', 'red'];
            colorOrder.forEach(color => {
                const matched = points.filter(point => normalizeColorValue(point.color, 'blue') === color);
                if (matched.length) {
                    groups.push({ value: color, label: colorLabels[color] || color, count: matched.length, points: matched });
                }
            });
        }
        return groups;
    }

    return [];
}

function buildDashboardCrossCard(group, dimension) {
    const badgeClass = dimension === 'batch'
        ? 'batch-badge'
        : (isAcceptanceMode() ? `color-badge ${getAcceptanceStatusBadgeClass(group.value)}` : `color-badge ${group.value}`);
    return `
        <div class="dashboard-card dashboard-cross-card" data-cross-dimension="${escapeHtml(dimension)}" data-cross-value="${escapeHtml(group.value)}">
            <div class="dashboard-card-label">${escapeHtml(group.label)}</div>
            <div class="dashboard-card-count">${escapeHtml(String(group.count))}</div>
            <div class="dashboard-card-badge">
                <span class="${escapeHtml(badgeClass)}">${escapeHtml(group.label)}</span>
            </div>
        </div>
    `;
}

function buildMobileDashboardCrossButton(group, dimension) {
    const filter = dimension
        ? `data-cross-dimension="${escapeHtml(dimension)}" data-cross-value="${escapeHtml(group.value)}"`
        : 'data-cross-all';
    return `<button type="button" class="dashboard-cross-card dashboard-mobile-cross-filter" ${filter}
        aria-pressed="${!dimension}" aria-controls="dashboardMobileDetailTableBody">${escapeHtml(group.label)} · ${group.count}</button>`;
}

function renderMobileDashboardDetailRows(points) {
    const tbody = document.getElementById('dashboardMobileDetailTableBody');
    const canLocate = document.body.dataset.nativeLocator === 'true';
    const timeField = currentDashboardDetail.timeField === 'dispatch_activity_at' ? 'dispatch_activity_at'
        : isAcceptanceMode() ? 'acceptance_changed_at' : 'status_changed_at';
    tbody.innerHTML = '';
    if (!points.length) {
        tbody.innerHTML = `<tr><td colspan="${canLocate ? 3 : 2}" class="loading">暂无点位</td></tr>`;
        return;
    }
    for (const point of sortPointsByDateField(points, timeField)) {
        const tr = document.createElement('tr');
        const link = canLocate && point.id
            ? `<a class="dashboard-mobile-locate-btn" href="/mobile-dashboard/locate?point_id=${encodeURIComponent(point.id)}">定位</a>` : '—';
        tr.innerHTML = `<td>${escapeHtml(point.name || '未命名段落')}</td>
            <td>${escapeHtml(formatDateTime(point[timeField] || point.created_at))}</td>
            ${canLocate ? `<td class="dashboard-mobile-locate-column">${link}</td>` : ''}`;
        tbody.appendChild(tr);
    }
}

function renderDashboardDetailRows(points, timeField) {
    const tbody = document.getElementById('dashboardDetailTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';
    if (!points || points.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="loading">暂无点位</td></tr>';
        return;
    }
    points.forEach(point => {
        tbody.appendChild(createDashboardDetailRow(point, timeField));
    });
}

function renderCurrentDashboardDetailRows(points) {
    if (embeddedViewMode) renderMobileDashboardDetailRows(points);
    else renderDashboardDetailRows(points, currentDashboardDetail.timeField);
}

function handleDashboardCrossCardClick(e) {
    const card = e.target.closest('.dashboard-cross-card');
    if (!card || !currentDashboardDetail) return;

    const dimension = card.dataset.crossDimension || '';
    const value = card.dataset.crossValue || '';
    let filtered;
    if (embeddedViewMode && card.dataset.crossAll !== undefined) {
        filtered = currentDashboardDetail.points;
    } else if (dimension === 'batch') {
        filtered = value === DASHBOARD_UNSPECIFIED_BATCH
            ? currentDashboardDetail.points.filter(point => !String(point.batch || '').trim())
            : currentDashboardDetail.points.filter(point => String(point.batch || '').trim() === value);
    } else if (dimension === 'progress') {
        filtered = currentDashboardDetail.points.filter(point => getProgressFieldValue(point) === value);
    } else {
        return;
    }

    renderCurrentDashboardDetailRows(filtered);

    const crossGrid = document.getElementById('dashboardCrossGrid');
    if (crossGrid) {
        crossGrid.querySelectorAll('.dashboard-cross-card').forEach(item => {
            if (embeddedViewMode) item.setAttribute('aria-pressed', String(item === card));
            else item.classList.toggle('selected', item === card);
        });
    }
}

function initDashboardListeners() {
    document.getElementById('dashboardPanel')?.addEventListener('click', handleDashboardCardClick);
    document.getElementById('dashboardViewMode')?.addEventListener('change', renderDashboard);
    document.getElementById('dashboardCrossGrid')?.addEventListener('click', handleDashboardCrossCardClick);
}

function handleDashboardCardClick(e) {
    const countBtn = e.target.closest('.dashboard-card-count-btn');
    if (!countBtn) return;

    const group = countBtn.dataset.group || '';
    const value = countBtn.dataset.value || '';
    const label = countBtn.dataset.label || '';
    if (!group || !value) return;

    openDashboardDetailModal(group, value, label || '点位');
}

function renderDashboard() {
    const colorGrid = document.getElementById('dashboardColorGrid');
    const urgencyGrid = document.getElementById('dashboardUrgencyGrid');
    const urgencySection = document.getElementById('dashboardUrgencySection');
    const batchGrid = document.getElementById('dashboardBatchGrid');
    const batchSection = document.getElementById('dashboardBatchSection');
    const trendGrid = document.getElementById('dashboardTrendGrid');
    const trendSection = document.getElementById('dashboardTrendSection');
    if (!colorGrid || !urgencyGrid || !batchGrid || !trendGrid || !trendSection) return;
    const view = document.getElementById('dashboardViewMode')?.value || 'default';

    // 验收模式不显示派单状态汇总；批次汇总两种模式都显示
    if (urgencySection) urgencySection.style.display = isAcceptanceMode() ? 'none' : '';
    if (batchSection) batchSection.style.display = '';
    trendSection.style.display = isAcceptanceMode() ? 'none' : '';

    const visiblePoints = getVisiblePointsForCurrentMode();
    window.AcceptanceReport?.render(isAcceptanceMode() ? visiblePoints : null, adminBatches);

    if (!visiblePoints.length) {
        colorGrid.innerHTML = '<div class="dashboard-empty">暂无点位数据</div>';
        urgencyGrid.innerHTML = '<div class="dashboard-empty">暂无点位数据</div>';
        batchGrid.innerHTML = '<div class="dashboard-empty">暂无点位数据</div>';
        trendGrid.innerHTML = isAcceptanceMode() ? '' : '<div class="dashboard-empty">暂无点位数据</div>';
        return;
    }

    const colorOrder = ['green', 'yellow', 'blue', 'temporary', 'red'];
    const urgencyOrder = ['urgent', 'important', 'minor'];
    const { now, weekStart, monthStart, elapsedMonthDays } = getDashboardDateRanges();

    const colorCounts = colorOrder.reduce((acc, color) => {
        acc[color] = 0;
        return acc;
    }, {});
    const urgencyCounts = urgencyOrder.reduce((acc, urgency) => {
        acc[urgency] = 0;
        return acc;
    }, {});

    visiblePoints.forEach(point => {
        const color = normalizeColorValue(point.color, 'blue');
        const urgency = resolveUrgencyForColor(color, point.urgency);
        if (colorCounts[color] !== undefined) {
            colorCounts[color] += 1;
        }
        if (urgencyCounts[urgency] !== undefined) {
            urgencyCounts[urgency] += 1;
        }
    });

    if (isAcceptanceMode()) {
        const acceptanceCounts = acceptanceStatusOrder.reduce((acc, status) => {
            acc[status] = 0;
            return acc;
        }, {});
        visiblePoints.forEach(point => {
            const status = normalizeAcceptanceStatus(point.acceptance_status);
            if (acceptanceCounts[status] !== undefined) {
                acceptanceCounts[status] += 1;
            }
        });

        colorGrid.innerHTML = buildDashboardSeries(acceptanceStatusOrder.map(status => {
            const label = getAcceptanceStatusLabel(status);
            const badgeClass = getAcceptanceStatusBadgeClass(status);
            return dashboardMetric(label, acceptanceCounts[status] || 0, `color-badge ${badgeClass}`, label, {
                group: 'acceptance_status',
                value: status
            });
        }), view);
    } else {
        colorGrid.innerHTML = buildDashboardSeries(colorOrder.map(color => {
            const label = colorLabels[color] || color;
            return dashboardMetric(label, colorCounts[color] || 0, `color-badge ${color}`, label, {
                group: 'color',
                value: color
            });
        }), view);

        urgencyGrid.innerHTML = buildDashboardSeries(urgencyOrder.map(urgency => {
            const label = urgencyLabels[urgency] || urgency;
            return dashboardMetric(label, urgencyCounts[urgency] || 0, `urgency-badge ${urgency}`, label, {
                group: 'urgency',
                value: urgency
            });
        }), view);
    }

    // 批次汇总（施工/验收通用）
    batchGrid.innerHTML = buildDashboardSeries(getDashboardBatchMetrics(visiblePoints), view, '暂无批次数据');

    if (isAcceptanceMode()) {
        trendGrid.innerHTML = '';
        return;
    }

    const weekCreatedPoints = sortPointsByDateField(
        visiblePoints.filter(point => isDateWithinRange(point.created_at, weekStart, now)),
        'created_at'
    );
    const weekCompletedPoints = sortPointsByDateField(
        visiblePoints.filter(point => isDateWithinRange(point.completed_at, weekStart, now)),
        'completed_at'
    );
    const monthCreatedCount = visiblePoints.filter(point => isDateWithinRange(point.created_at, monthStart, now)).length;
    const monthCompletedCount = visiblePoints.filter(point => isDateWithinRange(point.completed_at, monthStart, now)).length;

    const trendMetrics = [
        dashboardMetric('本周新增隐患点数', weekCreatedPoints.length, 'trend-range-badge', '周一至今日', {
            group: 'stat',
            value: 'week-created'
        }),
        dashboardMetric('本周新增完工点位数', weekCompletedPoints.length, 'trend-range-badge', '周一至今日', {
            group: 'stat',
            value: 'week-completed'
        }),
        dashboardMetric('本月日均新增隐患点位数', (monthCreatedCount / elapsedMonthDays).toFixed(2), 'urgency-badge important', '1号至今日'),
        dashboardMetric('本月日均完工点位数', (monthCompletedCount / elapsedMonthDays).toFixed(2), 'urgency-badge minor', '1号至今日')
    ];
    // 新增和完工可以重叠，且周计数与月日均的单位不同，不能合为一张饼图。
    trendGrid.innerHTML = view === 'bar'
        ? `<div class="dashboard-trend-charts"><h4>本周点位数（个）</h4>${buildDashboardSeries(trendMetrics.slice(0, 2), view)}
            <h4>本月日均点位数（个/天）</h4>${buildDashboardSeries(trendMetrics.slice(2), view)}</div>`
        : buildDashboardSeries(trendMetrics, 'default');
}

// 批次汇总卡片："未指定批次"用特殊 value 标记，便于下钻时区分空批次
function getDashboardBatchMetrics(visiblePoints) {
    const batchCounts = Object.create(null);
    adminBatches.forEach(batch => {
        batchCounts[batch] = 0;
    });
    let unspecifiedCount = 0;
    visiblePoints.forEach(point => {
        const batch = String(point.batch || '').trim();
        if (!batch) {
            unspecifiedCount += 1;
        } else {
            if (batchCounts[batch] === undefined) {
                batchCounts[batch] = 0;
            }
            batchCounts[batch] += 1;
        }
    });

    const metrics = [];
    adminBatches.forEach(batch => {
        metrics.push(dashboardMetric(batch, batchCounts[batch] || 0, 'batch-badge', batch, {
            group: 'batch',
            value: batch
        }));
    });
    Object.keys(batchCounts).forEach(batch => {
        if (!adminBatches.includes(batch)) {
            metrics.push(dashboardMetric(batch, batchCounts[batch] || 0, 'batch-badge', batch, {
                group: 'batch',
                value: batch
            }));
        }
    });
    if (unspecifiedCount > 0) {
        metrics.push(dashboardMetric('未指定批次', unspecifiedCount, 'batch-badge', '未指定', {
            group: 'batch',
            value: DASHBOARD_UNSPECIFIED_BATCH
        }));
    }

    return metrics;
}

function mapRowToPoint(row) {
    const normalizedRow = {};
    Object.keys(row || {}).forEach(key => {
        const trimmedKey = String(key).trim();
        normalizedRow[trimmedKey] = row[key];
        normalizedRow[trimmedKey.toLowerCase()] = row[key];
    });

    const nameValue = pickRowValue(normalizedRow, ['name', '名称', '点位名称']);
    const colorValue = pickRowValue(normalizedRow, ['color', '进度', '状态']);
    const acceptanceStatusValue = pickRowValue(normalizedRow, ['acceptance_status', 'acceptanceStatus', '验收进度', 'progress', '进度', '状态']);
    const urgencyValue = pickRowValue(normalizedRow, ['urgency', '派单状态', '紧急程度', '紧急级别', '优先级']);
    const visibleInAcceptanceValue = pickRowValue(normalizedRow, ['visible_in_acceptance', 'acceptance_visible', '在验收模式可见', '验收模式可见']);
    const regionValue = pickRowValue(normalizedRow, ['region', '地域', '地域标签']);
    const lngValue = pickRowValue(normalizedRow, ['lng', '经度', 'longitude']);
    const latValue = pickRowValue(normalizedRow, ['lat', '纬度', 'latitude']);
    const reporterValue = pickRowValue(normalizedRow, ['reporter', '上报人', '报告人']);
    const remarkValue = pickRowValue(normalizedRow, ['remark', '备注', '说明']);

    const name = String(nameValue || '').trim();
    const lngNumber = parseFloat(lngValue);
    const latNumber = parseFloat(latValue);
    const lng = Number.isFinite(lngNumber) ? lngNumber : undefined;
    const lat = Number.isFinite(latNumber) ? latNumber : undefined;

    if (!name && lng === undefined && lat === undefined) {
        return null;
    }

    const normalizedColor = isAcceptanceMode() ? 'blue' : normalizeColorValue(colorValue);
    const resolvedUrgency = resolveUrgencyForColor(normalizedColor, urgencyValue);
    const visibleInAcceptance = normalizedColor === 'green' ? true : normalizeBooleanValue(visibleInAcceptanceValue);
    const mappedPoint = {
        name: name,
        color: normalizedColor,
        urgency: resolvedUrgency,
        visible_in_acceptance: visibleInAcceptance,
        region: normalizeRegion(regionValue),
        lng: lng,
        lat: lat,
        reporter: String(reporterValue || '').trim(),
        remark: String(remarkValue || '').trim()
    };

    if (isAcceptanceMode()) {
        mappedPoint.acceptance_status = normalizeAcceptanceStatus(acceptanceStatusValue);
        mappedPoint.acceptance_workload = buildAcceptanceWorkloadFromRow(normalizedRow);
    }

    return mappedPoint;
}

async function parseExcelPoints(file) {
    if (typeof XLSX === 'undefined') {
        throw new Error('Excel解析组件未加载');
    }

    const arrayBuffer = await file.arrayBuffer();
    const workbook = XLSX.read(arrayBuffer, { type: 'array' });
    const sheetName = workbook.SheetNames[0];
    if (!sheetName) return [];
    const worksheet = workbook.Sheets[sheetName];
    const rawRows = XLSX.utils.sheet_to_json(worksheet, { defval: '' });
    return rawRows.map(mapRowToPoint).filter(Boolean);
}

async function handleImport(file) {
    try {
        if (!canModifyCurrentViewMode('create')) {
            showToast('当前角色无法在此模式导入点位', 'error');
            return;
        }

        let pointsToImport = [];
        const fileExt = getFileExtension(file.name);
        if (fileExt === 'xls' || fileExt === 'xlsx') {
            pointsToImport = await parseExcelPoints(file);
        } else {
            const text = await file.text();
            const data = JSON.parse(text);
        if (Array.isArray(data)) {
            pointsToImport = data;
        } else if (data.points && Array.isArray(data.points)) {
            pointsToImport = data.points;
        } else {
            throw new Error('无效的JSON格式');
        }

        }

        if (pointsToImport.length === 0) {
            showToast('没有可导入的点位数据', 'warning');
            return;
        }

        let result;
        try {
            result = await api.importPoints(pointsToImport);
        } catch (err) {
            if (isAcceptanceMode() || !PointRequirements.isUnmet(err)) {
                throw err;
            }
            const adminCanOverride = canAccessSystemSettings() && PointRequirements.canOverride(err);
            if (!adminCanOverride) {
                // 导入数据没有附件；非管理员不能强制跳过缺项校验。
                showToast('导入失败: ' + PointRequirements.formatError(err), 'error');
                return;
            }
            const approved = window.confirm(buildAdminRequirementConfirmMessage(
                err,
                '强制导入后，新建点位将不包含任何图片/视频附件。'
            ));
            if (!approved) {
                showToast('已取消导入', 'info');
                return;
            }
            result = await api.importPoints(pointsToImport, { forceRequirements: true });
        }

        // Build summary message
        let summary = `导入完成！\n\n`;
        summary += `成功导入: ${result.imported_count} 个\n`;
        if (result.skipped_count > 0) {
            summary += `⏭️ 跳过 (坐标重复): ${result.skipped_count} 个\n`;
        }
        if (result.errors && result.errors.length > 0) {
            summary += `导入失败: ${result.errors.length} 个\n`;
        }

        // Show summary in alert popup
        alert(summary);

        await loadPoints();
    } catch (err) {
        showToast('导入失败: ' + err.message, 'error');
    }
}

async function handleExport(format, scope = 'all') {
    try {
        const exportFormat = (format || 'json').trim().toLowerCase();
        const exportScope = scope === 'selected' ? 'selected' : 'all';
        const exportLabel = exportScope === 'selected' ? '所选' : '全部';
        const sourcePoints = getPointsForExport(exportScope);

        if (sourcePoints.length === 0) {
            showToast(exportScope === 'selected' ? '请先选择要导出的点位' : '暂无可导出的点位', 'warning');
            return;
        }

        const selectedIds = exportScope === 'selected'
            ? sourcePoints.map(point => point.id).filter(Boolean)
            : [];
        const acceptance = isAcceptanceMode();
        const scopeRegions = consoleRegions;
        const data = await api.exportPoints(selectedIds, scopeRegions);
        if (scopeRegions !== consoleRegions || acceptance !== isAcceptanceMode()) return;
        const exportRows = buildPointExportRows(data, acceptance);

        if (exportFormat === 'xlsx' || exportFormat === 'xls') {
            if (typeof XLSX === 'undefined') {
                showToast('Excel\u5bfc\u51fa\u7ec4\u4ef6\u672a\u52a0\u8f7d', 'error');
                return;
            }

            const workbook = buildPointExportWorkbook(exportRows, acceptance);

            const fileName = `${exportScope === 'selected' ? 'selected_points' : 'points'}_export_${new Date().toISOString().slice(0, 10)}.${exportFormat}`;
            XLSX.writeFile(workbook, fileName, { bookType: exportFormat });
            showToast(`导出${exportLabel}点位成功 ${data.length} 个`, 'success');
            return;
        }

        if (exportFormat !== 'json') {
            showToast('不支持的导出格式', 'error');
            return;
        }
        const blob = new Blob([JSON.stringify(exportRows, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${exportScope === 'selected' ? 'selected_points' : 'points'}_export_${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast(`导出${exportLabel}点位成功 ${data.length} 个`, 'success');
    } catch (err) {
        showToast('导出失败: ' + err.message, 'error');
    }
}

function openBatchStatusModal() {
    if (!canBatchUpdatePoints()) {
        showToast('只有管理员可以批量修改点位状态', 'error');
        return;
    }

    if (selectedPointIds.size === 0) {
        showToast('请先选择要修改的点位', 'warning');
        return;
    }

    updateBatchStatusModeUI();
    const selectedHint = document.getElementById('batchStatusSelectedHint');
    if (selectedHint) {
        selectedHint.textContent = `已选中 ${selectedPointIds.size} 个点位`;
    }
    const urgencySelect = document.getElementById('batchStatusUrgency');
    if (urgencySelect) {
        urgencySelect.value = 'minor';
    }
    const progressEnabled = document.getElementById('batchStatusProgressEnabled');
    if (progressEnabled) {
        progressEnabled.checked = false;
    }
    const urgencyEnabled = document.getElementById('batchStatusUrgencyEnabled');
    if (urgencyEnabled) {
        urgencyEnabled.checked = false;
    }
    const batchEnabled = document.getElementById('batchStatusBatchEnabled');
    if (batchEnabled) {
        batchEnabled.checked = false;
    }
    updateBatchStatusSelectDisabled();

    showModal('batchStatusModal');
}

function buildAdminRequirementConfirmMessage(error, prefix = '') {
    const base = PointRequirements.buildConfirmMessage(error);
    return prefix ? `${prefix}\n\n${base}` : base;
}

async function handleBatchStatusSubmit() {
    if (!canBatchUpdatePoints()) {
        showToast('只有管理员可以批量修改点位状态', 'error');
        return;
    }

    const ids = Array.from(selectedPointIds);
    if (ids.length === 0) {
        showToast('请先选择要修改的点位', 'warning');
        return;
    }

    const progressSelect = document.getElementById('batchStatusProgress');
    const urgencySelect = document.getElementById('batchStatusUrgency');
    const batchSelect = document.getElementById('batchStatusBatch');
    const progressEnabled = document.getElementById('batchStatusProgressEnabled')?.checked;
    const urgencyEnabled = document.getElementById('batchStatusUrgencyEnabled')?.checked;
    const batchEnabled = document.getElementById('batchStatusBatchEnabled')?.checked;
    const color = progressSelect ? progressSelect.value : '';
    const urgency = urgencySelect ? urgencySelect.value : '';
    const acceptanceMode = isAcceptanceMode();
    const statusUpdate = {};

    if (progressEnabled && acceptanceMode) {
        statusUpdate.acceptance_status = color;
    }
    if (progressEnabled && !acceptanceMode) {
        statusUpdate.color = color;
    }
    if (urgencyEnabled && !acceptanceMode) {
        statusUpdate.urgency = urgency;
    }
    if (batchEnabled) {
        statusUpdate.batch = batchSelect ? batchSelect.value : '';
    }

    if (Object.keys(statusUpdate).length === 0) {
        showToast('请至少选择一项要修改的状态或批次', 'warning');
        return;
    }

    try {
        let result;
        try {
            result = await api.batchUpdatePointStatus(ids, statusUpdate);
        } catch (err) {
            if (!PointRequirements.isUnmet(err)) {
                throw err;
            }
            if (!PointRequirements.canOverride(err)) {
                showToast('批量修改失败: ' + PointRequirements.formatError(err), 'error');
                return;
            }
            const approved = window.confirm(buildAdminRequirementConfirmMessage(
                err,
                '批量修改将跳过缺项校验，此操作仅管理员可执行。'
            ));
            if (!approved) {
                showToast('已取消批量修改', 'info');
                return;
            }
            result = await api.batchUpdatePointStatus(ids, { ...statusUpdate, force_requirements: true });
        }
        showToast(`成功修改 ${result.updated_count} 个点位`, 'success');
        hideModal('batchStatusModal');
        selectedPointIds.clear();
        await loadPoints(true);
    } catch (err) {
        showToast('批量修改失败: ' + err.message, 'error');
    }
}

async function handleBatchDelete() {
    const ids = Array.from(selectedPointIds);
    if (ids.length === 0) return;

    if (!canModifyCurrentViewMode('delete')) {
        showToast('当前角色无法在此模式删除点位', 'error');
        return;
    }

    if (currentUser && currentUser.role === 'advanced' && ids.length > 2) {
        showToast('高级用户单次最多删除2个点位', 'error');
        return;
    }

    if (!confirm(`确定要删除选中的 ${ids.length} 个点位吗？相关的图片也会被删除。`)) {
        return;
    }

    try {
        const result = await api.batchDeletePoints(ids);
        showToast(`成功删除 ${result.deleted_count} 个点位`, 'success');
        selectedPointIds.clear();
        await loadPoints(true);
    } catch (err) {
        showToast('删除失败: ' + err.message, 'error');
    }
}

// =============== Users Management ===============

function updateUserRegionCount(group) {
    const count = group.querySelector('.user-region-count');
    if (count) count.textContent = `已选 ${group.querySelectorAll('input[type="checkbox"]:checked').length}`;
}

function renderUserRegionCheckboxes(selectedRegions = [DEFAULT_REGION], preferredDefault = DEFAULT_REGION) {
    const container = document.getElementById('userRegions');
    if (!container) return;
    const selected = new Set(normalizeUserRegions(selectedRegions, []));
    const checkbox = (name, label = name) => `<label class="region-checkbox">
        <input type="checkbox" value="${escapeHtml(name)}"${selected.has(name) ? ' checked' : ''}>
        <span>${escapeHtml(label)}</span>
    </label>`;
    const groups = window.AdminConfiguration?.getRegionGroups?.() || [];
    if (groups.length === 0) {
        const rootName = getUserRegionRootName();
        const rootChoice = selected.has(rootName) ? checkbox(rootName, `${rootName}（原有全域权限）`) : '';
        container.innerHTML = `${rootChoice}<div class="region-checkbox-grid">${REGION_OPTIONS.map(name => checkbox(name)).join('')}</div>`;
    } else {
        container.innerHTML = groups.map(({ parent, children, isRoot }) => {
            // 内置“永州市”授权是全域权限，不作为新增选项；编辑时保留已有授权。
            const parentChoice = isRoot && !selected.has(parent.name) ? '' : checkbox(
                parent.name, isRoot ? `${parent.name}（原有全域权限）` : `授权一级：${parent.name}`
            );
            if (!children.length && !isRoot) return `<div class="user-region-group user-region-leaf">${parentChoice}</div>`;
            const open = isRoot || selected.has(parent.name) || children.some(child => selected.has(child.name));
            return `<details class="user-region-group"${open ? ' open' : ''}>
                <summary><strong>${escapeHtml(parent.name)}</strong><span class="user-region-count"></span></summary>
                <div class="user-region-group-body">
                    ${parentChoice}
                    ${children.length ? `<div class="user-region-children region-checkbox-grid">${children.map(child => checkbox(child.name)).join('')}</div>` : '<p class="hint">暂无二级标签</p>'}
                </div>
            </details>`;
        }).join('');
        container.querySelectorAll('details.user-region-group').forEach(updateUserRegionCount);
    }
    updateDefaultRegionOptions([...selected], preferredDefault);
}

function updateDefaultRegionOptions(selectedRegions, preferredDefault = DEFAULT_REGION) {
    const select = document.getElementById('userDefaultRegion');
    if (!select) return;
    const regions = normalizeUserRegions(selectedRegions, []);
    const selectedDefault = normalizeDefaultRegion(preferredDefault, regions);
    select.innerHTML = regions.map(region => `<option value="${escapeHtml(region)}">${escapeHtml(region)}</option>`).join('');
    select.value = selectedDefault || '';
}

function getSelectedUserRegions() {
    const container = document.getElementById('userRegions');
    if (!container) return [DEFAULT_REGION];
    return normalizeUserRegions(
        Array.from(container.querySelectorAll('input[type="checkbox"]:checked')).map(input => input.value),
        []
    );
}

async function loadUsers() {
    if (!canAccessSystemSettings()) return;
    const isCurrent = startConsoleLoad('users');
    const tbody = document.getElementById('usersTableBody');
    tbody.innerHTML = '<tr><td colspan="7" class="loading">加载中...</td></tr>';

    try {
        const users = await api.getUsers(consoleRegions);
        if (!isCurrent()) return;
        tbody.innerHTML = '';

        if (users.length === 0) {
            const message = consoleRegions.length ? '所选地域暂无用户' : '暂无用户';
            tbody.innerHTML = `<tr><td colspan="7" class="loading">${message}</td></tr>`;
            return;
        }

        users.forEach(user => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${escapeHtml(user.id)}</td>
                <td>${escapeHtml(user.username)}</td>
                <td><span class="role-badge ${escapeHtml(user.role)}">${escapeHtml(roleLabels[user.role] || user.role)}</span></td>
                <td>${escapeHtml((user.regions || []).join('、'))}</td>
                <td>${escapeHtml(formatDateTime(user.created_at))}</td>
                <td>${escapeHtml(formatDateTime(user.last_login_at))}</td>
                <td>
                    <div class="table-actions">
                        <button class="btn-sm btn-edit" data-user-id="${escapeHtml(user.id)}">编辑</button>
                        ${user.id !== currentUser.id ?
                        `<button class="btn-sm btn-delete" data-user-id="${escapeHtml(user.id)}">删除</button>` :
                        ''}
                    </div>
                </td>
            `;
            tbody.appendChild(tr);
        });
    } catch (err) {
        if (!isCurrent()) return;
        showToast('加载用户列表失败: ' + err.message, 'error');
        tbody.innerHTML = '<tr><td colspan="7" class="loading">加载失败</td></tr>';
    }
}

function openAddUserModal() {
    if (!canAccessSystemSettings()) return;
    document.getElementById('userModalTitle').textContent = '新增用户';
    document.getElementById('userId').value = '';
    document.getElementById('userForm').reset();
    setBuiltinUserFields(false);
    document.getElementById('userPassword').required = true;
    document.getElementById('passwordHint').style.display = 'none';
    renderUserRegionCheckboxes([normalizeRegion(DEFAULT_REGION, REGION_OPTIONS[0] || '')]);
    showModal('userModal');
}

async function editUser(userId) {
    if (!canAccessSystemSettings()) return;
    try {
        const users = await api.getUsers();
        const user = users.find(u => u.id === userId);

        if (!user) {
            showToast('用户不存在', 'error');
            return;
        }

        document.getElementById('userModalTitle').textContent = '编辑用户';
        document.getElementById('userId').value = userId;
        document.getElementById('userUsername').value = user.username;
        document.getElementById('userPassword').value = '';
        document.getElementById('userPassword').required = false;
        document.getElementById('passwordHint').style.display = 'block';
        setBuiltinUserFields(user.username === 'admin');
        document.getElementById('userRole').value = user.role;
        renderUserRegionCheckboxes(user.regions || [DEFAULT_REGION], user.default_region || DEFAULT_REGION);

        showModal('userModal');
    } catch (err) {
        showToast('获取用户信息失败: ' + err.message, 'error');
    }
}

async function deleteUser(userId) {
    if (!canAccessSystemSettings()) return;
    if (!confirm('确定要删除这个用户吗？')) return;

    try {
        await api.deleteUser(userId);
        showToast('用户已删除', 'success');
        await loadUsers();
    } catch (err) {
        showToast('删除失败: ' + err.message, 'error');
    }
}

function setBuiltinUserFields(builtin) {
    document.getElementById('userUsername').readOnly = builtin;
    const select = document.getElementById('userRole');
    select.disabled = builtin;
    const option = select.querySelector('option[value="admin"]');
    if (option) option.hidden = !builtin;
    if (!builtin && select.value === 'admin') select.value = 'normal';
}

async function handleUserSubmit() {
    if (!canAccessSystemSettings()) return;
    const userId = document.getElementById('userId').value;
    const data = {
        username: document.getElementById('userUsername').value,
        role: document.getElementById('userRole').value
    };
    const regions = getSelectedUserRegions();
    if (regions.length === 0) {
        showToast('请至少选择一个地域标签', 'error');
        return;
    }
    data.regions = regions;
    data.default_region = normalizeDefaultRegion(document.getElementById('userDefaultRegion').value, regions);

    const password = document.getElementById('userPassword').value;
    if (password) {
        data.password = password;
    }

    try {
        if (userId) {
            await api.updateUser(userId, data);
            showToast('用户已更新', 'success');
        } else {
            if (!password) {
                showToast('请输入密码', 'error');
                return;
            }
            data.password = password;
            await api.createUser(data);
            showToast('用户已创建', 'success');
        }

        hideModal('userModal');
        await loadUsers();
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// =============== Logs ===============

const LOGS_PAGE_SIZE = 20;
let currentLogPage = 1;
let totalLogPages = 0;

async function loadLogs(page = 1) {
    if (!canManageConsoleOperations()) return;
    const isCurrent = startConsoleLoad('logs');
    const requestedPage = Number(page) || 1;
    currentLogPage = requestedPage;
    const tbody = document.getElementById('logsTableBody');
    tbody.innerHTML = '<tr><td colspan="4" class="loading">加载中...</td></tr>';

    const typeFilter = document.getElementById('logTypeFilter');
    const type = typeFilter ? typeFilter.value : '';
    const searchInput = document.getElementById('logSearchInput');
    const search = searchInput ? searchInput.value.trim() : '';

    try {
        const data = await api.getLogs(requestedPage, LOGS_PAGE_SIZE, type, search, consoleRegions);
        if (!isCurrent()) return;
        totalLogPages = Number(data.pages) || 0;

        // If the requested page is out of range (e.g., after filtering), jump back.
        if (totalLogPages > 0 && requestedPage > totalLogPages) {
            currentLogPage = totalLogPages;
            return loadLogs(currentLogPage);
        }

        tbody.innerHTML = '';

        if (!data.logs || data.logs.length === 0) {
            const emptyText = type === 'settings_update' && consoleRegions.length
                ? '系统设置日志没有地域归属，请恢复全部地域后查看。'
                : search ? '没有匹配的日志' : '暂无日志';
            tbody.innerHTML = `<tr><td colspan="4" class="loading">${emptyText}</td></tr>`;
            renderPagination('logsPagination', currentLogPage, totalLogPages, 'logs');
            return;
        }

        data.logs.forEach(log => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${new Date(log.created_at).toLocaleString('zh-CN')}</td>
                <td><span class="log-type ${escapeHtml(log.type)}">${escapeHtml(logTypeLabels[log.type] || log.type)}</span></td>
                <td>${escapeHtml(log.username)}</td>
                <td${log.type === 'settings_update' ? ' class="settings-log-details"' : ''}>${escapeHtml(log.summary ?? formatLogDetails(log.details))}</td>
            `;
            tbody.appendChild(tr);
        });

        currentLogPage = Number(data.page) || requestedPage;
        renderPagination('logsPagination', currentLogPage, totalLogPages, 'logs');
    } catch (err) {
        if (!isCurrent()) return;
        showToast('加载日志失败: ' + err.message, 'error');
        tbody.innerHTML = '<tr><td colspan="4" class="loading">加载失败</td></tr>';
    }
}

function cleanIp(ip) {
    if (!ip) return '';
    const raw = String(ip).split(',')[0].trim();
    return raw.replace(/^::ffff:/i, '');
}

// 验收工作量字段 key → 中文标签（来自 acceptance-workload.js）
let acceptanceWorkloadLabelMap = null;
function getAcceptanceWorkloadLabelMap() {
    if (acceptanceWorkloadLabelMap) {
        return acceptanceWorkloadLabelMap;
    }
    const map = {};
    const config = window.AcceptanceWorkloadConfig;
    if (config && Array.isArray(config.fields)) {
        config.fields.forEach(field => {
            if (field && field.key) {
                map[field.key] = field.label || field.key;
            }
        });
    }
    acceptanceWorkloadLabelMap = map;
    return map;
}

// 验收工作量变更：只列出发生变化的字段及其具体数值
function formatAcceptanceWorkloadChange(from, to) {
    const fromMap = from && typeof from === 'object' ? from : {};
    const toMap = to && typeof to === 'object' ? to : {};
    const labels = getAcceptanceWorkloadLabelMap();
    const keys = new Set([...Object.keys(fromMap), ...Object.keys(toMap)]);
    const parts = [];
    keys.forEach(key => {
        const fromValue = fromMap[key] ?? 0;
        const toValue = toMap[key] ?? 0;
        if (fromValue === toValue) return;
        parts.push(`${labels[key] || key}: ${fromValue} → ${toValue}`);
    });
    return parts.length ? parts.join('; ') : '无变化';
}

function formatLogDetails(details) {
    if (!details || Object.keys(details).length === 0) return '-';

    const parts = [];
    if (details.region) parts.push(`地域: ${details.region}`);
    else if (Array.isArray(details.region_breakdown) && details.region_breakdown.length) {
        parts.push(`地域: ${details.region_breakdown.map(summary => summary.region).join('、')}`);
    }

    // Point name
    if (details.point_name) parts.push(`点位: ${details.point_name}`);

    // Coordinates
    if (details.lng !== undefined && details.lat !== undefined) {
        parts.push(`经纬度: ${details.lng.toFixed(6)}, ${details.lat.toFixed(6)}`);
    }

    // Color/Progress
    if (details.color) {
        const colorMap = { green: '已完工', yellow: '待割接', blue: '待施工', temporary: '临时处理', red: '无法完工' };
        parts.push(`进度: ${colorMap[details.color] || details.color}`);
    }

    if (details.urgency) {
        const urgencyMap = { urgent: '建设派单', important: '维护派单', minor: '待派单', none: '待派单', deferred: '待派单', temporary: '待派单' };
        parts.push(`派单状态: ${urgencyMap[details.urgency] || details.urgency}`);
    }

    if (details.acceptance_status) {
        const acceptanceStatusMap = { pending_acceptance: '待验收', rectification_required: '验收需整改', accepted: '验收通过' };
        parts.push(`验收进度: ${acceptanceStatusMap[details.acceptance_status] || details.acceptance_status}`);
    }

    // Media info
    if (details.media_type) parts.push(`类型: ${details.media_type}`);
    if (details.media_stage) {
        const stageLabels = { before: '整改前', after: '整改后', acceptance: '验收', rectification: '遗留问题整改' };
        parts.push(`阶段: ${stageLabels[details.media_stage] || details.media_stage}`);
    }
    if (details.media_count !== undefined) parts.push(`媒体数: ${details.media_count}`);

    // Changes for update operations
    if (details.changes && Object.keys(details.changes).length > 0) {
        const changeTexts = [];
        const fieldNames = { name: '名称', color: '进度', urgency: '派单状态', region: '地域', lng: '经度', lat: '纬度', acceptance_status: '验收状态', acceptance_issue: '验收问题', batch: '批次', acceptance_workload: '验收工作量', construction_materials: '施工材料', workload_reviewed_normal: '施工费已标记正常' };
        const colorMap = { green: '已完工', yellow: '待割接', blue: '待施工', temporary: '临时处理', red: '无法完工' };
        const urgencyMap = { urgent: '建设派单', important: '维护派单', minor: '待派单', none: '待派单', deferred: '待派单', temporary: '待派单' };
        const acceptanceStatusMap = { pending_acceptance: '待验收', rectification_required: '验收需整改', accepted: '验收通过' };

        for (const [field, change] of Object.entries(details.changes)) {
            let fromVal = change.from;
            let toVal = change.to;

            // 验收工作量：展开成"字段: 旧值 → 新值"的具体数值明细
            if (field === 'acceptance_workload') {
                changeTexts.push(`${fieldNames[field]}: ${formatAcceptanceWorkloadChange(fromVal, toVal)}`);
                continue;
            }
            if (field === 'construction_materials') {
                const entries = (window.ConstructionMaterialConfig?.fields || []).flatMap(({ key, label }) => {
                    const before = fromVal?.[key] ?? '未填写';
                    const after = toVal?.[key] ?? '未填写';
                    return before === after ? [] : [`${label}: ${before} → ${after}`];
                });
                changeTexts.push(`${fieldNames[field]}: ${entries.join('; ') || '无变化'}`);
                continue;
            }

            if (field === 'color') {
                fromVal = colorMap[fromVal] || fromVal;
                toVal = colorMap[toVal] || toVal;
            } else if (field === 'urgency') {
                fromVal = urgencyMap[fromVal] || fromVal;
                toVal = urgencyMap[toVal] || toVal;
            } else if (field === 'acceptance_status') {
                fromVal = acceptanceStatusMap[fromVal] || fromVal;
                toVal = acceptanceStatusMap[toVal] || toVal;
            } else if (field === 'workload_reviewed_normal') {
                fromVal = fromVal ? '是' : '否';
                toVal = toVal ? '是' : '否';
            } else if (field === 'lng' || field === 'lat') {
                fromVal = typeof fromVal === 'number' ? fromVal.toFixed(6) : fromVal;
                toVal = typeof toVal === 'number' ? toVal.toFixed(6) : toVal;
            }

            changeTexts.push(`${fieldNames[field] || field}: ${fromVal} -> ${toVal}`);
        }
        parts.push(`修改: ${changeTexts.join('; ')}`);
    }

    // Batch operations
    if (details.from_batch) parts.push(`批次迁移: ${details.from_batch} → ${details.to_batch || '未指定'}`);
    if (details.imported_count !== undefined) parts.push(`导入: ${details.imported_count}`);
    if (details.deleted_count !== undefined) parts.push(`删除: ${details.deleted_count}`);
    if (details.updated_count !== undefined) parts.push(`修改: ${details.updated_count}`);
    if (details.error_count !== undefined && details.error_count > 0) parts.push(`失败: ${details.error_count}`);

    // IP address
    if (details.ip) parts.push(`IP: ${cleanIp(details.ip)}`);

    // 登录设备操作系统与浏览器/客户端版本（移动端 App 登录显示客户端版本代替浏览器）
    if (details.os) parts.push(`系统: ${details.os}`);
    if (details.client_version) {
        parts.push(`客户端: ${details.client_version}`);
    } else if (details.browser) {
        parts.push(`浏览器: ${details.browser}`);
    }

    return parts.length > 0 ? parts.join(', ') : '-';
}

function renderPagination(containerId, currentPage, totalPages, target) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const safeCurrent = Number(currentPage) || 1;
    const safeTotal = Number(totalPages) || 0;
    if (safeTotal <= 1) {
        container.innerHTML = '';
        return;
    }

    const prevPage = Math.max(1, safeCurrent - 1);
    const nextPage = Math.min(safeTotal, safeCurrent + 1);
    const prevDisabled = safeCurrent <= 1 ? 'disabled' : '';
    const nextDisabled = safeCurrent >= safeTotal ? 'disabled' : '';
    const prevLabel = '上一页';
    const nextLabel = '下一页';
    const pagePrefix = '第';
    const pageSuffix = '页';

    container.innerHTML = `
        <button class="page-btn" data-target="${target}" data-page="${prevPage}" ${prevDisabled}>${prevLabel}</button>
        <span class="page-info">${pagePrefix}${safeCurrent} / ${safeTotal} ${pageSuffix}</span>
        <button class="page-btn" data-target="${target}" data-page="${nextPage}" ${nextDisabled}>${nextLabel}</button>
    `;
}

function handlePaginationClick(e) {
    const btn = e.target.closest('.page-btn');
    if (!btn || btn.disabled) return;
    const page = Number(btn.dataset.page);
    const target = btn.dataset.target;
    if (!page || !target) return;

    if (target === 'logs') {
        if (totalLogPages > 0) {
            const safePage = Math.min(Math.max(1, page), totalLogPages);
            if (safePage === currentLogPage) return;
            loadLogs(safePage);
            return;
        }
        loadLogs(page);
    } else if (target === 'points') {
        changePointsPage(page);
    }
}

// =============== Helpers ===============

function showModal(id) {
    document.getElementById(id).classList.add('active');
    if (id === 'userModal') document.getElementById('userForm').scrollTop = 0;
}

function hideModal(id) {
    document.getElementById(id).classList.remove('active');
}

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
