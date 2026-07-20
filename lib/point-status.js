const {
    ACCEPTANCE_STATUS_ORDER,
    ACCEPTANCE_STATUS_LABELS,
    normalizeAcceptanceStatus
} = require('./acceptance-mode');

const STATUS_ORDER = ['green', 'yellow', 'blue', 'temporary', 'red'];
const STATUS_LABELS = {
    green: '已完工',
    yellow: '待割接',
    blue: '待施工',
    temporary: '临时处理',
    red: '无法完工'
};
const STATUS_COLOR_TOKENS = {
    green: 'var(--point-green)',
    yellow: 'var(--point-yellow)',
    blue: 'var(--point-blue)',
    temporary: 'var(--point-temporary)',
    red: 'var(--point-red)'
};
const VALID_COLORS = [...STATUS_ORDER];
const COLOR_LABEL_TO_VALUE = {
    已完工: 'green',
    待割接: 'yellow',
    待施工: 'blue',
    临时处理: 'temporary',
    无法完工: 'red'
};
const VALID_URGENCY = ['urgent', 'important', 'minor'];
const LEGACY_URGENCY_VALUES = ['none', 'deferred', 'temporary'];
const URGENCY_LABELS = {
    urgent: '建设派单',
    important: '维护派单',
    minor: '待派单',
    none: '待派单',
    deferred: '待派单',
    temporary: '待派单'
};
const URGENCY_LABEL_TO_VALUE = {
    建设派单: 'urgent',
    维护派单: 'important',
    待派单: 'minor',
    紧急: 'urgent',
    重要: 'important',
    次要: 'minor',
    无: 'minor',
    已完成: 'minor',
    已完工: 'minor',
    暂缓: 'minor',
    临时处理: 'minor'
};
const URGENCY_ENABLED_COLORS = new Set(VALID_COLORS);
const FORCED_URGENCY_BY_COLOR = {};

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
    if (!value) return fallback;

    const text = String(value).trim();
    const lower = text.toLowerCase();
    if (VALID_URGENCY.includes(lower)) {
        return lower;
    }
    if (LEGACY_URGENCY_VALUES.includes(lower)) {
        return 'minor';
    }

    return URGENCY_LABEL_TO_VALUE[text] || fallback;
}

function isUrgencyEnabledColor(color) {
    return URGENCY_ENABLED_COLORS.has(normalizeColorValue(color, ''));
}

function resolveUrgencyForColor(color, urgency, fallback = 'minor') {
    const normalizedUrgency = normalizeUrgencyValue(urgency, fallback);
    return VALID_URGENCY.includes(normalizedUrgency) ? normalizedUrgency : fallback;
}

function isCompletedColor(color) {
    return normalizeColorValue(color, '') === 'green';
}

function getAcceptanceStatusLabel(value) {
    const normalizedValue = normalizeAcceptanceStatus(value);
    return ACCEPTANCE_STATUS_LABELS[normalizedValue] || ACCEPTANCE_STATUS_LABELS.pending_acceptance;
}

module.exports = {
    ACCEPTANCE_STATUS_ORDER,
    ACCEPTANCE_STATUS_LABELS,
    STATUS_ORDER,
    STATUS_LABELS,
    STATUS_COLOR_TOKENS,
    VALID_COLORS,
    COLOR_LABEL_TO_VALUE,
    VALID_URGENCY,
    URGENCY_LABELS,
    URGENCY_LABEL_TO_VALUE,
    URGENCY_ENABLED_COLORS,
    FORCED_URGENCY_BY_COLOR,
    normalizeColorValue,
    normalizeUrgencyValue,
    isUrgencyEnabledColor,
    resolveUrgencyForColor,
    isCompletedColor,
    normalizeAcceptanceStatus,
    getAcceptanceStatusLabel
};
