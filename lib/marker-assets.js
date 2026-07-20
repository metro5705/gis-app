const {
    normalizeAcceptanceStatus
} = require('./acceptance-mode');
const {
    resolveUrgencyForColor
} = require('./point-status');

const MARKER_ICON_SIZE = { width: 34, height: 41 };
const MARKER_ANCHOR_RATIO = { x: 0.5, y: 218 / 240 };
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

function getMarkerAssetForUrgency(urgency) {
    return MARKER_ASSET_BY_URGENCY[urgency] || MARKER_ASSET_BY_URGENCY.important;
}

function getMarkerAssetForColor(color) {
    return MARKER_ASSET_BY_COLOR[color] || MARKER_ASSET_BY_URGENCY.important;
}

function getMarkerAssetForAcceptanceStatus(status) {
    return ACCEPTANCE_MARKER_ASSET_BY_STATUS[
        normalizeAcceptanceStatus(status)
    ] || ACCEPTANCE_MARKER_ASSET_BY_STATUS.pending_acceptance;
}

function getMarkerAssetForPoint(point = {}, viewMode = 'construction') {
    const color = point.color;
    return viewMode === 'acceptance'
        ? getMarkerAssetForAcceptanceStatus(point.acceptance_status)
        : ['yellow', 'blue'].includes(color)
        ? getMarkerAssetForUrgency(resolveUrgencyForColor(color, point.urgency))
        : getMarkerAssetForColor(color);
}

function getMarkerOffset(size = MARKER_ICON_SIZE, anchor = MARKER_ANCHOR_RATIO) {
    return {
        x: -Math.round(size.width * anchor.x),
        y: -Math.round(size.height * anchor.y)
    };
}

module.exports = {
    MARKER_ICON_SIZE,
    MARKER_ANCHOR_RATIO,
    MARKER_ASSET_BY_URGENCY,
    MARKER_ASSET_BY_COLOR,
    ACCEPTANCE_MARKER_ASSET_BY_STATUS,
    getMarkerAssetForUrgency,
    getMarkerAssetForColor,
    getMarkerAssetForPoint,
    getMarkerAssetForAcceptanceStatus,
    getMarkerOffset
};
