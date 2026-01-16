// GIS Point App - Main Application
let map = null;
let markers = [];
let currentUser = null;
let currentFilter = '';
let currentPointId = null;
let isAddingPoint = false;
const MAX_IMAGE_SIZE_MB = 10;
const MAX_VIDEO_SIZE_MB = 20;
const MAX_IMAGE_SIZE_BYTES = MAX_IMAGE_SIZE_MB * 1024 * 1024;
const MAX_VIDEO_SIZE_BYTES = MAX_VIDEO_SIZE_MB * 1024 * 1024;

// Window Management
let activeDetailWindows = [];
const MAX_DETAIL_WINDOWS = 3;
let zIndexCounter = 2000;

// Make element draggable
function makeDraggable(element, handle) {
    let pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;

    handle.onmousedown = dragMouseDown;

    function dragMouseDown(e) {
        e = e || window.event;
        e.preventDefault();
        pos3 = e.clientX;
        pos4 = e.clientY;

        bringToFront(element);

        document.onmouseup = closeDragElement;
        document.onmousemove = elementDrag;
    }

    function elementDrag(e) {
        e = e || window.event;
        e.preventDefault();
        pos1 = pos3 - e.clientX;
        pos2 = pos4 - e.clientY;
        pos3 = e.clientX;
        pos4 = e.clientY;
        element.style.top = (element.offsetTop - pos2) + "px";
        element.style.left = (element.offsetLeft - pos1) + "px";
    }

    function closeDragElement() {
        document.onmouseup = null;
        document.onmousemove = null;
    }
}

// Bring window to front
function bringToFront(element) {
    zIndexCounter++;
    element.style.zIndex = zIndexCounter;

    document.querySelectorAll('.floating-window').forEach(w => w.classList.remove('active-window'));
    element.classList.add('active-window');
}

// Open Detail Window (Floating)
async function openDetailWindow(pointId) {
    // Check if limits exceeded
    if (activeDetailWindows.length >= MAX_DETAIL_WINDOWS) {
        showToast(`最多只能同时打开${MAX_DETAIL_WINDOWS}个详情窗口，请先关闭一个`, 'warning');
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

        // Populate Data
        windowEl.querySelector('.detail-name').textContent = point.name;
        windowEl.querySelector('.detail-lng').textContent = point.lng;
        windowEl.querySelector('.detail-lat').textContent = point.lat;
        windowEl.querySelector('.detail-color').textContent = colorLabels[point.color] || point.color;
        windowEl.querySelector('.detail-creator').textContent = point.creator_name;
        windowEl.querySelector('.detail-time').textContent = new Date(point.created_at).toLocaleString();
        windowEl.querySelector('.detail-reporter').textContent = point.reporter || '-';
        windowEl.querySelector('.detail-remark').textContent = point.remark || '-';

        // Media Grid
        const imagesGrid = windowEl.querySelector('.images-grid');
        if (point.images && point.images.length > 0) {
            point.images.forEach(img => {
                const isVideo = /\.(mp4|webm|mov|avi|mkv)$/i.test(img.filename);
                const mediaItem = document.createElement('div');
                mediaItem.className = 'image-item';
                if (isVideo) {
                    mediaItem.innerHTML = `<video src="/uploads/${img.filename}" onclick="previewMedia('/uploads/${img.filename}', 'video')"></video><div class="video-indicator">▶</div>`;
                } else {
                    mediaItem.innerHTML = `<img src="/uploads/${img.filename}" onclick="previewMedia('/uploads/${img.filename}', 'image')">`;
                }
                imagesGrid.appendChild(mediaItem);
            });
        }

        // Actions & Permissions
        const canEdit = currentUser && (currentUser.role === 'advanced' || currentUser.role === 'admin');
        const actionsDiv = windowEl.querySelector('.detail-actions');
        const uploadDiv = windowEl.querySelector('.image-upload');

        if (canEdit) {
            actionsDiv.style.display = 'flex';
            windowEl.querySelector('.edit-btn').onclick = () => openEditPointModal(pointId);
            windowEl.querySelector('.delete-btn').onclick = () => handleDeletePoint(pointId);
        }

        if (currentUser && (!point.images || point.images.length < 3)) {
            uploadDiv.style.display = 'block';
            const fileInput = windowEl.querySelector('.image-input');
            const uploadBtn = windowEl.querySelector('.upload-image-btn');

            uploadBtn.onclick = () => fileInput.click();
            fileInput.onchange = (e) => handleDetailImageUpload(e, pointId, windowEl);
        }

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
        showToast('加载详情失败: ' + err.message, 'error');
    }
}

