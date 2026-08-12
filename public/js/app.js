﻿// GIS Point App - Main Application
let map = null;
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
// 运行时生效的 map_display 配置（从 publicSettings 读取后动态更新）
let mapDisplayConfig = {
    zoom_indicator_visible: true,
    label_hide_zoom_threshold: DEFAULT_LABEL_HIDE_ZOOM_THRESHOLD,
    viewport_culling_threshold: DEFAULT_VIEWPORT_CULLING_THRESHOLD,
    always_show_labels: false
};
// 当前是否启用了视口裁剪
let viewportCullingEnabled = false;
let currentUser = null;
const CONSTRUCTION_DEFAULT_PROGRESS_FILTERS = ['yellow', 'blue', 'temporary', 'red'];
const ACCEPTANCE_DEFAULT_PROGRESS_FILTERS = [
    'pending_acceptance',
    'rectification_required',
    'accepted'
];
const DEFAULT_URGENCY_FILTERS = ['urgent', 'important', 'minor'];
let currentColorFilters = new Set(CONSTRUCTION_DEFAULT_PROGRESS_FILTERS);
let currentUrgencyFilters = new Set(DEFAULT_URGENCY_FILTERS);
let currentPointId = null;
let isAddingPoint = false;
let isPointSubmitting = false;
let gcjConversionOriginalCoordinates = null;
let lastActiveUrgency = 'minor';
let activeAcceptanceWorkloadPointId = null;
let acceptanceWorkloadDraft = {};
let isPasswordChangeRequired = false;
const MAX_IMAGE_SIZE_MB = 20;
const MAX_VIDEO_SIZE_MB = 50;
const MAX_IMAGE_SIZE_BYTES = MAX_IMAGE_SIZE_MB * 1024 * 1024;
const MAX_VIDEO_SIZE_BYTES = MAX_VIDEO_SIZE_MB * 1024 * 1024;
const MAX_PENDING_FILES = 3;
const MAX_ACCEPTANCE_FILES = 9;
const MEDIA_STAGES = ['before', 'after', 'acceptance'];
const MEDIA_STAGE_LABELS = {
    before: '整改前图片/视频',
    after: '整改后图片/视频',
    acceptance: '验收图片/视频'
};
const MEDIA_STAGE_SHORT_LABELS = {
    before: '整改前',
    after: '整改后',
    acceptance: '验收'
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
let searchPointsData = [];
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

function canUseAcceptanceMode() {
    return !!currentUser && (currentUser.role === 'admin' || currentUser.role === 'advanced');
}

function ensureViewModeAllowedForCurrentUser() {
    if (isAcceptanceMode() && !canUseAcceptanceMode() && window.PointViewMode) {
        window.PointViewMode.setViewMode('construction');
        resetProgressFiltersForMode('construction');
        resetUrgencyFiltersForMode('construction');
    }
}

function canModifyCurrentViewMode() {
    if (!currentUser) return false;
    return isAcceptanceMode() ? currentUser.role === 'admin' : true;
}

function canCreatePointInCurrentMode() {
    return !!currentUser && canModifyCurrentViewMode();
}

function canEditPointInCurrentMode() {
    return !!currentUser &&
        (currentUser.role === 'advanced' || currentUser.role === 'admin') &&
        canModifyCurrentViewMode();
}

function updatePointCreationButtons() {
    const addPointBtn = document.getElementById('addPointBtn');
    const watermarkBtn = document.getElementById('addByWatermarkBtn');
    const canCreate = canCreatePointInCurrentMode();
    if (addPointBtn) {
        addPointBtn.disabled = !canCreate;
        addPointBtn.title = !currentUser
            ? '添加点位 (需登录)'
            : (canCreate ? '添加点位' : '验收模式仅管理员可以新增点位');
    }
    if (watermarkBtn) {
        watermarkBtn.disabled = !canCreate;
        watermarkBtn.title = !currentUser
            ? '通过水印照片添加 (需登录)'
            : (canCreate ? '通过水印照片添加' : '验收模式仅管理员可以新增点位');
    }
}

function getDefaultProgressFiltersForMode(mode = getCurrentViewMode()) {
    return new Set(
        mode === 'acceptance'
            ? ACCEPTANCE_DEFAULT_PROGRESS_FILTERS
            : CONSTRUCTION_DEFAULT_PROGRESS_FILTERS
    );
}

function resetProgressFiltersForMode(mode = getCurrentViewMode()) {
    currentColorFilters = getDefaultProgressFiltersForMode(mode);
}

function resetUrgencyFiltersForMode(mode = getCurrentViewMode()) {
    currentUrgencyFilters = mode === 'acceptance'
        ? new Set()
        : new Set(DEFAULT_URGENCY_FILTERS);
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
            return currentUrgencyFilters.has(urgencyValue);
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

function getModeToggleText() {
    return isAcceptanceMode() ? '验收模式' : '施工模式';
}

function getDefaultMapCenterForRegion(region) {
    return (REGION_DEFAULT_MAP_CENTERS[region] || DEFAULT_MAP_CENTER).slice();
}

function centerMapOnDefaultRegion() {
    if (!map || !currentUser) return;
    map.setCenter(getDefaultMapCenterForRegion(currentUser.default_region));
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

function applyPointFormMode(selectedValue) {
    renderProgressSelect(selectedValue);

    const urgencyGroup = document.getElementById('pointUrgencyGroup');
    const acceptanceGroup = document.getElementById('pointAcceptanceMediaGroup');
    const pointColorSelect = document.getElementById('pointColor');

    if (isAcceptanceMode()) {
        if (urgencyGroup) {
            urgencyGroup.style.display = 'none';
        }
        if (acceptanceGroup) {
            acceptanceGroup.style.display = 'block';
        }
        if (pointColorSelect && !pointColorSelect.value) {
            pointColorSelect.value = 'pending_acceptance';
        }
        return;
    }

    if (urgencyGroup) {
        urgencyGroup.style.display = '';
    }
    if (acceptanceGroup) {
        acceptanceGroup.style.display = 'none';
    }
    if (pointColorSelect) {
        updateUrgencyControlForColor(pointColorSelect.value || 'blue');
    }
}

function applyModeToggleVisibility() {
    const modeToggleBtn = document.getElementById('modeToggleBtn');
    if (!modeToggleBtn) return;

    const canToggleMode = canUseAcceptanceMode();
    modeToggleBtn.style.display = canToggleMode ? 'inline-flex' : 'none';
    modeToggleBtn.textContent = getModeToggleText();
}

function closeAllDetailWindows() {
    activeDetailWindows.forEach(windowState => {
        if (windowState && windowState.element) {
            windowState.element.remove();
        }
    });
    activeDetailWindows = [];
}

function applyViewModeUI() {
    ensureViewModeAllowedForCurrentUser();
    renderProgressFilters();
    renderUrgencyFilters();
    applyModeToggleVisibility();
    updatePointCreationButtons();
    applyPointFormMode(document.getElementById('pointColor') && document.getElementById('pointColor').value);
}

async function handleViewModeToggle() {
    if (!canUseAcceptanceMode() || !window.PointViewMode) {
        return;
    }

    const nextMode = isAcceptanceMode() ? 'construction' : 'acceptance';
    window.PointViewMode.setViewMode(nextMode);
    resetProgressFiltersForMode(nextMode);
    resetUrgencyFiltersForMode(nextMode);
    closeAllNavigationMenus();
    closeAllDetailWindows();
    if (document.getElementById('pointModal').style.display !== 'none') {
        closeEditWindow();
    }
    applyViewModeUI();
    await loadPoints();
    loadSearchData();
    showToast(`已切换到${getModeToggleText()}`, 'success');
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

    let startPointerX = 0;
    let startPointerY = 0;
    let startLeft = 0;
    let startTop = 0;
    const isInteractiveTarget = (target) => {
        if (!target || !target.closest) return false;
        return !!target.closest('button, input, select, textarea, a, .window-actions');
    };

    const startDrag = (clientX, clientY) => {
        const rect = element.getBoundingClientRect();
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
        e.preventDefault();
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

    handle.addEventListener('mousedown', onMouseDown);
    handle.addEventListener('touchstart', onTouchStart, { passive: false });

    element.__dragCleanup = () => {
        stopDrag();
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
    if (value === 'after' || value === 'acceptance') {
        return value;
    }
    return 'before';
}

function getMediaLimitForStage(stage) {
    return normalizeMediaStage(stage) === 'acceptance' ? MAX_ACCEPTANCE_FILES : MAX_PENDING_FILES;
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
    const canUpload = canModifyCurrentViewMode() && mediaItems.length < mediaLimit;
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

function renderDetailProgressControl(windowEl, point, canEdit) {
    const detailColorEl = windowEl.querySelector('.detail-color');
    if (!detailColorEl) return;

    if (!isAcceptanceMode() || !canEdit) {
        detailColorEl.textContent = getCurrentProgressLabel(point);
        return;
    }

    const currentStatus = normalizeAcceptanceStatus(point.acceptance_status);
    detailColorEl.innerHTML = `
        <select class="detail-progress-select" title="修改验收进度">
            ${ACCEPTANCE_PROGRESS_OPTIONS.map(option => `
                <option value="${escapeHtml(option.value)}" ${option.value === currentStatus ? 'selected' : ''}>${escapeHtml(option.label)}</option>
            `).join('')}
        </select>
    `;

    const select = detailColorEl.querySelector('.detail-progress-select');
    if (!select) return;
    select.addEventListener('change', async () => {
        const nextStatus = normalizeAcceptanceStatus(select.value);
        try {
            select.disabled = true;
            await api.updatePoint(point.id, { acceptance_status: nextStatus });
            showToast('验收进度已更新', 'success');
            await loadPoints();
            closeDetailWindow(point.id);
            openDetailWindow(point.id);
        } catch (err) {
            showToast('更新验收进度失败: ' + err.message, 'error');
            select.value = currentStatus;
            select.disabled = false;
        }
    });
}

function setupAcceptanceVisibilityControl(windowEl, point) {
    const action = windowEl.querySelector('.detail-acceptance-visible-action');
    const checkbox = windowEl.querySelector('.detail-acceptance-visible-checkbox');
    if (!action || !checkbox) return;

    const canManage = isAcceptanceMode() && currentUser && currentUser.role === 'admin';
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

// Open Detail Window (Floating)
async function openDetailWindow(pointId) {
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
        const template = document.getElementById('detailWindowTemplate');
        const clone = template.content.cloneNode(true);
        const windowEl = clone.querySelector('.floating-window');

        // Set ID and position
        const windowId = `detail-window-${pointId}`;
        windowEl.id = windowId;

        const offset = activeDetailWindows.length * 30;
        windowEl.style.top = `${100 + offset}px`;
        windowEl.style.left = `${100 + offset}px`;
        const canEdit = canEditPointInCurrentMode();

        // Populate Data
        const detailNameEl = windowEl.querySelector('.detail-name');
        if (detailNameEl) {
            detailNameEl.textContent = point.name;
            detailNameEl.classList.toggle('detail-name-compact', shouldUseCompactDetailTitle(point.name));
            detailNameEl.title = point.name;
        }
        const formattedLng = formatPointCoordinate(point.lng);
        const formattedLat = formatPointCoordinate(point.lat);
        const detailLngEl = windowEl.querySelector('.detail-lng');
        const detailLatEl = windowEl.querySelector('.detail-lat');
        if (detailLngEl) {
            detailLngEl.textContent = formattedLng;
            bindCoordinateCopy(detailLngEl, formattedLng, '经度');
        }
        if (detailLatEl) {
            detailLatEl.textContent = formattedLat;
            bindCoordinateCopy(detailLatEl, formattedLat, '纬度');
        }
        const urgencyValue = resolveUrgencyForColor(point.color, point.urgency);
        renderDetailProgressControl(windowEl, point, canEdit);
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
        setupDetailMediaSection(windowEl, pointId, 'before', beforeImages);
        setupDetailMediaSection(windowEl, pointId, 'after', afterImages);
        setupDetailMediaSection(windowEl, pointId, 'acceptance', acceptanceImages);

        // Actions & Permissions
        const actionsDiv = windowEl.querySelector('.detail-actions');
        const workloadAction = windowEl.querySelector('.detail-workload-action');
        setupAcceptanceVisibilityControl(windowEl, point);

        if (workloadAction) {
            workloadAction.style.display = isAcceptanceMode() && canEdit ? 'block' : 'none';
            const workloadBtn = workloadAction.querySelector('.workload-open-btn');
            if (workloadBtn) {
                workloadBtn.onclick = () => openAcceptanceWorkloadModal(point);
            }
        }

        if (canEdit) {
            actionsDiv.style.display = 'flex';
            windowEl.querySelector('.edit-btn').onclick = () => openEditPointModal(pointId);
            windowEl.querySelector('.delete-btn').onclick = () => handleDeletePoint(pointId);
        }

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
    initTheme();
    resetProgressFiltersForMode(getCurrentViewMode());
    initEventListeners();
    applyViewModeUI();

    try {
        await loadAmapScript();
        initMap();
    } catch (err) {
        showToast(err.message, 'error');
        console.error('Amap init failed:', err);
    }

    await checkAuth();
    await loadPoints();

    await focusPointFromUrl();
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
    if (map) {
        map.setMapStyle(normalizedTheme === 'light' ? 'normal' : 'amap://styles/dark');
    }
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
    if (document.visibilityState === 'visible') {
        initTheme();
    }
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
        // 应用地图显示配置（缩放指示器可见性、标签阈值、视口裁剪阈值、始终显示标签）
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
function initMap() {
    const currentTheme = document.documentElement.getAttribute('data-theme');
    // Use default style (undefined) for light theme to ensure tiles load
    const mapStyle = currentTheme === 'light' ? undefined : 'amap://styles/dark';

    map = new AMap.Map('mapContainer', {
        zoom: 12,
        center: DEFAULT_MAP_CENTER,
        mapStyle: mapStyle,
        viewMode: '2D'
    });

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
    map.on('moveend', scheduleViewportRefresh);
    map.on('zoomend', () => {
        updateLabelVisibility();
        scheduleViewportRefresh();
    });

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
    const modeToggleBtn = document.getElementById('modeToggleBtn');
    if (modeToggleBtn) {
        modeToggleBtn.addEventListener('click', () => {
            handleViewModeToggle();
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
            renderUrgencyFilters();
            loadPoints();
        });
    }

    // Close modals
    document.querySelectorAll('.close-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const modalId = btn.dataset.modal;
            if (modalId === 'changePasswordModal' && isPasswordChangeRequired) {
                return;
            }
            hideModal(modalId);
        });
    });

    const acceptanceWorkloadCancelBtn = document.getElementById('acceptanceWorkloadCancelBtn');
    if (acceptanceWorkloadCancelBtn) {
        acceptanceWorkloadCancelBtn.addEventListener('click', () => {
            hideModal('acceptanceWorkloadModal');
        });
    }

    const acceptanceWorkloadSaveBtn = document.getElementById('acceptanceWorkloadSaveBtn');
    if (acceptanceWorkloadSaveBtn) {
        acceptanceWorkloadSaveBtn.addEventListener('click', async () => {
            await saveAcceptanceWorkload();
        });
    }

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
        } else {
            loadSearchData();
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
    const searchContainer = document.querySelector('.search-container');

    if (!searchInput) return;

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
    isPasswordChangeRequired = false;
    ensureViewModeAllowedForCurrentUser();
    closeUserMenu();
    hideModal('changePasswordModal');
    document.getElementById('loginBtn').style.display = 'flex';
    document.getElementById('userInfo').style.display = 'none';
    document.getElementById('adminLink').style.display = 'none';
    setSearchEnabled(false);
    updateAdminLinkPosition();
    searchPointsData = [];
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

    // Show admin link for admin and advanced users
    document.getElementById('adminLink').style.display =
        (currentUser.role === 'admin' || currentUser.role === 'advanced') ? 'block' : 'none';
    requestAnimationFrame(updateAdminLinkPosition);

    setSearchEnabled(true);
    updatePointCreationButtons();
    applyModeToggleVisibility();
    centerMapOnDefaultRegion();
}

// Handle login
async function handleLogin() {
    const username = document.getElementById('loginUsername').value;
    const password = document.getElementById('loginPassword').value;

    try {
        const data = await api.login(username, password);
        currentUser = data.user;
        updateUIForUser();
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
    await api.logout();
    updateUIForGuest();
    stopAutoLogoutTimer();
    await loadPoints();
    showToast('已退出登录', 'success');
}

// Load points
async function loadPoints() {
    if (!api.token || isPasswordChangeRequired) {
        clearMarkers();
        allLoadedPoints = [];
        return;
    }
    if (!hasActiveMapFilterSelection()) {
        clearMarkers();
        allLoadedPoints = [];
        return;
    }

    try {
        const points = await api.getPoints(
            Array.from(currentColorFilters),
            isAcceptanceMode() ? [] : Array.from(currentUrgencyFilters)
        );
        clearMarkers();
        allLoadedPoints = filterVisiblePointsByActiveFilters(points);
        if (!map) return;
        // 根据点位数量决定是否启用视口裁剪
        viewportCullingEnabled = allLoadedPoints.length > mapDisplayConfig.viewport_culling_threshold;
        refreshVisibleMarkers();
        updateLabelVisibility();
    } catch (err) {
        showToast('加载点位失败: ' + err.message, 'error');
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
        window.history.replaceState({}, document.title, "/");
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
    const text = String(value ?? '').trim();
    if (!text) {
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

function bindCoordinateCopy(element, value, label) {
    if (!element) return;

    const text = String(value ?? '').trim();
    if (!text || text === '-') {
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

// 判断点位是否在当前地图视口内（含少量边距缓冲，避免拖拽时频繁增删）
function isPointInViewport(point, bounds) {
    if (!bounds) return true;
    const [displayLng, displayLat] = wgs84togcj02(point.lng, point.lat);
    return bounds.contains([displayLng, displayLat]);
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

// 根据缩放级别切换标签显示（仅在视口裁剪启用、点位较多时才隐藏标签）
function updateLabelVisibility() {
    if (!map) return;
    const zoom = map.getZoom();
    // "始终显示标签" 优先级最高；否则视口裁剪启用且缩放低于阈值时才隐藏
    const shouldHide = !mapDisplayConfig.always_show_labels
        && viewportCullingEnabled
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
        always_show_labels: !!config.always_show_labels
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
    acceptance: []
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
            acceptance_workload: JSON.stringify(values.acceptance_workload || {})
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
        remark: values.remark || ''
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
        mediaItem.className = 'existing-media-item thumbnail';
        mediaItem.dataset.index = index;
        mediaItem.dataset.pointId = pointId;
        mediaItem.dataset.imageId = img.id;
        mediaItem.dataset.cacheKey = cacheKey;

        if (isVideo) {
            mediaItem.innerHTML = `<video src="${mediaItems[index].src}"></video><div class="video-indicator">视频</div><button type="button" class="delete-media-btn" data-point-id="${pointId}" data-image-id="${img.id}">×</button>`;
        } else {
            mediaItem.innerHTML = `<img src="${mediaItems[index].src}" alt="点位图片"><button type="button" class="delete-media-btn" data-point-id="${pointId}" data-image-id="${img.id}">×</button>`;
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
        acceptance: []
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

function scanQRCodeFromCanvas(canvas, ctx, image, rect, targetLongEdge) {
    const sourceWidth = Math.max(1, Math.floor(rect.width));
    const sourceHeight = Math.max(1, Math.floor(rect.height));
    const sourceLongEdge = Math.max(sourceWidth, sourceHeight);
    const scale = targetLongEdge && sourceLongEdge > 0
        ? targetLongEdge / sourceLongEdge
        : 1;
    const outputWidth = Math.max(1, Math.round(sourceWidth * scale));
    const outputHeight = Math.max(1, Math.round(sourceHeight * scale));

    canvas.width = outputWidth;
    canvas.height = outputHeight;
    ctx.drawImage(
        image,
        rect.x,
        rect.y,
        sourceWidth,
        sourceHeight,
        0,
        0,
        outputWidth,
        outputHeight
    );

    const imageData = ctx.getImageData(0, 0, outputWidth, outputHeight);
    const qr = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: 'attemptBoth'
    });
    return qr && qr.data ? qr.data : '';
}

function scanQRCodeWithStrategies(image) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) || canvas.getContext('2d');
    if (!ctx) return '';

    const width = Math.max(1, image.width);
    const height = Math.max(1, image.height);
    const scaleTargets = [null, 1600, 1200, 800];
    const topRightRect = {
        x: Math.max(0, width - Math.floor(width * 0.45)),
        y: 0,
        width: Math.max(1, Math.floor(width * 0.45)),
        height: Math.max(1, Math.floor(height * 0.45))
    };
    const scanRects = [
        { x: 0, y: 0, width, height },
        topRightRect
    ];

    for (const rect of scanRects) {
        for (const targetLongEdge of scaleTargets) {
            const result = scanQRCodeFromCanvas(canvas, ctx, image, rect, targetLongEdge);
            if (result) {
                return result;
            }
        }
    }

    return '';
}

function applyWatermarkParseResult(result, file) {
    pendingWatermarkFile = file;
    openAddPointModal();

    // Restore watermark file after clearPendingMediaFiles was called in openAddPointModal
    pendingWatermarkFile = file;

    document.getElementById('pointLng').value = result.lng.toFixed(6);
    document.getElementById('pointLat').value = result.lat.toFixed(6);
    document.getElementById('pointName').value = result.name || '水印照片添加点位';
    resetGcjConversionOption();

    renderPendingMediaPreview('before');
}

// Process watermark image - scan QR code and extract data
async function processWatermarkImage(file) {
    showToast('正在识别二维码...', 'info');

    try {
        const img = await loadImageFromFile(file);
        const url = scanQRCodeWithStrategies(img);
        let result = null;
        let localParseError = null;

        if (url) {
            showToast('正在解析水印信息...', 'info');
            try {
                result = await api.parseWatermarkUrl(url);
            } catch (err) {
                localParseError = err;
                console.warn('Local watermark QR parse failed, falling back to server image parse:', err);
            }
        }

        if (!result) {
            showToast(url ? '正在尝试兼容识别...' : '本地未识别到二维码，正在尝试兼容识别...', 'info');
            try {
                result = await api.parseWatermarkImage(file);
            } catch (err) {
                const message = err.message || localParseError?.message || '未识别到二维码，请确保二维码区域清晰可见';
                showToast('处理水印图片失败: ' + message, 'error');
                return;
            }
        }

        if (!result.success) {
            showToast('解析失败: ' + (result.error || '未知错误'), 'error');
            return;
        }

        applyWatermarkParseResult(result, file);

        showToast('水印信息识别成功，请确认坐标和名称后保存', 'success');

    } catch (err) {
        console.error('Process watermark image error:', err);
        showToast('处理水印图片失败: ' + err.message, 'error');
    }
}

// Load image from file and return as HTMLImageElement
function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = e.target.result;
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

// Open add point modal (Floating)
function openAddPointModal() {
    if (document.getElementById('pointModal').style.display !== 'none') {
        showToast('请先保存或关闭当前编辑窗口', 'warning');
        bringToFront(document.getElementById('pointModal'));
        return;
    }

    editState = null;
    isAddingPoint = true;
    currentPointId = null;
    document.getElementById('pointModalTitle').textContent = '添加点位';
    document.getElementById('pointId').value = '';
    document.getElementById('pointForm').reset();
    acceptanceWorkloadDraft = {};
    activeAcceptanceWorkloadPointId = null;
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
    const center = map.getCenter();
    const centerLng = typeof center.getLng === 'function' ? center.getLng() : center.lng;
    const centerLat = typeof center.getLat === 'function' ? center.getLat() : center.lat;
    const [storeLng, storeLat] = gcj02towgs84(centerLng, centerLat);
    document.getElementById('pointLng').value = storeLng.toFixed(6);
    document.getElementById('pointLat').value = storeLat.toFixed(6);
    setGcjConversionVisibility(true);
    resetGcjConversionOption({ disabled: true });

    setupEditWindow();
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

        const point = await api.getPoint(pointId);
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
        acceptanceWorkloadDraft = { ...(point.acceptance_workload || {}) };
        activeAcceptanceWorkloadPointId = pointId;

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

        clearPendingMediaFiles();

        renderAllEditExistingMedia(pointId);

        setupEditWindow();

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
    const windowEl = document.getElementById('pointModal');
    windowEl.style.display = 'none';
    setGcjConversionVisibility(true);
    disableMarkerDragging();
    isAddingPoint = false;
    editState = null;
    activeAcceptanceWorkloadPointId = null;
    acceptanceWorkloadDraft = {};
    clearPendingMediaFiles();
}

// Marker Dragging Logic
let dragMarker = null;

function enableMarkerDragging(pointId) {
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
    if (currentCount >= mediaLimit) {
        selectBtn.textContent = `已达上传上限 (${mediaLimit}个)`;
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

function buildAcceptanceWorkloadFormRows(workload = {}) {
    const config = window.AcceptanceWorkloadConfig;
    if (!config || !Array.isArray(config.fields)) {
        return '';
    }

    return config.fields.map(field => `
        <label class="acceptance-workload-row">
            <span class="acceptance-workload-label">${escapeHtml(field.label)}</span>
            <input
                class="acceptance-workload-input"
                type="number"
                step="0.001"
                min="0"
                max="9999.999"
                inputmode="decimal"
                data-key="${field.key}"
                value="${workload[field.key] ?? ''}"
            >
        </label>
    `).join('');
}

function openAcceptanceWorkloadModal(point) {
    const form = document.getElementById('acceptanceWorkloadForm');
    if (!form || !window.AcceptanceWorkloadConfig) {
        showToast('验收工作量配置加载失败', 'error');
        return;
    }

    activeAcceptanceWorkloadPointId = point && point.id ? point.id : currentPointId;
    acceptanceWorkloadDraft = { ...(point && point.acceptance_workload ? point.acceptance_workload : acceptanceWorkloadDraft || {}) };
    form.innerHTML = buildAcceptanceWorkloadFormRows(acceptanceWorkloadDraft);
    showModal('acceptanceWorkloadModal');
}

function collectAcceptanceWorkloadForm() {
    const form = document.getElementById('acceptanceWorkloadForm');
    const config = window.AcceptanceWorkloadConfig;
    if (!form || !config) {
        return {};
    }

    const payload = {};
    form.querySelectorAll('input[data-key]').forEach(input => {
        const rawValue = String(input.value || '').trim();
        if (!config.isValidAcceptanceWorkloadValue(rawValue)) {
            throw new Error('验收工作量只支持 0 到 9999.999，且最多保留 3 位小数');
        }
        if (rawValue !== '') {
            payload[input.dataset.key] = Number(rawValue);
        }
    });

    return payload;
}

async function saveAcceptanceWorkload() {
    try {
        acceptanceWorkloadDraft = collectAcceptanceWorkloadForm();
        hideModal('acceptanceWorkloadModal');

        if (!activeAcceptanceWorkloadPointId) {
            return;
        }

        await api.updatePoint(activeAcceptanceWorkloadPointId, {
            acceptance_workload: acceptanceWorkloadDraft
        });
        showToast('验收工作量已保存', 'success');

        const detailIdx = activeDetailWindows.findIndex(w => w.id === activeAcceptanceWorkloadPointId);
        if (detailIdx !== -1) {
            closeDetailWindow(activeAcceptanceWorkloadPointId);
            openDetailWindow(activeAcceptanceWorkloadPointId);
        }
    } catch (err) {
        showToast(err.message || '验收工作量保存失败', 'error');
    }
}

// Handle point submission
function isCoordinateWithinAllowedRange(value) {
    if (String(value).trim() === '') return false;
    const parsedValue = Number(value);
    return Number.isFinite(parsedValue) && parsedValue >= -180 && parsedValue <= 180;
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

    const normalizedForm = normalizePointValues({
        name,
        color: progressValue,
        acceptance_status: acceptanceStatus,
        urgency: resolvedUrgency,
        lng: parsedLng,
        lat: parsedLat,
        reporter,
        remark,
        acceptance_workload: acceptanceWorkloadDraft
    });

    const pointData = isAcceptanceMode()
        ? {
            name,
            acceptance_status: acceptanceStatus,
            acceptance_workload: acceptanceWorkloadDraft,
            lng: normalizedForm.lng,
            lat: normalizedForm.lat,
            reporter,
            remark
        }
        : {
            name,
            color,
            urgency: resolvedUrgency,
            lng: normalizedForm.lng,
            lat: normalizedForm.lat,
            reporter,
            remark
        };

    // Combine all pending files (watermark + manually selected)
    const allPendingFiles = [];
    if (pendingWatermarkFile) {
        allPendingFiles.push({ file: pendingWatermarkFile, stage: 'before' });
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
    let fieldsChanged = false;
    if (isEdit) {
        const original = editState ? editState.original : null;
        if (!original) {
            fieldsChanged = true;
        } else {
            fieldsChanged = Object.keys(original).some(key => original[key] !== normalizedForm[key]);
        }

        const hasChanges = fieldsChanged || pendingDeleteIds.length > 0 || allPendingFiles.length > 0;
        if (!hasChanges) {
            showToast('没有信息被修改', 'info');
            closeEditWindow();
            return;
        }
    }

    isPointSubmitting = true;
    setPointSubmitState(true);

    try {
        let targetPointId;
        let uploadFailureMessage = '';

        if (isEdit) {
            targetPointId = currentPointId;
            if (fieldsChanged) {
                await api.updatePoint(currentPointId, pointData);
            }
            showToast('点位更新成功', 'success');
        } else {
            const result = await api.createPoint(pointData);
            targetPointId = result.id;
            showToast('点位创建成功', 'success');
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

        // Handle media uploads if any
        if (allPendingFiles.length > 0) {
            const uploadFailures = [];
            showToast('正在上传 ' + allPendingFiles.length + ' 个文件...', 'info');

            for (const mediaEntry of allPendingFiles) {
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
                    await api.uploadImage(targetPointId, file, mediaEntry.stage);
                } catch (err) {
                    console.error('Upload failed:', err);
                    uploadFailures.push({
                        fileName: file.name,
                        stage: mediaEntry.stage,
                        reason: normalizeUploadFailureReason(err && err.message)
                    });
                }
            }

            if (uploadFailures.length > 0) {
                const successCount = allPendingFiles.length - uploadFailures.length;
                uploadFailureMessage = buildUploadFailureMessage(allPendingFiles.length, uploadFailures);
                showToast(
                    successCount > 0
                        ? `${successCount} 个文件上传成功，${uploadFailures.length} 个失败`
                        : `${uploadFailures.length} 个文件上传失败`,
                    'warning'
                );
            } else {
                showToast('媒体文件上传成功', 'success');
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
        if (uploadFailureMessage) {
            showUploadFailureModal(uploadFailureMessage);
        }
    } catch (err) {
        showToast(err.message, 'error');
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

async function loadSearchData() {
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
        searchPointsData = Array.isArray(response) ? response : (response.points || []);
        console.log(`[Search] Loaded ${searchPointsData.length} points.`);
    } catch (e) {
        searchPointsData = [];
        console.error('Failed to load search data', e);
    }
}

function initSearch() {
    console.log('[Search] Initializing UI...');
    loadSearchData();

    const searchInput = document.getElementById('searchInput');
    const searchResults = document.getElementById('searchResults');
    const searchContainer = document.querySelector('.search-container');
    const searchBtn = document.getElementById('searchBtn');

    if (!searchInput || !searchResults) return;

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
        if (!e.target.closest('.search-section')) {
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
                    ${isAcceptanceMode() ? '' : `
                    <div class="result-meta">
                        <span class="result-urgency" style="--urgency-color: ${urgencyColorVar};">${escapeHtml(urgencyText)}</span>
                    </div>`}
                </div>
            `;
        }).join('');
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
