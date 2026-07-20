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

function normalizeViewModeValue(value) {
    return String(value || '').trim().toLowerCase();
}

function normalizeAcceptanceStatusValue(value) {
    return String(value || '').trim();
}

function resolveAcceptanceStatusToken(value) {
    const text = normalizeAcceptanceStatusValue(value);
    const lower = text.toLowerCase();

    if (ACCEPTANCE_STATUS_ORDER.includes(lower)) {
        return lower;
    }

    return ACCEPTANCE_STATUS_LABEL_TO_VALUE[text];
}

function normalizeViewMode(value, fallback = DEFAULT_VIEW_MODE) {
    const mode = normalizeViewModeValue(value);
    const normalizedFallback = VIEW_MODES.includes(normalizeViewModeValue(fallback))
        ? normalizeViewModeValue(fallback)
        : DEFAULT_VIEW_MODE;
    return VIEW_MODES.includes(mode) ? mode : normalizedFallback;
}

function normalizeAcceptanceStatus(value, fallback = 'pending_acceptance') {
    const resolvedValue = resolveAcceptanceStatusToken(value);
    const normalizedFallback = resolveAcceptanceStatusToken(fallback);

    if (resolvedValue) {
        return resolvedValue;
    }

    return normalizedFallback || 'pending_acceptance';
}

module.exports = {
    VIEW_MODES,
    DEFAULT_VIEW_MODE,
    ACCEPTANCE_STATUS_ORDER,
    ACCEPTANCE_STATUS_LABELS,
    normalizeViewMode,
    normalizeAcceptanceStatus
};
