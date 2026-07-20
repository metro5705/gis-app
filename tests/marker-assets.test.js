const test = require('node:test');
const assert = require('node:assert/strict');

const {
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
} = require('../lib/marker-assets');

test('maps resolved urgency values to the correct SVG files and anchor config', () => {
    assert.deepEqual(MARKER_ICON_SIZE, { width: 34, height: 41 });
    assert.deepEqual(MARKER_ANCHOR_RATIO, { x: 0.5, y: 218 / 240 });
    assert.deepEqual(MARKER_ASSET_BY_URGENCY, {
        urgent: '/assets/markers/pin_magenta.svg',
        important: '/assets/markers/pin_orange.svg',
        minor: '/assets/markers/pin_yellow.svg',
        temporary: '/assets/markers/pin_blue.svg',
        none: '/assets/markers/pin_green.svg',
        deferred: '/assets/markers/pin_gray.svg'
    });
    assert.equal(getMarkerAssetForUrgency('important'), '/assets/markers/pin_orange.svg');
    assert.equal(getMarkerAssetForUrgency('unknown'), '/assets/markers/pin_orange.svg');
});

test('construction point marker assets are selected by progress status', () => {
    assert.deepEqual(MARKER_ASSET_BY_COLOR, {
        green: '/assets/markers/pin_green.svg',
        temporary: '/assets/markers/pin_blue.svg',
        red: '/assets/markers/pin_gray.svg'
    });
    assert.equal(getMarkerAssetForColor('red'), '/assets/markers/pin_gray.svg');
    assert.equal(getMarkerAssetForColor('green'), '/assets/markers/pin_green.svg');
    assert.equal(getMarkerAssetForColor('temporary'), '/assets/markers/pin_blue.svg');
    assert.equal(getMarkerAssetForColor('unknown'), '/assets/markers/pin_orange.svg');
    assert.equal(
        getMarkerAssetForPoint({ color: 'red', urgency: 'urgent' }, 'construction'),
        '/assets/markers/pin_gray.svg'
    );
});

test('waiting cutover and construction point marker assets follow dispatch status', () => {
    assert.equal(
        getMarkerAssetForPoint({ color: 'yellow', urgency: 'urgent' }, 'construction'),
        '/assets/markers/pin_magenta.svg'
    );
    assert.equal(
        getMarkerAssetForPoint({ color: 'yellow', urgency: 'important' }, 'construction'),
        '/assets/markers/pin_orange.svg'
    );
    assert.equal(
        getMarkerAssetForPoint({ color: 'blue', urgency: 'minor' }, 'construction'),
        '/assets/markers/pin_yellow.svg'
    );
    assert.equal(
        getMarkerAssetForPoint({ color: 'blue' }, 'construction'),
        '/assets/markers/pin_yellow.svg'
    );
});

test('calculates icon offset from rendered size and anchor ratios', () => {
    assert.deepEqual(getMarkerOffset(), { x: -17, y: -37 });
});

test('maps acceptance statuses to the correct SVG files', () => {
    assert.deepEqual(ACCEPTANCE_MARKER_ASSET_BY_STATUS, {
        pending_acceptance: '/assets/markers/pin_yellow.svg',
        rectification_required: '/assets/markers/pin_orange.svg',
        accepted: '/assets/markers/pin_green.svg'
    });
    assert.equal(
        getMarkerAssetForAcceptanceStatus('pending_acceptance'),
        '/assets/markers/pin_yellow.svg'
    );
    assert.equal(
        getMarkerAssetForAcceptanceStatus(' 待验收 '),
        '/assets/markers/pin_yellow.svg'
    );
    assert.equal(
        getMarkerAssetForAcceptanceStatus('rectification_required'),
        '/assets/markers/pin_orange.svg'
    );
    assert.equal(
        getMarkerAssetForAcceptanceStatus('accepted'),
        '/assets/markers/pin_green.svg'
    );
    assert.equal(
        getMarkerAssetForAcceptanceStatus('unknown'),
        '/assets/markers/pin_yellow.svg'
    );
});
