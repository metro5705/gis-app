// Watermark pins and photos deliberately do not use the hazard point/marker state.
function createWatermarkMap({ api, getMap, toMapCoordinates, notify, getUser = () => currentUser }) {
    const owner = document.getElementById('watermarkOwner');
    const ownerFilter = document.getElementById('watermarkOwnerFilter');
    const mapStatus = document.getElementById('watermarkMapStatus');
    const searchForm = document.getElementById('watermarkSearchForm');
    const searchInput = document.getElementById('watermarkSearchInput');
    const searchResults = document.getElementById('watermarkSearchResults');
    const dialog = document.getElementById('watermarkGallery');
    const title = document.getElementById('watermarkGalleryTitle');
    const status = document.getElementById('watermarkGalleryStatus');
    const photos = document.getElementById('watermarkGalleryPhotos');
    const more = document.getElementById('watermarkMorePhotos');
    let pins = null;
    let searchOpen = false;
    let session = null;
    let revision = 0;
    let entryRevision = 0;
    let gallery = null;

    function isCurrentSession(user = getUser()) {
        return !!session && !!user && !user.must_change_password &&
            session.id === user.id && session.username === user.username && session.role === user.role;
    }

    function canFilterOwners() {
        return isCurrentSession() && session.username === 'admin' && session.role === 'admin';
    }

    function clearMarkers() {
        if (pins?.length) getMap()?.remove(pins.map(pin => pin.marker));
        pins = null;
    }

    function closeSearch() {
        searchOpen = false;
        searchResults.hidden = true;
        searchResults.replaceChildren();
    }

    function resetSearch() {
        searchInput.value = '';
        closeSearch();
    }

    function renderSearchResults() {
        const keyword = searchInput.value.trim().toLowerCase();
        searchResults.replaceChildren();
        searchResults.hidden = !searchOpen || !keyword || !pins || !isCurrentSession();
        if (searchResults.hidden) return;

        const request = revision;
        for (const { point, position, button } of pins) {
            if (!point.name.toLowerCase().includes(keyword)) continue;
            const result = document.createElement('button');
            result.type = 'button';
            result.className = 'search-result-item';
            const name = document.createElement('span');
            name.className = 'result-name';
            name.textContent = point.name;
            const meta = document.createElement('span');
            meta.className = 'result-meta';
            meta.textContent = `${point.username} · ${point.photo_count} 张水印照片`;
            result.append(name, meta);
            result.addEventListener('click', () => {
                if (request !== revision || searchResults.hidden || !isCurrentSession()) return;
                const map = getMap();
                if (!map) return;
                const focusZoom = Math.max(3, (map.getMaxZoom?.() ?? 18) - 3);
                map.setZoom(Math.max(map.getZoom(), focusZoom));
                map.setCenter(position);
                closeSearch();
                button.focus({ preventScroll: true });
            });
            searchResults.append(result);
        }
        if (!searchResults.childElementCount) {
            const empty = document.createElement('p');
            empty.setAttribute('role', 'status');
            empty.textContent = '未找到匹配的水印点位';
            searchResults.append(empty);
        }
    }

    function closeGallery() {
        gallery = null;
        if (dialog.open) dialog.close();
        photos.replaceChildren();
        title.textContent = '水印照片';
        status.textContent = '';
        more.hidden = true;
    }

    async function loadOwners(entry) {
        try {
            const { owners } = await api.getWatermarkOwners();
            if (entry !== entryRevision || !canFilterOwners()) return;
            owner.replaceChildren(new Option('全部', ''), ...owners.map(item => new Option(item.username, item.id)));
        } catch (err) {
            if (entry === entryRevision && canFilterOwners()) notify(`加载拍摄者失败：${err.message}`, 'error');
        } finally {
            if (entry === entryRevision && canFilterOwners()) owner.disabled = false;
        }
    }

    function makePin(point, request) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'watermark-pin';
        button.setAttribute('aria-label', `${point.name} · ${point.username} · ${point.photo_count} 张水印照片`);
        button.title = button.getAttribute('aria-label');
        const label = document.createElement('span');
        label.className = 'watermark-pin-label';
        label.textContent = point.name;
        button.append(label);
        button.addEventListener('click', event => {
            event.stopPropagation();
            if (isCurrentSession() && request === revision) {
                closeSearch();
                openGallery(point);
            }
        });
        const position = toMapCoordinates(point.lng, point.lat);
        const marker = new AMap.Marker({ position, anchor: 'bottom-center', content: button, draggable: false });
        return { point, position, button, marker };
    }

    async function refreshPoints() {
        if (!isCurrentSession()) return;
        const ownerId = canFilterOwners() ? owner.value || undefined : undefined;
        const request = ++revision;
        clearMarkers();
        renderSearchResults();
        mapStatus.textContent = '正在加载水印点位…';
        try {
            const { points } = await api.getWatermarkPoints(ownerId);
            if (!isCurrentSession() || request !== revision) return;
            const map = getMap();
            if (map) {
                const nextPins = points.map(point => makePin(point, request));
                if (nextPins.length) map.add(nextPins.map(pin => pin.marker));
                pins = nextPins;
            }
            renderSearchResults();
            if (gallery && !points.some(point => point.id === gallery.pointId)) {
                closeGallery();
                (ownerFilter.hidden ? searchForm.querySelector('button[type="submit"]') : owner).focus();
            }
            mapStatus.textContent = points.length === 0 ? '暂无水印点位' : !map ? '地图不可用' : '';
        } catch (err) {
            if (isCurrentSession() && request === revision) mapStatus.textContent = `加载失败：${err.message}`;
        }
    }

    function renderPhoto(photo, view) {
        const item = document.createElement('li');
        const fileUrl = `/api/watermarks/photos/${encodeURIComponent(photo.id)}/file`;
        const link = document.createElement('a');
        link.href = fileUrl;
        link.target = '_blank';
        link.rel = 'noopener';
        const image = document.createElement('img');
        image.src = fileUrl;
        image.loading = 'lazy';
        image.alt = `水印照片：${photo.note}`;
        link.append(image);
        const caption = document.createElement('p');
        const captured = new Date(photo.captured_at);
        caption.textContent = `${photo.note} · ${captured.toLocaleString('zh-CN')}`;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'action-btn';
        remove.textContent = '删除云端照片';
        remove.addEventListener('click', async () => {
            if (!isCurrentSession() || gallery !== view || !window.confirm('确认删除此云端照片？不会删除手机相册中的照片。')) return;
            const deletionSession = session;
            remove.disabled = true;
            try {
                await api.deleteWatermarkPhoto(photo.id);
                if (gallery === view) {
                    view.deleted.add(photo.id);
                    item.remove();
                    status.textContent = photos.childElementCount ? '已删除云端照片' : '当前没有已加载的照片';
                }
                if (session === deletionSession) await refreshPoints();
            } catch (err) {
                if (gallery === view) notify(`删除失败：${err.message}`, 'error');
                remove.disabled = false;
            }
        });
        item.append(link, caption, remove);
        return item;
    }

    async function loadPage(view) {
        more.disabled = true;
        status.textContent = '正在加载照片…';
        try {
            const data = await api.getWatermarkPhotos(view.pointId, view.cursor);
            if (gallery !== view) return;
            photos.append(...data.photos.filter(photo => !view.deleted.has(photo.id)).map(photo => renderPhoto(photo, view)));
            view.cursor = data.next_cursor;
            more.hidden = !view.cursor;
            status.textContent = photos.childElementCount ? '' : '暂无照片';
        } catch (err) {
            if (gallery !== view) return;
            status.textContent = `加载照片失败：${err.message}`;
            more.hidden = false;
            more.textContent = '重试';
            return;
        } finally {
            if (gallery === view) more.disabled = false;
        }
        more.textContent = '加载更多';
    }

    function openGallery(point) {
        closeGallery();
        gallery = { pointId: point.id, cursor: null, deleted: new Set() };
        title.textContent = `${point.name} · ${point.username}`;
        dialog.showModal();
        loadPage(gallery);
    }

    owner.addEventListener('change', () => {
        if (!canFilterOwners() || owner.disabled) return;
        closeGallery();
        refreshPoints();
    });
    searchForm.addEventListener('submit', event => {
        event.preventDefault();
        if (!isCurrentSession()) return;
        searchOpen = true;
        renderSearchResults();
    });
    searchInput.addEventListener('input', () => {
        if (searchOpen) renderSearchResults();
    });
    searchForm.addEventListener('keydown', event => {
        if (event.key === 'Escape' && searchOpen) {
            event.preventDefault();
            closeSearch();
            searchInput.focus();
        }
    });
    document.addEventListener('click', event => {
        // The superadmin can change the owner while retaining an open search.
        if (searchOpen && !searchForm.contains(event.target) && !ownerFilter.contains(event.target)) closeSearch();
    });
    dialog.querySelector('.watermark-gallery-close').addEventListener('click', closeGallery);
    dialog.addEventListener('cancel', event => { event.preventDefault(); closeGallery(); });
    more.addEventListener('click', () => { if (gallery && !more.disabled) loadPage(gallery); });

    function leave() {
        if (!session) return;
        session = null;
        revision++;
        entryRevision++;
        closeGallery();
        clearMarkers();
        resetSearch();
        ownerFilter.hidden = true;
        owner.disabled = true;
        owner.replaceChildren(new Option('全部', ''));
        mapStatus.textContent = '';
    }

    return {
        getOwnerId() {
            return canFilterOwners() ? owner.value : undefined;
        },
        load(restoredOwnerId) {
            const user = getUser();
            if (isCurrentSession(user)) return refreshPoints();
            leave();
            if (!user || user.must_change_password) return;
            session = { id: user.id, username: user.username, role: user.role };
            const showOwnerFilter = canFilterOwners();
            ownerFilter.hidden = !showOwnerFilter;
            owner.disabled = true;
            if (!showOwnerFilter) return refreshPoints();
            const entry = ++entryRevision;
            const loadingOwners = loadOwners(entry);
            if (restoredOwnerId) {
                return loadingOwners.then(() => {
                    if (entry !== entryRevision || !canFilterOwners()) return;
                    if (Array.from(owner.options).some(option => option.value === restoredOwnerId)) {
                        owner.value = restoredOwnerId;
                    }
                    return refreshPoints();
                });
            }
            return Promise.all([loadingOwners, refreshPoints()]);
        },
        leave
    };
}
