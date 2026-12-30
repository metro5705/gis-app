const { normalizeViewMode, normalizeAcceptanceStatus } = require('./acceptance-mode');
const {
    normalizeColorValue,
    resolveUrgencyForColor,
    isCompletedColor
} = require('./point-status');

function normalizeBoolean(value, fallback) {
    if (value === undefined || value === null) {
        return fallback;
    }

    return Boolean(value);
}

// 规范化点位批次值（自由文本，去空白）
function normalizeBatch(value) {
    return String(value || '').trim();
}

// 规范化验收问题文本（自由文本，去空白）
function normalizeAcceptanceIssue(value) {
    return String(value || '').trim();
}

function buildPointCreateModeFields({ viewMode, color }) {
    const normalizedViewMode = normalizeViewMode(viewMode);

    if (normalizedViewMode === 'acceptance') {
        return {
            acceptance_status: 'pending_acceptance',
            visible_in_construction: false,
            visible_in_acceptance: true
        };
    }

    return {
        acceptance_status: 'pending_acceptance',
        visible_in_construction: true,
        visible_in_acceptance: isCompletedColor(color)
    };
}

function getPointConstructionFallbackFields({ viewMode, color, urgency, createdAt = new Date() }) {
    const normalizedViewMode = normalizeViewMode(viewMode);

    if (normalizedViewMode === 'acceptance') {
        return {
            color: 'blue',
            urgency: resolveUrgencyForColor('blue', urgency),
            completed_at: null
        };
    }

    const normalizedColor = normalizeColorValue(color, 'blue');
    return {
        color: normalizedColor,
        urgency: resolveUrgencyForColor(normalizedColor, urgency),
        completed_at: isCompletedColor(normalizedColor) ? createdAt : null
    };
}

function buildPointUpdateModeFields(existingPoint = {}, updates = {}, viewMode) {
    const normalizedViewMode = normalizeViewMode(viewMode);
    const acceptanceStatus = normalizeAcceptanceStatus(
        updates.acceptance_status !== undefined
            ? updates.acceptance_status
            : existingPoint.acceptance_status
    );

    if (normalizedViewMode === 'acceptance') {
        const visibleInConstruction = normalizeBoolean(existingPoint.visible_in_construction, false);
        const existingAcceptanceVisibility = normalizeBoolean(existingPoint.visible_in_acceptance, true);
        return {
            acceptance_status: acceptanceStatus,
            visible_in_construction: visibleInConstruction,
            visible_in_acceptance: updates.visible_in_acceptance !== undefined && visibleInConstruction
                ? normalizeBoolean(updates.visible_in_acceptance, existingAcceptanceVisibility)
                : existingAcceptanceVisibility
        };
    }

    const wasCompleted = isCompletedColor(existingPoint.color);
    const isCompleted = isCompletedColor(normalizeColorValue(updates.color, existingPoint.color));
    const existingAcceptanceVisibility = normalizeBoolean(existingPoint.visible_in_acceptance, false);

    return {
        acceptance_status: acceptanceStatus,
        visible_in_construction: normalizeBoolean(existingPoint.visible_in_construction, true),
        // Actual progress transitions take precedence over visibility echoed by edit forms.
        visible_in_acceptance: wasCompleted !== isCompleted
            ? isCompleted
            : normalizeBoolean(updates.visible_in_acceptance, existingAcceptanceVisibility)
    };
}

function getPointVisibilityQuery(viewMode) {
    return normalizeViewMode(viewMode) === 'acceptance'
        ? { visible_in_acceptance: true }
        : { visible_in_construction: true };
}

module.exports = {
    buildPointCreateModeFields,
    buildPointUpdateModeFields,
    getPointVisibilityQuery,
    getPointConstructionFallbackFields,
    normalizeBatch,
    normalizeAcceptanceIssue
};
