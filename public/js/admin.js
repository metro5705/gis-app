// Admin Console - Main Script
let currentUser = null;
let selectedPointIds = new Set();
let selectedRecycleBinIds = new Set();
let pendingExportScope = 'all';

// Role labels
const roleLabels = {
    normal: '普通用户',
    advanced: '高级用户',
    admin: '管理员'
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
const POINTS_FILTER_DEFAULTS = { color: '', urgency: '', keyword: '' };
const REGION_OPTIONS = ['冷水滩', '祁阳', '零陵', '东安', '双牌', '道县', '宁远', '新田', '蓝山', '江永', '江华'];
const DEFAULT_REGION = '宁远';
let pointsState = {
    allPoints: [],
    filteredPoints: [],
    currentPage: 1,
    pageSize: POINTS_PAGE_SIZE,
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

    const urgencyGroup = document.getElementById('batchStatusUrgencyGroup');
    if (urgencyGroup) {
        urgencyGroup.style.display = isAcceptanceMode() ? 'none' : '';
    }
}

function updateBatchStatusSelectDisabled() {
    const progressEnabled = document.getElementById('batchStatusProgressEnabled')?.checked;
    const urgencyEnabled = document.getElementById('batchStatusUrgencyEnabled')?.checked;
    const progressSelect = document.getElementById('batchStatusProgress');
    const urgencySelect = document.getElementById('batchStatusUrgency');

    if (progressSelect) {
        progressSelect.disabled = !progressEnabled;
    }
    if (urgencySelect) {
        urgencySelect.disabled = !urgencyEnabled;
    }
}

function applyPointsFilterMode() {
    renderPointsColorFilterOptions();

    const urgencyFilter = document.getElementById('pointsUrgencyFilter');
    const urgencyLabel = urgencyFilter ? urgencyFilter.closest('.filter-label') : null;
    if (urgencyLabel) {
        urgencyLabel.style.display = isAcceptanceMode() ? 'none' : '';
    }

    const searchInput = document.getElementById('pointsSearchInput');
    if (searchInput) {
        searchInput.placeholder = isAcceptanceMode()
            ? '搜索名称/验收进度/上报人/备注'
            : '搜索名称/进度/派单状态/上报人/备注';
    }
}

function getCurrentViewMode() {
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

function canUseAcceptanceMode() {
    return !!currentUser && (currentUser.role === 'admin' || currentUser.role === 'advanced');
}

function canModifyCurrentViewMode() {
    if (!currentUser) return false;
    if (isAcceptanceMode()) {
        return currentUser.role === 'admin';
    }
    return currentUser.role === 'admin' || currentUser.role === 'advanced';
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

function normalizeUserRegions(value, fallback = [DEFAULT_REGION]) {
    const rawValues = Array.isArray(value) ? value : [value];
    const normalized = [];
    rawValues.forEach(item => {
        const region = normalizeRegion(item, '');
        if (region && !normalized.includes(region)) {
            normalized.push(region);
        }
    });
    return normalized.length > 0 ? normalized : fallback.slice();
}

function normalizeDefaultRegion(value, regions) {
    const normalizedRegions = normalizeUserRegions(regions);
    const defaultRegion = normalizeRegion(value, '');
    return defaultRegion && normalizedRegions.includes(defaultRegion)
        ? defaultRegion
        : normalizedRegions[0];
}

function normalizeAcceptanceVisibility(point) {
    if (!point) return false;
    return normalizeBooleanValue(point.visible_in_acceptance);
}

function getPointsTableColspan() {
    return 11;
}

function applyPointsTableMode() {
    const table = document.getElementById('pointsTable');
    if (!table) return;
    table.dataset.viewMode = getCurrentViewMode();
}

function updateModeToggle() {
    const modeToggleBtn = document.getElementById('modeToggleBtn');
    if (!modeToggleBtn) return;

    const canToggleMode = canUseAcceptanceMode();
    modeToggleBtn.style.display = canToggleMode ? 'inline-flex' : 'none';
    modeToggleBtn.textContent = isAcceptanceMode() ? '验收模式' : '施工模式';
}

function updateAdminOnlyPointActions() {
    const batchStatusBtn = document.getElementById('batchStatusBtn');
    const importBtn = document.getElementById('importBtn');
    if (batchStatusBtn) {
        batchStatusBtn.hidden = !currentUser || currentUser.role !== 'admin';
    }
    if (importBtn) {
        importBtn.disabled = !canModifyCurrentViewMode();
        importBtn.title = canModifyCurrentViewMode() ? '' : '验收模式仅管理员可以导入点位';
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
    pointsState.currentPage = 1;
    const colorFilter = document.getElementById('pointsColorFilter');
    const urgencyFilter = document.getElementById('pointsUrgencyFilter');
    const searchInput = document.getElementById('pointsSearchInput');
    if (colorFilter) colorFilter.value = '';
    if (urgencyFilter) urgencyFilter.value = '';
    if (searchInput) searchInput.value = '';

    applyViewModeUI();
    updateSelectedCount();
    updateBatchDeleteState();
    await loadPoints(true);
    showToast(`已切换到${isAcceptanceMode() ? '验收模式' : '施工模式'}`, 'success');
}

function syncThemeFromStorage() {
    const savedTheme = localStorage.getItem('theme') === 'dark' ? 'dark' : 'light';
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
    applyViewModeUI();
    await checkAuth();
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'advanced')) return;
    initEventListeners();
    await switchTab('dashboard');
});

// Check authentication and authorization
async function checkAuth() {
    if (!api.token) {
        window.location.href = '/';
        return;
    }

    try {
        const data = await api.getCurrentUser();
        currentUser = data.user;

        // Advanced and Admin users can access console
        if (currentUser.role !== 'admin' && currentUser.role !== 'advanced') {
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
        document.getElementById('userRoleBadge').textContent = roleLabels[currentUser.role];
        document.getElementById('userRoleBadge').className = `user-role ${currentUser.role}`;
        applyViewModeUI();

        // Role-based tab visibility
        const usersTabBtn = document.getElementById('usersTabBtn');
        const logsTabBtn = document.getElementById('logsTabBtn');
        const recycleBinTabBtn = document.getElementById('recycleBinTabBtn');
        const settingsTabBtn = document.getElementById('settingsTabBtn');
        const dashboardTabBtn = document.getElementById('dashboardTabBtn');
        const dashboardPanel = document.getElementById('dashboardPanel');

        const canAccessDashboard = currentUser.role === 'admin' || currentUser.role === 'advanced';
        if (recycleBinTabBtn) recycleBinTabBtn.hidden = currentUser.role !== 'admin';
        if (currentUser.role !== 'admin') {
            if (usersTabBtn) usersTabBtn.style.display = 'none';
            if (logsTabBtn) logsTabBtn.style.display = 'none';
            if (recycleBinTabBtn) recycleBinTabBtn.style.display = 'none';
            if (settingsTabBtn) settingsTabBtn.style.display = 'none';
        }
        if (dashboardTabBtn) dashboardTabBtn.style.display = canAccessDashboard ? 'inline-flex' : 'none';
        if (dashboardPanel) dashboardPanel.style.display = canAccessDashboard ? '' : 'none';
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
    const pointsSearchInput = document.getElementById('pointsSearchInput');
    if (pointsSearchInput) {
        pointsSearchInput.addEventListener('input', handlePointsSearchInput);
    }

    const pointsPagination = document.getElementById('pointsPagination');
    if (pointsPagination) {
        pointsPagination.addEventListener('click', handlePaginationClick);
    }

    const dashboardPanel = document.getElementById('dashboardPanel');
    if (dashboardPanel) {
        dashboardPanel.addEventListener('click', handleDashboardCardClick);
    }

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
        userRegions.addEventListener('change', () => {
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

    // Log filter
    const logTypeFilter = document.getElementById('logTypeFilter');
    if (logTypeFilter) {
        logTypeFilter.addEventListener('change', () => loadLogs(1));
    }

    const logsPagination = document.getElementById('logsPagination');
    if (logsPagination) {
        logsPagination.addEventListener('click', handlePaginationClick);
    }

    const refreshRecycleBinBtn = document.getElementById('refreshRecycleBinBtn');
    if (refreshRecycleBinBtn) {
        refreshRecycleBinBtn.addEventListener('click', loadRecycleBin);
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

// Switch tab
async function switchTab(tabId) {
    if (tabId === 'dashboard' && (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'advanced'))) {
        tabId = 'points';
    }
    if (tabId === 'settings' && (!currentUser || currentUser.role !== 'admin')) {
        tabId = 'points';
    }
    if (tabId === 'recycleBin' && (!currentUser || currentUser.role !== 'admin')) {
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
    applyPointsTableMode();

    if (tabId === 'dashboard') {
        await loadPoints(true);
        renderDashboard();
    } else if (tabId === 'points') {
        await loadPoints();
    } else if (tabId === 'users') {
        loadUsers();
    } else if (tabId === 'logs') {
        loadLogs(1);
    } else if (tabId === 'recycleBin') {
        loadRecycleBin();
    } else if (tabId === 'settings') {
        if (window.SettingsPanel) {
            await window.SettingsPanel.load();
        }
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
    if (!currentUser || currentUser.role !== 'admin') return;
    const tbody = document.getElementById('recycleBinTableBody');
    if (!tbody) return;
    selectedRecycleBinIds.clear();
    tbody.innerHTML = '<tr><td colspan="7" class="loading">加载中...</td></tr>';
    updateRecycleBinSelectionState();

    try {
        const data = await api.getRecycleBinItems();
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
                    <td>${escapeHtml(item.point_name || '-')}</td>
                    <td>${escapeHtml(item.deleted_by_username || '未知用户')}</td>
                    <td>${escapeHtml(formatDateTime(item.deleted_at))}</td>
                    <td class="table-actions">
                        <button class="btn-sm btn-restore recycle-restore-btn" data-recycle-id="${escapeHtml(item.id)}">还原</button>
                        <button class="btn-sm btn-delete recycle-delete-btn" data-recycle-id="${escapeHtml(item.id)}">永久删除</button>
                    </td>
                </tr>
            `;
        }).join('');
        updateRecycleBinSelectionState();
    } catch (err) {
        tbody.innerHTML = '<tr><td colspan="7" class="loading">加载失败</td></tr>';
        updateRecycleBinSelectionState();
        showToast('加载回收站失败: ' + err.message, 'error');
    }
}

async function handleBatchDeleteRecycleBinItems() {
    if (!currentUser || currentUser.role !== 'admin') return;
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
    if (!button || !currentUser || currentUser.role !== 'admin') return;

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
    const remark = String(point.remark || '');

    return name.toLowerCase().includes(lowerQuery)
        || reporter.toLowerCase().includes(lowerQuery)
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

async function loadPoints(forceReload = false) {
    const tbody = document.getElementById('pointsTableBody');
    if (tbody) {
        tbody.innerHTML = `<tr><td colspan="${getPointsTableColspan()}" class="loading">加载中...</td></tr>`;
    }

    try {
        const data = await api.getPoints();
        const normalizedPoints = Array.isArray(data) ? data.map(point => {
            const color = normalizeColorValue(point.color, 'blue');
            const urgency = resolveUrgencyForColor(color, point.urgency);
            const acceptanceStatus = normalizeAcceptanceStatus(point.acceptance_status);
            const visibleInAcceptance = normalizeBooleanValue(point.visible_in_acceptance);
            return {
                ...point,
                color,
                urgency,
                acceptance_status: acceptanceStatus,
                visible_in_acceptance: visibleInAcceptance
            };
        }) : [];
        pointsState.allPoints = normalizedPoints;
        pruneSelectedPointIds(pointsState.allPoints);

        if (forceReload) {
            pointsState.filters = { ...POINTS_FILTER_DEFAULTS };
            pointsState.currentPage = 1;
            const colorFilter = document.getElementById('pointsColorFilter');
            const urgencyFilter = document.getElementById('pointsUrgencyFilter');
            const searchInput = document.getElementById('pointsSearchInput');
            if (colorFilter) colorFilter.value = '';
            if (urgencyFilter) urgencyFilter.value = '';
            if (searchInput) searchInput.value = '';
        }

        applyPointsFilters({ resetPage: forceReload });
        renderPointsTable();
        if (isDashboardActive()) {
            renderDashboard();
        }
    } catch (err) {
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
    const { color, urgency, keyword } = pointsState.filters;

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
        if (!matchesPointSearch(point, keyword)) {
            return false;
        }
        return true;
    });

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

function handlePointsFilterChange() {
    const colorFilter = document.getElementById('pointsColorFilter');
    const urgencyFilter = document.getElementById('pointsUrgencyFilter');
    const searchInput = document.getElementById('pointsSearchInput');
    pointsState.filters = {
        color: isAcceptanceMode()
            ? normalizeAcceptanceStatus(colorFilter ? colorFilter.value : '', '')
            : normalizeColorValue(colorFilter ? colorFilter.value : '', ''),
        urgency: isAcceptanceMode()
            ? ''
            : normalizeUrgencyValue(urgencyFilter ? urgencyFilter.value : '', ''),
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
        const acceptanceCheckboxDisabled = isAcceptanceMode() || !currentUser || currentUser.role !== 'admin';
        const urgencyContent = isAcceptanceMode()
            ? '<span class="muted-text">-</span>'
            : `<span class="urgency-badge ${escapeHtml(urgencyValue)}">${escapeHtml(urgencyLabel)}</span>`;
        const regionAction = currentUser && currentUser.role === 'admin'
            ? `<button class="btn-sm btn-region edit-point-region-btn" data-point-id="${escapeHtml(point.id)}">地域</button>`
            : '';

        tr.innerHTML = `
            <td class="selection-cell"><input type="checkbox" class="point-checkbox" data-point-id="${escapeHtml(point.id)}" ${isChecked}></td>
            <td class="acceptance-visible-cell"><input type="checkbox" class="acceptance-visible-checkbox" data-point-id="${escapeHtml(point.id)}" ${acceptanceVisibleChecked} ${acceptanceCheckboxDisabled ? 'disabled' : ''}></td>
            <td>${escapeHtml(point.name)}</td>
            <td><span class="color-badge ${escapeHtml(progressBadgeClass)}">${escapeHtml(progressLabel)}</span></td>
            <td class="urgency-cell">${urgencyContent}</td>
            <td>${formatCoord(point.lng)}</td>
            <td>${formatCoord(point.lat)}</td>
            <td>${escapeHtml(point.creator_name || '未知')}</td>
            <td>${escapeHtml(formatDateTime(point.created_at))}</td>
            <td>${escapeHtml(formatDateTime(point.completed_at))}</td>
            <td class="table-actions">
                ${regionAction}
                <button class="btn-sm btn-edit jump-to-point-btn" data-point-id="${escapeHtml(point.id)}">定位</button>
            </td>
        `;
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
    const timeValue = timeField === 'completed_at' ? point.completed_at : point.created_at;
    const urgencyContent = isAcceptanceMode()
        ? '<span class="muted-text">-</span>'
        : `<span class="urgency-badge ${escapeHtml(urgencyValue)}">${escapeHtml(urgencyLabel)}</span>`;

    tr.innerHTML = `
        <td class="detail-name-cell">${escapeHtml(point.name)}</td>
        <td class="detail-progress-cell"><span class="color-badge ${escapeHtml(progressBadgeClass)}">${escapeHtml(progressLabel)}</span></td>
        <td class="detail-urgency-cell urgency-cell">${urgencyContent}</td>
        <td class="detail-lng-cell">${formatCoord(point.lng)}</td>
        <td class="detail-lat-cell">${formatCoord(point.lat)}</td>
        <td class="detail-creator-cell">${escapeHtml(point.creator_name || '未知')}</td>
        <td class="detail-time-cell">${escapeHtml(formatDateTime(timeValue))}</td>
        <td class="detail-action-cell table-actions">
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
    if (!pointId || !isConstructionMode() || !currentUser || currentUser.role !== 'admin') return;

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

function renderPointRegionOptions(selectedRegion = DEFAULT_REGION) {
    const select = document.getElementById('pointRegionSelect');
    if (!select) return;
    const normalizedRegion = normalizeRegion(selectedRegion);
    select.innerHTML = REGION_OPTIONS.map(region => `<option value="${escapeHtml(region)}">${escapeHtml(region)}</option>`).join('');
    select.value = normalizedRegion;
}

function openPointRegionModal(pointId) {
    if (!currentUser || currentUser.role !== 'admin') {
        showToast('只有管理员可以修改点位地域', 'error');
        return;
    }

    const point = pointsState.allPoints.find(item => String(item.id) === String(pointId));
    if (!point) {
        showToast('点位不存在', 'error');
        return;
    }

    document.getElementById('pointRegionPointId').value = point.id;
    renderPointRegionOptions(point.region || DEFAULT_REGION);
    showModal('pointRegionModal');
}

async function handlePointRegionSubmit() {
    if (!currentUser || currentUser.role !== 'admin') {
        showToast('只有管理员可以修改点位地域', 'error');
        return;
    }

    const pointId = document.getElementById('pointRegionPointId').value;
    const region = normalizeRegion(document.getElementById('pointRegionSelect').value);
    if (!pointId) return;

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
        batchDeleteBtn.disabled = !hasSelectedPoints || !canModifyCurrentViewMode();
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

function buildPointExportRows(points) {
    return points.map(point => {
        if (isAcceptanceMode()) {
            const row = {
                '名称': point.name || '',
                '进度': point.progress || getAcceptanceStatusLabel(point.acceptance_status),
                '经度': point.lng,
                '纬度': point.lat,
                '上报人': point.reporter || '',
                '备注': point.remark || '',
                '完工时间': formatDateTime(point.completed_at)
            };
            copyExportColumns(row, point, ACCEPTANCE_MEDIA_EXPORT_KEYS);
            const excludedKeys = new Set([
                'name',
                'progress',
                'lng',
                'lat',
                'reporter',
                'remark',
                'completed_at',
                ...ACCEPTANCE_MEDIA_EXPORT_KEYS
            ]);
            appendRemainingExportColumns(row, point, excludedKeys);
            return row;
        }

        const urgencyValue = resolveUrgencyForColor(point.color, point.urgency);
        const row = {
            '名称': point.name || '',
            '进度': colorLabels[normalizeColorValue(point.color, 'blue')] || point.color || '',
            '派单状态': urgencyLabels[urgencyValue] || point.urgency || '',
            '经度': point.lng,
            '纬度': point.lat,
            '上报人': point.reporter || '',
            '备注': point.remark || '',
            '创建时间': formatDateTime(point.created_at),
            '完工时间': formatDateTime(point.completed_at)
        };
        copyExportColumns(row, point, CONSTRUCTION_MEDIA_EXPORT_KEYS);
        return row;
    });
}

function buildDashboardCard(label, count, badgeClass, badgeText, detailOptions = null) {
    const countMarkup = detailOptions && detailOptions.group && detailOptions.value
        ? `<button type="button" class="dashboard-card-count dashboard-card-count-btn" data-group="${escapeHtml(detailOptions.group)}" data-value="${escapeHtml(detailOptions.value)}" data-label="${escapeHtml(label)}">${escapeHtml(String(count))}</button>`
        : `<div class="dashboard-card-count">${escapeHtml(String(count))}</div>`;

    return `
        <div class="dashboard-card">
            <div class="dashboard-card-label">${escapeHtml(label)}</div>
            ${countMarkup}
            <div class="dashboard-card-badge">
                <span class="${escapeHtml(badgeClass)}">${escapeHtml(badgeText)}</span>
            </div>
        </div>
    `;
}

function getDashboardDetailConfig(group, value, label) {
    const pointsForMode = getVisiblePointsForCurrentMode();

    if (group === 'acceptance_status') {
        const points = pointsForMode.filter(point => normalizeAcceptanceStatus(point.acceptance_status) === value);
        return {
            title: `${label}点位明细`,
            timeHeader: '创建时间',
            timeField: 'created_at',
            points: sortPointsByDateField(points, 'created_at')
        };
    }

    if (group === 'color') {
        const timeField = value === 'green' ? 'completed_at' : 'created_at';
        const points = pointsForMode.filter(point => point.color === value);
        return {
            title: `${label}点位明细`,
            timeHeader: timeField === 'completed_at' ? '完工时间' : '创建时间',
            timeField,
            points: sortPointsByDateField(points, timeField)
        };
    }

    if (group === 'urgency') {
        const points = pointsForMode.filter(point => resolveUrgencyForColor(point.color, point.urgency) === value);
        return {
            title: `${label}点位明细`,
            timeHeader: '创建时间',
            timeField: 'created_at',
            points: sortPointsByDateField(points, 'created_at')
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
                points: sortPointsByDateField(points, 'created_at')
            };
        }

        if (value === 'week-completed') {
            const points = pointsForMode.filter(point => isDateWithinRange(point.completed_at, weekStart, now));
            return {
                title: `${label}明细`,
                timeHeader: '完工时间',
                timeField: 'completed_at',
                points: sortPointsByDateField(points, 'completed_at')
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
    if (!titleEl || !timeHeaderEl || !tbody || !table) return;

    const detailConfig = getDashboardDetailConfig(group, value, label);
    if (!detailConfig) return;

    titleEl.textContent = detailConfig.title;
    timeHeaderEl.textContent = detailConfig.timeHeader;
    table.dataset.viewMode = getCurrentViewMode();
    tbody.innerHTML = '';

    if (detailConfig.points.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="loading">暂无点位</td></tr>';
    } else {
        detailConfig.points.forEach(point => {
            tbody.appendChild(createDashboardDetailRow(point, detailConfig.timeField));
        });
    }

    showModal('dashboardDetailModal');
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
    const trendGrid = document.getElementById('dashboardTrendGrid');
    const trendSection = document.getElementById('dashboardTrendSection');
    if (!colorGrid || !urgencyGrid || !trendGrid || !trendSection) return;

    trendSection.style.display = isAcceptanceMode() ? 'none' : '';

    const visiblePoints = getVisiblePointsForCurrentMode();

    if (!visiblePoints.length) {
        colorGrid.innerHTML = '<div class="dashboard-empty">暂无点位数据</div>';
        urgencyGrid.innerHTML = '<div class="dashboard-empty">暂无点位数据</div>';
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

        colorGrid.innerHTML = acceptanceStatusOrder.map(status => {
            const label = getAcceptanceStatusLabel(status);
            const badgeClass = getAcceptanceStatusBadgeClass(status);
            return buildDashboardCard(label, acceptanceCounts[status] || 0, `color-badge ${badgeClass}`, label, {
                group: 'acceptance_status',
                value: status
            });
        }).join('');
        urgencyGrid.innerHTML = '<div class="dashboard-empty">验收模式不统计派单状态</div>';
    } else {
        colorGrid.innerHTML = colorOrder.map(color => {
            const label = colorLabels[color] || color;
            return buildDashboardCard(label, colorCounts[color] || 0, `color-badge ${color}`, label, {
                group: 'color',
                value: color
            });
        }).join('');

        urgencyGrid.innerHTML = urgencyOrder.map(urgency => {
            const label = urgencyLabels[urgency] || urgency;
            return buildDashboardCard(label, urgencyCounts[urgency] || 0, `urgency-badge ${urgency}`, label, {
                group: 'urgency',
                value: urgency
            });
        }).join('');
    }

    if (isAcceptanceMode()) {
        trendGrid.innerHTML = '';
        return;
    }

    trendGrid.innerHTML = [
        buildDashboardCard('本周新增隐患点数', weekCreatedPoints.length, 'trend-range-badge', '周一至今日', {
            group: 'stat',
            value: 'week-created'
        }),
        buildDashboardCard('本周新增完工点位数', weekCompletedPoints.length, 'trend-range-badge', '周一至今日', {
            group: 'stat',
            value: 'week-completed'
        }),
        buildDashboardCard('本月日均新增隐患点位数', (monthCreatedCount / elapsedMonthDays).toFixed(2), 'urgency-badge important', '1号至今日'),
        buildDashboardCard('本月日均完工点位数', (monthCompletedCount / elapsedMonthDays).toFixed(2), 'urgency-badge minor', '1号至今日')
    ].join('');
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
        if (!canModifyCurrentViewMode()) {
            showToast('验收模式仅管理员可以导入点位', 'error');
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

        const result = await api.importPoints(pointsToImport);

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
        showToast('删除失败: ' + err.message, 'error');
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
        const data = await api.exportPoints(selectedIds);
        const exportRows = buildPointExportRows(data);

        if (exportFormat === 'xlsx' || exportFormat === 'xls') {
            if (typeof XLSX === 'undefined') {
                showToast('Excel\u5bfc\u51fa\u7ec4\u4ef6\u672a\u52a0\u8f7d', 'error');
                return;
            }

            const worksheet = XLSX.utils.json_to_sheet(exportRows);
            const workbook = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(workbook, worksheet, 'Points');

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
    if (!currentUser || currentUser.role !== 'admin') {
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
    updateBatchStatusSelectDisabled();

    showModal('batchStatusModal');
}

async function handleBatchStatusSubmit() {
    if (!currentUser || currentUser.role !== 'admin') {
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
    const progressEnabled = document.getElementById('batchStatusProgressEnabled')?.checked;
    const urgencyEnabled = document.getElementById('batchStatusUrgencyEnabled')?.checked;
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

    if (Object.keys(statusUpdate).length === 0) {
        showToast('请至少选择一项要修改的状态', 'warning');
        return;
    }

    try {
        const result = await api.batchUpdatePointStatus(ids, statusUpdate);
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

    if (!canModifyCurrentViewMode()) {
        showToast('验收模式仅管理员可以删除点位', 'error');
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

function renderUserRegionCheckboxes(selectedRegions = [DEFAULT_REGION]) {
    const container = document.getElementById('userRegions');
    if (!container) return;
    const selected = new Set(normalizeUserRegions(selectedRegions));
    container.innerHTML = REGION_OPTIONS.map(region => `
        <label class="region-checkbox">
            <input type="checkbox" value="${escapeHtml(region)}" ${selected.has(region) ? 'checked' : ''}>
            <span>${escapeHtml(region)}</span>
        </label>
    `).join('');
    updateDefaultRegionOptions(Array.from(selected), document.getElementById('userDefaultRegion')?.value || DEFAULT_REGION);
}

function updateDefaultRegionOptions(selectedRegions, preferredDefault = DEFAULT_REGION) {
    const select = document.getElementById('userDefaultRegion');
    if (!select) return;
    const regions = normalizeUserRegions(selectedRegions);
    const selectedDefault = normalizeDefaultRegion(preferredDefault, regions);
    select.innerHTML = regions.map(region => `<option value="${escapeHtml(region)}">${escapeHtml(region)}</option>`).join('');
    select.value = selectedDefault;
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
    const tbody = document.getElementById('usersTableBody');
    tbody.innerHTML = '<tr><td colspan="6" class="loading">加载中...</td></tr>';

    try {
        const users = await api.getUsers();
        tbody.innerHTML = '';

        if (users.length === 0) {
            tbody.innerHTML = '<tr><td colspan="6" class="loading">暂无用户</td></tr>';
            return;
        }

        users.forEach(user => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${escapeHtml(user.id)}</td>
                <td>${escapeHtml(user.username)}</td>
                <td><span class="role-badge ${escapeHtml(user.role)}">${escapeHtml(roleLabels[user.role] || user.role)}</span></td>
                <td>${escapeHtml(formatDateTime(user.created_at))}</td>
                <td>${escapeHtml(formatDateTime(user.last_login_at))}</td>
                <td class="table-actions">
                    <button class="btn-sm btn-edit" data-user-id="${escapeHtml(user.id)}">编辑</button>
                    ${user.id !== currentUser.id ?
                    `<button class="btn-sm btn-delete" data-user-id="${escapeHtml(user.id)}">删除</button>` :
                    ''}
                </td>
            `;
            tbody.appendChild(tr);
        });
    } catch (err) {
        showToast('加载用户列表失败: ' + err.message, 'error');
        tbody.innerHTML = '<tr><td colspan="6" class="loading">加载失败</td></tr>';
    }
}

function openAddUserModal() {
    document.getElementById('userModalTitle').textContent = '新增用户';
    document.getElementById('userId').value = '';
    document.getElementById('userForm').reset();
    document.getElementById('userPassword').required = true;
    document.getElementById('passwordHint').style.display = 'none';
    renderUserRegionCheckboxes([DEFAULT_REGION]);
    updateDefaultRegionOptions([DEFAULT_REGION], DEFAULT_REGION);
    showModal('userModal');
}

async function editUser(userId) {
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
        document.getElementById('userRole').value = user.role;
        renderUserRegionCheckboxes(user.regions || [DEFAULT_REGION]);
        updateDefaultRegionOptions(user.regions || [DEFAULT_REGION], user.default_region || DEFAULT_REGION);

        showModal('userModal');
    } catch (err) {
        showToast('获取用户信息失败: ' + err.message, 'error');
    }
}

async function deleteUser(userId) {
    if (!confirm('确定要删除这个用户吗？')) return;

    try {
        await api.deleteUser(userId);
        showToast('用户已删除', 'success');
        await loadUsers();
    } catch (err) {
        showToast('删除失败: ' + err.message, 'error');
    }
}

async function handleUserSubmit() {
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
    const requestedPage = Number(page) || 1;
    currentLogPage = requestedPage;
    const tbody = document.getElementById('logsTableBody');
    tbody.innerHTML = '<tr><td colspan="4" class="loading">加载中...</td></tr>';

    const typeFilter = document.getElementById('logTypeFilter');
    const type = typeFilter ? typeFilter.value : '';

    try {
        const data = await api.getLogs(requestedPage, LOGS_PAGE_SIZE, type);
        totalLogPages = Number(data.pages) || 0;

        // If the requested page is out of range (e.g., after filtering), jump back.
        if (totalLogPages > 0 && requestedPage > totalLogPages) {
            currentLogPage = totalLogPages;
            return loadLogs(currentLogPage);
        }

        tbody.innerHTML = '';

        if (!data.logs || data.logs.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="loading">暂无日志</td></tr>';
            renderPagination('logsPagination', currentLogPage, totalLogPages, 'logs');
            return;
        }

        data.logs.forEach(log => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${new Date(log.created_at).toLocaleString('zh-CN')}</td>
                <td><span class="log-type ${log.type}">${escapeHtml(logTypeLabels[log.type] || log.type)}</span></td>
                <td>${escapeHtml(log.username)}</td>
                <td>${escapeHtml(formatLogDetails(log.details))}</td>
            `;
            tbody.appendChild(tr);
        });

        currentLogPage = Number(data.page) || requestedPage;
        renderPagination('logsPagination', currentLogPage, totalLogPages, 'logs');
    } catch (err) {
        showToast('加载日志失败: ' + err.message, 'error');
        tbody.innerHTML = '<tr><td colspan="4" class="loading">加载失败</td></tr>';
    }
}

function cleanIp(ip) {
    if (!ip) return '';
    const raw = String(ip).split(',')[0].trim();
    return raw.replace(/^::ffff:/i, '');
}

function formatLogDetails(details) {
    if (!details || Object.keys(details).length === 0) return '-';

    const parts = [];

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
    if (details.media_stage) parts.push(`阶段: ${details.media_stage === 'after' ? '整改后' : '整改前'}`);
    if (details.media_count !== undefined) parts.push(`媒体数: ${details.media_count}`);

    // Changes for update operations
    if (details.changes && Object.keys(details.changes).length > 0) {
        const changeTexts = [];
        const fieldNames = { name: '名称', color: '进度', urgency: '派单状态', region: '地域', lng: '经度', lat: '纬度' };
        const colorMap = { green: '已完工', yellow: '待割接', blue: '待施工', temporary: '临时处理', red: '无法完工' };
        const urgencyMap = { urgent: '建设派单', important: '维护派单', minor: '待派单', none: '待派单', deferred: '待派单', temporary: '待派单' };

        for (const [field, change] of Object.entries(details.changes)) {
            let fromVal = change.from;
            let toVal = change.to;

            if (field === 'color') {
                fromVal = colorMap[fromVal] || fromVal;
                toVal = colorMap[toVal] || toVal;
            } else if (field === 'urgency') {
                fromVal = urgencyMap[fromVal] || fromVal;
                toVal = urgencyMap[toVal] || toVal;
            } else if (field === 'lng' || field === 'lat') {
                fromVal = typeof fromVal === 'number' ? fromVal.toFixed(6) : fromVal;
                toVal = typeof toVal === 'number' ? toVal.toFixed(6) : toVal;
            }

            changeTexts.push(`${fieldNames[field] || field}: ${fromVal} -> ${toVal}`);
        }
        parts.push(`修改: ${changeTexts.join('; ')}`);
    }

    // Batch operations
    if (details.imported_count !== undefined) parts.push(`导入: ${details.imported_count}`);
    if (details.deleted_count !== undefined) parts.push(`删除: ${details.deleted_count}`);
    if (details.updated_count !== undefined) parts.push(`修改: ${details.updated_count}`);
    if (details.error_count !== undefined && details.error_count > 0) parts.push(`失败: ${details.error_count}`);

    // IP address
    if (details.ip) parts.push(`IP: ${cleanIp(details.ip)}`);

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
