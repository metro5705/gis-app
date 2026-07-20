const test = require('node:test');
const assert = require('node:assert/strict');

const {
    VIEW_MODES,
    DEFAULT_VIEW_MODE,
    ACCEPTANCE_STATUS_ORDER,
    ACCEPTANCE_STATUS_LABELS,
    normalizeViewMode,
    normalizeAcceptanceStatus
} = require('../lib/acceptance-mode');

test('falls back to construction mode for empty or invalid values', () => {
    assert.deepEqual(VIEW_MODES, ['construction', 'acceptance']);
    assert.equal(DEFAULT_VIEW_MODE, 'construction');
    assert.equal(normalizeViewMode(), 'construction');
    assert.equal(normalizeViewMode(' '), 'construction');
    assert.equal(normalizeViewMode('UNKNOWN'), 'construction');
    assert.equal(normalizeViewMode(' acceptance '), 'acceptance');
    assert.equal(normalizeViewMode('acceptance'), 'acceptance');
    assert.equal(normalizeViewMode('bad', 'ACCEPTANCE'), 'acceptance');
    assert.equal(normalizeViewMode('bad', 'weird'), 'construction');
});

test('normalizes the three fixed acceptance statuses', () => {
    assert.deepEqual(ACCEPTANCE_STATUS_ORDER, [
        'pending_acceptance',
        'rectification_required',
        'accepted'
    ]);
    assert.deepEqual(ACCEPTANCE_STATUS_LABELS, {
        pending_acceptance: '待验收',
        rectification_required: '验收需整改',
        accepted: '验收通过'
    });
    assert.equal(normalizeAcceptanceStatus('pending_acceptance'), 'pending_acceptance');
    assert.equal(normalizeAcceptanceStatus(' PENDING_ACCEPTANCE '), 'pending_acceptance');
    assert.equal(normalizeAcceptanceStatus('rectification_required'), 'rectification_required');
    assert.equal(normalizeAcceptanceStatus('accepted'), 'accepted');
    assert.equal(normalizeAcceptanceStatus('待验收'), 'pending_acceptance');
    assert.equal(normalizeAcceptanceStatus('验收需整改'), 'rectification_required');
    assert.equal(normalizeAcceptanceStatus('验收通过'), 'accepted');
    assert.equal(normalizeAcceptanceStatus(' invalid '), 'pending_acceptance');
    assert.equal(normalizeAcceptanceStatus('bad', '验收通过'), 'accepted');
    assert.equal(normalizeAcceptanceStatus('bad', 'ACCEPTED'), 'accepted');
    assert.equal(normalizeAcceptanceStatus('bad', 'weird'), 'pending_acceptance');
});
