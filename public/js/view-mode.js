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

    function setViewMode(value) {
        const mode = normalizeViewMode(value);
        sessionStorage.setItem(STORAGE_KEY, mode);
        return mode;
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
