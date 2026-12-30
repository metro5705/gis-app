// A tab-local handoff; only an opaque key is passed between the two pages.
(function () {
    const PARAM = 'map_return';
    const STORAGE_KEY = 'gis_map_return';
    const RELOAD_STORAGE_KEY = 'gis_map_reload';
    const KEY_PATTERN = /^[a-f0-9]{32}$/;

    function newKey() {
        return Array.from(crypto.getRandomValues(new Uint32Array(4)),
            value => value.toString(16).padStart(8, '0')).join('');
    }

    function inRange(value, min, max) {
        return Number.isFinite(value) && value >= min && value <= max;
    }

    function validFilters(filters) {
        const stringList = list => Array.isArray(list) && list.every(value => typeof value === 'string');
        return filters && ['progress', 'urgency', 'batch'].every(key => stringList(filters[key])) &&
            (filters.tags === undefined || stringList(filters.tags));
    }

    function validPosition(camera) {
        return camera && inRange(camera.lng, -180, 180) && inRange(camera.lat, -90, 90) &&
            inRange(camera.zoom, 2, 20) &&
            (camera.rotation === undefined || inRange(camera.rotation, 0, 360));
    }

    function validCamera(camera) {
        return validPosition(camera) &&
            (camera.mode === 'construction' || camera.mode === 'acceptance') &&
            typeof camera.watermark === 'boolean' &&
            (camera.ownerId === undefined || typeof camera.ownerId === 'string') &&
            (camera.filters === undefined || validFilters(camera.filters));
    }

    function readSnapshot(key) {
        if (!KEY_PATTERN.test(key || '')) return null;
        try {
            const snapshot = JSON.parse(sessionStorage.getItem(STORAGE_KEY));
            return snapshot?.key === key && validCamera(snapshot.camera) ? snapshot : null;
        } catch {
            return null;
        }
    }

    function returnKey(url) {
        const keys = url.searchParams.getAll(PARAM);
        return keys.length === 1 ? keys[0] : null;
    }

    window.MapReturnState = {
        prepareReload() {
            if (KEY_PATTERN.test(history.state?.mapReloadKey || '')) return;
            try {
                history.replaceState({ ...history.state, mapReloadKey: newKey() }, '');
            } catch { /* history updates may be unavailable */ }
        },

        saveForReload(userId, camera) {
            const key = history.state?.mapReloadKey;
            if (!userId || !key || !validPosition(camera)) return;
            try {
                // On reload the new document may not see history writes made during pagehide.
                sessionStorage.setItem(RELOAD_STORAGE_KEY, JSON.stringify({ key, userId, camera }));
            } catch { /* storage may be unavailable */ }
        },

        restoreOnReload(userId) {
            if (!userId || performance.getEntriesByType('navigation')[0]?.type !== 'reload' ||
                new URL(location.href).searchParams.has('focus')) return null;
            const key = history.state?.mapReloadKey;
            if (!KEY_PATTERN.test(key || '')) return null;
            try {
                const snapshot = JSON.parse(sessionStorage.getItem(RELOAD_STORAGE_KEY));
                return snapshot?.key === key && snapshot.userId === userId && validPosition(snapshot.camera) ? snapshot.camera : null;
            } catch {
                return null;
            }
        },

        save(userId, camera, consoleHref) {
            if (!userId || !validCamera(camera)) return null;
            try {
                const url = new URL(consoleHref, location.href);
                if (url.origin !== location.origin || url.pathname !== '/admin.html') return null;
                const key = newKey();
                sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ key, userId, camera }));
                history.replaceState({ ...history.state, mapReturnKey: key }, '');
                url.searchParams.set(PARAM, key);
                return url.pathname + url.search + url.hash;
            } catch {
                return null;
            }
        },

        returnHref() {
            const key = returnKey(new URL(location.href));
            return readSnapshot(key) ? `/?${PARAM}=${key}` : '/';
        },

        restore(userId, persisted = false) {
            const url = new URL(location.href);
            let key = null;
            if (url.searchParams.has(PARAM)) {
                key = returnKey(url);
                url.searchParams.delete(PARAM);
                history.replaceState(history.state, '', url.pathname + url.search + url.hash);
            } else if (persisted || performance.getEntriesByType('navigation')[0]?.type === 'back_forward') {
                key = history.state?.mapReturnKey;
            }
            // Console point location is an independent navigation and always takes precedence.
            if (!userId || url.searchParams.has('focus')) return null;
            const snapshot = readSnapshot(key);
            return snapshot?.userId === userId ? snapshot.camera : null;
        }
    };
})();
