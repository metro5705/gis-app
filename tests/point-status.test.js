const test = require('node:test');
const assert = require('node:assert/strict');

const {
    ACCEPTANCE_STATUS_ORDER,
    ACCEPTANCE_STATUS_LABELS,
    URGENCY_LABELS,
    STATUS_COLOR_TOKENS,
    getAcceptanceStatusLabel,
    normalizeAcceptanceStatus,
    normalizeColorValue,
    normalizeUrgencyValue,
    isUrgencyEnabledColor,
    resolveUrgencyForColor,
    isCompletedColor
} = require('../lib/point-status');

test('uses dispatch status labels and defaults to pending dispatch', () => {
    assert.deepEqual(URGENCY_LABELS, {
        urgent: '建设派单',
        important: '维护派单',
        minor: '待派单',
        none: '待派单',
        deferred: '待派单',
        temporary: '待派单'
    });
    assert.equal(normalizeUrgencyValue(undefined), 'minor');
    assert.equal(normalizeUrgencyValue('建设派单'), 'urgent');
    assert.equal(normalizeUrgencyValue('维护派单'), 'important');
    assert.equal(normalizeUrgencyValue('待派单'), 'minor');
});

test('normalizes the new temporary status label', () => {
    assert.equal(normalizeColorValue('临时处理'), 'temporary');
});

test('does not force dispatch status from progress color', () => {
    assert.equal(resolveUrgencyForColor('green', 'urgent'), 'urgent');
    assert.equal(resolveUrgencyForColor('red', 'important'), 'important');
    assert.equal(resolveUrgencyForColor('temporary', 'minor'), 'minor');
    assert.equal(resolveUrgencyForColor('blue', undefined), 'minor');
});

test('dispatch status is editable for every progress color', () => {
    assert.equal(isUrgencyEnabledColor('green'), true);
    assert.equal(isUrgencyEnabledColor('yellow'), true);
    assert.equal(isUrgencyEnabledColor('blue'), true);
    assert.equal(isUrgencyEnabledColor('temporary'), true);
    assert.equal(isUrgencyEnabledColor('red'), true);
});

test('recognizes completed status by progress color', () => {
    assert.equal(isCompletedColor('green'), true);
    assert.equal(isCompletedColor('temporary'), false);
});

test('exposes visual tokens for all five progress statuses', () => {
    assert.deepEqual(STATUS_COLOR_TOKENS, {
        green: 'var(--point-green)',
        yellow: 'var(--point-yellow)',
        blue: 'var(--point-blue)',
        temporary: 'var(--point-temporary)',
        red: 'var(--point-red)'
    });
});

test('re-exports the ordered acceptance status helpers', () => {
    assert.deepEqual(ACCEPTANCE_STATUS_ORDER, [
        'pending_acceptance',
        'rectification_required',
        'accepted'
    ]);
    assert.equal(typeof ACCEPTANCE_STATUS_LABELS.pending_acceptance, 'string');
    assert.equal(typeof ACCEPTANCE_STATUS_LABELS.rectification_required, 'string');
    assert.equal(typeof ACCEPTANCE_STATUS_LABELS.accepted, 'string');
});

test('normalizes and labels acceptance statuses through point-status exports', () => {
    assert.equal(normalizeAcceptanceStatus(ACCEPTANCE_STATUS_LABELS.accepted), 'accepted');
    assert.equal(getAcceptanceStatusLabel('accepted'), ACCEPTANCE_STATUS_LABELS.accepted);
    assert.equal(getAcceptanceStatusLabel('bad-value'), ACCEPTANCE_STATUS_LABELS.pending_acceptance);
});