// Progress/Status labels in Chinese (was color)
const colorLabels = {
    green: '已完工',
    yellow: '待割接',
    red: '无法完工',
    blue: '待施工'
};

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
    initTheme();
    initMap();
    initEventListeners();
    await checkAuth();
    await loadPoints();

    // Check for focus parameter
    const urlParams = new URLSearchParams(window.location.search);
    const focusId = urlParams.get('focus');
    if (focusId) {
        // Find marker with this ID
        const marker = markers.find(m => m.getExtData().id === focusId);
        if (marker) {
            map.setCenter(marker.getPosition());
            map.setZoom(18);

            // Clean URL
            window.history.replaceState({}, document.title, "/");
        }
    }
});

// Initialize theme from localStorage
function initTheme() {
    const savedTheme = localStorage.getItem('theme') || 'dark';
    document.documentElement.setAttribute('data-theme', savedTheme);
}

// Toggle theme
function toggleTheme() {
    const currentTheme = document.documentElement.getAttribute('data-theme');
    const newTheme = currentTheme === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', newTheme);
    localStorage.setItem('theme', newTheme);

    // Update map style
    if (map) {
        const mapStyle = newTheme === 'light' ? 'amap://styles/normal' : 'amap://styles/dark';
        map.setMapStyle(mapStyle);
    }
}

// Initialize Amap
function initMap() {
    const currentTheme = document.documentElement.getAttribute('data-theme');
    const mapStyle = currentTheme === 'light' ? 'amap://styles/normal' : 'amap://styles/dark';

    map = new AMap.Map('mapContainer', {
        zoom: 12,
        center: [111.9409, 25.5859],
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
        }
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

// Initialize event listeners
function initEventListeners() {
    // Login button
    document.getElementById('loginBtn').addEventListener('click', () => {
        showModal('loginModal');
    });

    // Logout button
    document.getElementById('logoutBtn').addEventListener('click', () => {
        logout();
    });

    // Theme toggle button
    document.getElementById('themeToggle').addEventListener('click', toggleTheme);

    // Login form
    document.getElementById('loginForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        await handleLogin();
    });

    // Add point button
    document.getElementById('addPointBtn').addEventListener('click', () => {
        openAddPointModal();
    });

    // Point form
    document.getElementById('pointForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        await handlePointSubmit();
    });

    // Color filters
    document.querySelectorAll('.color-filter').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.color-filter').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentFilter = btn.dataset.color;
            loadPoints();
        });
    });

    // Close modals
    document.querySelectorAll('.close-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const modalId = btn.dataset.modal;
            hideModal(modalId);
        });
    });

    // Close modal on overlay click
    document.querySelectorAll('.modal').forEach(modal => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                hideModal(modal.id);
            }
        });
    });

    // Select media button for point creation form
    document.getElementById('selectMediaBtn').addEventListener('click', () => {
        document.getElementById('pointMedia').click();
    });

    document.getElementById('pointMedia').addEventListener('change', (e) => {
        updateSelectedFilesPreview(e.target.files);
    });

    // Note: editPointBtn, deletePointBtn, uploadImageBtn, imageInput 
    // event listeners are now handled in openDetailWindow() as they are
    // part of the floating window template, not the main DOM.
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
    } catch (err) {
        api.logout();
        updateUIForGuest();
    }
}

// Update UI for guest
function updateUIForGuest() {
    currentUser = null;
    document.getElementById('loginBtn').style.display = 'flex';
    document.getElementById('userInfo').style.display = 'none';
    document.getElementById('adminLink').style.display = 'none';
    document.getElementById('addPointBtn').disabled = true;
    document.getElementById('addPointBtn').title = '添加点位 (需登录)';
}

