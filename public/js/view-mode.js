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

    let memoryMode = DEFAULT_MODE;
    let useMemoryMode = false;

    function getViewMode() {
        if (!useMemoryMode) {
            try {
                memoryMode = normalizeViewMode(sessionStorage.getItem(STORAGE_KEY));
            } catch {
                useMemoryMode = true;
            }
        }
        return memoryMode;
    }

    function setViewMode(value) {
        memoryMode = normalizeViewMode(value);
        if (!useMemoryMode) {
            try {
                sessionStorage.setItem(STORAGE_KEY, memoryMode);
            } catch {
                useMemoryMode = true;
            }
        }
        return memoryMode;
    }

    window.PointViewMode = {
        STORAGE_KEY,
        DEFAULT_MODE,
        ACCEPTANCE_STATUS_ORDER,
        ACCEPTANCE_STATUS_LABELS,
        normalizeViewMode,
        getViewMode,
        setViewMode,
        isAcceptanceMode(value) {
            return normalizeViewMode(value || getViewMode()) === 'acceptance';
        }
    };
})();
