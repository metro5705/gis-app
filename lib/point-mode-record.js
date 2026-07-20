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

    const nextColor = updates.color !== undefined ? updates.color : existingPoint.color;
    const existingAcceptanceVisibility = normalizeBoolean(existingPoint.visible_in_acceptance, false);
    const explicitAcceptanceVisibility = updates.visible_in_acceptance !== undefined
        ? normalizeBoolean(updates.visible_in_acceptance, existingAcceptanceVisibility)
        : undefined;

    return {
        acceptance_status: acceptanceStatus,
        visible_in_construction: normalizeBoolean(existingPoint.visible_in_construction, true),
        visible_in_acceptance: explicitAcceptanceVisibility !== undefined
            ? explicitAcceptanceVisibility
            : isCompletedColor(nextColor)
            ? true
            : existingAcceptanceVisibility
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
    getPointConstructionFallbackFields
};