// Update UI for logged-in user
function updateUIForUser() {
    document.getElementById('loginBtn').style.display = 'none';
    document.getElementById('userInfo').style.display = 'flex';
    document.getElementById('username').textContent = currentUser.username;

    const roleName = {
        normal: '普通用户',
        advanced: '高级用户',
        admin: '管理员'
    };
    document.getElementById('userRole').textContent = roleName[currentUser.role];

    // Show admin link for admin and advanced users
    document.getElementById('adminLink').style.display =
        (currentUser.role === 'admin' || currentUser.role === 'advanced') ? 'block' : 'none';

    // Enable add point button
    document.getElementById('addPointBtn').disabled = false;
    document.getElementById('addPointBtn').title = '添加点位';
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
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// Logout
function logout() {
    api.logout();
    updateUIForGuest();
    showToast('已退出登录', 'success');
}

// Load points
async function loadPoints() {
    try {
        const points = await api.getPoints(currentFilter);
        clearMarkers();
        points.forEach(point => addMarker(point));
    } catch (err) {
        showToast('加载点位失败: ' + err.message, 'error');
    }
}

// Clear all markers
function clearMarkers() {
    markers.forEach(marker => {
        map.remove(marker);
    });
    markers = [];
}

// Add marker to map
function addMarker(point) {
    // Convert WGS84 to GCJ02 for Amap Display
    const [displayLng, displayLat] = wgs84togcj02(point.lng, point.lat);

    // Create custom marker content
    const content = `
    <div class="custom-marker">
      <div class="marker-icon ${point.color}"></div>
      <div class="marker-label">${point.name}</div>
    </div>
  `;

    const marker = new AMap.Marker({
        position: [displayLng, displayLat], // Use converted coordinates
        content: content,
        offset: new AMap.Pixel(-15, -15),
        anchor: 'center',
        map: map,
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

    map.add(marker);
    markers.push(marker);
}

// Preview media (image or video)
function previewMedia(src, type) {
    const previewImage = document.getElementById('previewImage');
    const previewVideo = document.getElementById('previewVideo');

    if (type === 'video') {
        previewImage.style.display = 'none';
        previewVideo.style.display = 'block';
        previewVideo.src = src;
    } else {
        previewVideo.style.display = 'none';
        previewImage.style.display = 'block';
        previewImage.src = src;
    }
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
async function handleImageUpload(file) {
    try {
        // Check file type and size limits
        const isVideo = file.type.startsWith('video/');
        const maxSize = isVideo ? MAX_VIDEO_SIZE_BYTES : MAX_IMAGE_SIZE_BYTES;
        const maxSizeMB = isVideo ? MAX_VIDEO_SIZE_MB : MAX_IMAGE_SIZE_MB;

        if (file.size > maxSize) {
            showToast(`${isVideo ? '视频' : '图片'}大小不能超过${maxSizeMB}MB`, 'error');
            return;
        }

        await api.uploadImage(currentPointId, file);
        showToast('上传成功', 'success');
        // Refresh detail window
        closeDetailWindow(currentPointId);
        openDetailWindow(currentPointId);
        document.getElementById('imageInput').value = '';
    } catch (err) {
        showToast('上传失败: ' + err.message, 'error');
    }
}

// Open add point modal (Floating)
function openAddPointModal() {
    if (document.getElementById('pointModal').style.display !== 'none') {
        showToast('请先关闭当前编辑窗口', 'warning');
        bringToFront(document.getElementById('pointModal'));
        return;
    }

    isAddingPoint = true;
    currentPointId = null;
    document.getElementById('pointModalTitle').textContent = '添加点位';
    document.getElementById('pointId').value = '';
    document.getElementById('pointForm').reset();
    document.getElementById('pointSubmitBtn').textContent = '保存';

    // Clear selected files preview and existing media
    document.getElementById('selectedFilesPreview').innerHTML = '';
    document.getElementById('existingMediaPreview').innerHTML = '';
    document.getElementById('pointMedia').value = '';

    // Reset upload button state
    updateUploadButtonState(0);

    // Set default coordinates to map center
    const center = map.getCenter();
    document.getElementById('pointLng').value = center.lng.toFixed(6);
    document.getElementById('pointLat').value = center.lat.toFixed(6);

    setupEditWindow();
}

// Update selected files preview
function updateSelectedFilesPreview(files) {
    const preview = document.getElementById('selectedFilesPreview');
    preview.innerHTML = '';

    if (files.length === 0) return;

    Array.from(files).forEach((file, index) => {
        const item = document.createElement('div');
        item.className = 'file-item';
        item.innerHTML = `
            <span>${file.name} (${(file.size / 1024 / 1024).toFixed(2)}MB)</span>
        `;
        preview.appendChild(item);
    });
}

// Open edit point modal (Floating)
async function openEditPointModal(pointId) {
    if (document.getElementById('pointModal').style.display !== 'none' && currentPointId !== pointId) {
        showToast('请先关闭当前编辑窗口', 'warning');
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

        document.getElementById('pointModalTitle').textContent = '编辑点位';
        document.getElementById('pointId').value = pointId;
        document.getElementById('pointName').value = point.name;
        document.getElementById('pointColor').value = point.color;

        // Set coordinates
        document.getElementById('pointLng').value = point.lng;
        document.getElementById('pointLat').value = point.lat;

        document.getElementById('pointReporter').value = point.reporter || '';
        document.getElementById('pointRemark').value = point.remark || '';
        document.getElementById('pointSubmitBtn').textContent = '更新';

        // Clear file input and preview
        document.getElementById('pointMedia').value = '';
        document.getElementById('selectedFilesPreview').innerHTML = '';

        // Show current media
        const existingMediaDiv = document.getElementById('existingMediaPreview');
        existingMediaDiv.innerHTML = '';
        if (point.images && point.images.length > 0) {
            point.images.forEach(img => {
                const isVideo = /\.(mp4|webm|mov|avi|mkv)$/i.test(img.filename);
                const mediaItem = document.createElement('div');
                mediaItem.className = 'existing-media-item thumbnail';
                if (isVideo) {
                    mediaItem.innerHTML = `<video src="/uploads/${img.filename}" onclick="previewMedia('/uploads/${img.filename}', 'video')"></video><div class="video-indicator">▶</div><button type="button" class="delete-media-btn" onclick="deleteMediaFromEdit('${pointId}', '${img.id}')">×</button>`;
                } else {
                    mediaItem.innerHTML = `<img src="/uploads/${img.filename}" alt="点位图片" onclick="previewMedia('/uploads/${img.filename}', 'image')"><button type="button" class="delete-media-btn" onclick="deleteMediaFromEdit('${pointId}', '${img.id}')">×</button>`;
                }
                existingMediaDiv.appendChild(mediaItem);
            });
        }

        updateUploadButtonState(point.images ? point.images.length : 0);

        setupEditWindow();

        // Setup existing marker for dragging
        enableMarkerDragging(pointId);

    } catch (err) {
        showToast('加载点位数据失败: ' + err.message, 'error');
    }
}

function setupEditWindow() {
    const windowEl = document.getElementById('pointModal');
    windowEl.style.display = 'flex';

    // Center initially or remember position? Let's center.
    windowEl.style.top = '100px';
    windowEl.style.left = '50%';
    windowEl.style.transform = 'translateX(-50%)'; // Just for initial

    // Reset transform on drag (handled by makeDraggable logic slightly but needs care)
    // Actually makeDraggable sets top/left. If we use transform, drag logic needs to account for it.
    // Better to set specific left without transform for dragging simplicity.
    const rect = windowEl.getBoundingClientRect();
    windowEl.style.transform = 'none';
    windowEl.style.left = (window.innerWidth / 2 - 180) + 'px'; // 360/2 = 180

    makeDraggable(windowEl, document.getElementById('pointWindowHeader'));
    bringToFront(windowEl);

    // Setup close handler
    const closeBtn = windowEl.querySelector('.window-close-btn');
    closeBtn.onclick = closeEditWindow;
}

function closeEditWindow() {
    const windowEl = document.getElementById('pointModal');
    windowEl.style.display = 'none';
    disableMarkerDragging();
}

// Marker Dragging Logic
let dragMarker = null;

function enableMarkerDragging(pointId) {
    // Find the marker
    const marker = markers.find(m => m.getExtData().id === pointId);
    if (!marker) return;

    dragMarker = marker;
    dragMarker.setDraggable(true);
    dragMarker.setCursor('move');

    dragMarker.on('dragging', onMarkerDrag);
    dragMarker.on('dragend', onMarkerDrag);
}

function disableMarkerDragging() {
    if (dragMarker) {
        dragMarker.setDraggable(false);
        dragMarker.setCursor('pointer');
        dragMarker.off('dragging', onMarkerDrag);
        dragMarker.off('dragend', onMarkerDrag);
        dragMarker = null;
    }
}

function onMarkerDrag(e) {
    // Convert GCJ02 to WGS84 for input
    const [lng, lat] = gcj02towgs84(e.lnglat.getLng(), e.lnglat.getLat());
    document.getElementById('pointLng').value = lng.toFixed(6);
    document.getElementById('pointLat').value = lat.toFixed(6);
}

// Update upload button state based on media count
function updateUploadButtonState(currentCount) {
    const selectBtn = document.getElementById('selectMediaBtn');
    const mediaInput = document.getElementById('pointMedia');

    if (currentCount >= 3) {
        selectBtn.textContent = '已达到上限 (3个)';
        selectBtn.disabled = true;
        mediaInput.disabled = true;
    } else {
        selectBtn.textContent = `选择文件 (图片≤10MB, 视频≤20MB) [还可上传${3 - currentCount}个]`;
        selectBtn.disabled = false;
        mediaInput.disabled = false;
    }
}

// Delete media from edit modal
async function deleteMediaFromEdit(pointId, imageId) {
    if (!confirm('确定要删除这个文件吗？')) return;

    try {
        await api.deleteImage(pointId, imageId);
        showToast('文件已删除', 'success');
        // Refresh edit modal
        openEditPointModal(pointId);

        // If related detail window is open, refresh it too
        // Actually, just closing and reopening might be jarring.
        // Ideally we update DOM, but reopening is safest for data consistency.
        const detailIdx = activeDetailWindows.findIndex(w => w.id === pointId);
        if (detailIdx !== -1) {
            closeDetailWindow(pointId);
            openDetailWindow(pointId);
        }

    } catch (err) {
        showToast('删除失败: ' + err.message, 'error');
    }
}

// Handle point submission
async function handlePointSubmit() {
    const name = document.getElementById('pointName').value;
    const color = document.getElementById('pointColor').value;
    const lng = document.getElementById('pointLng').value;
    const lat = document.getElementById('pointLat').value;
    const reporter = document.getElementById('pointReporter').value;
    const remark = document.getElementById('pointRemark').value;
    const mediaInput = document.getElementById('pointMedia');
    const mediaFiles = mediaInput ? mediaInput.files : [];

    // Convert display coordinates (GCJ02) back to WGS84 for storage
    const [storeLng, storeLat] = gcj02towgs84(parseFloat(lng), parseFloat(lat));

    const pointData = {
        name,
        color,
        lng: storeLng.toFixed(6),
        lat: storeLat.toFixed(6),
        reporter,
        remark
    };

    try {
        let targetPointId;

        if (currentPointId) {
            await api.updatePoint(currentPointId, pointData);
            targetPointId = currentPointId;
            showToast('点位更新成功', 'success');
        } else {
            const result = await api.createPoint(pointData);
            targetPointId = result.id;
            showToast('点位创建成功', 'success');
        }

        // Handle media uploads if any (for both new and edit mode)
        if (mediaFiles.length > 0) {
            let failCount = 0;
            showToast(`正在上传 ${mediaFiles.length} 个文件...`, 'info');

            for (const file of mediaFiles) {
                try {
                    const isVideo = file.type.startsWith('video/');
                    const maxSize = isVideo ? MAX_VIDEO_SIZE_BYTES : MAX_IMAGE_SIZE_BYTES;
                    const maxSizeMB = isVideo ? MAX_VIDEO_SIZE_MB : MAX_IMAGE_SIZE_MB;

                    if (file.size > maxSize) {
                        showToast(`${file.name} 超过${maxSizeMB}MB限制`, 'error');
                        failCount++;
                        continue;
                    }
                    await api.uploadImage(targetPointId, file);
                } catch (err) {
                    console.error('Upload failed:', err);
                    failCount++;
                }
            }

            if (failCount > 0) {
                showToast(`${failCount} 个文件上传失败`, 'warning');
            } else {
                showToast('媒体文件上传成功', 'success');
            }
        }

        closeEditWindow();
        document.getElementById('pointForm').reset();
        if (mediaInput) mediaInput.value = '';
        await loadPoints();
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// Handle delete point
async function handleDeletePoint(pointId) {
    if (!confirm('确定要删除这个点位吗？相关的图片也会被删除。')) return;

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
async function handleDetailImageUpload(e, pointId, windowEl) {
    const file = e.target.files[0];
    if (!file) return;

    try {
        const formData = new FormData();
        formData.append('image', file);
        await api.uploadImage(pointId, file); // api.uploadImage takes (id, file) not formData, check api.js implementation

        showToast('上传成功', 'success');

        // Refresh this window
        closeDetailWindow(pointId);
        openDetailWindow(pointId);
    } catch (err) {
        showToast('上传失败: ' + err.message, 'error');
    }
}

// Modal helpers for basic modals (Login, Image Preview)
function showModal(id) {
    const el = document.getElementById(id);
    if (el) {
        el.style.display = 'flex';
        setTimeout(() => el.style.opacity = '1', 10);
        el.classList.add('active');
    }
}

function hideModal(id) {
    const el = document.getElementById(id);
    if (el) {
        el.style.opacity = '0';
        setTimeout(() => {
            el.style.display = 'none';
            el.classList.remove('active');
            if (id === 'pointModal') {
                isAddingPoint = false;
            }
        }, 300);
    }
}

// Toast notification
function showToast(message, type = 'info') {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = 'toast show ' + type;

    setTimeout(() => {
        toast.classList.remove('show');
    }, 3000);
}
