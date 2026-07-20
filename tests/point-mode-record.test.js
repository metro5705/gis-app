const test = require('node:test');
const assert = require('node:assert/strict');

const {
    buildPointCreateModeFields,
    buildPointUpdateModeFields,
    getPointVisibilityQuery,
    getPointConstructionFallbackFields
} = require('../lib/point-mode-record');

test('buildPointCreateModeFields defaults construction-mode points to construction visibility and pending acceptance', () => {
    assert.deepEqual(
        buildPointCreateModeFields({ viewMode: 'construction', color: 'blue' }),
        {
            acceptance_status: 'pending_acceptance',
            visible_in_construction: true,
            visible_in_acceptance: false
        }
    );
});

test('buildPointCreateModeFields exposes completed construction-mode points in acceptance mode too', () => {
    assert.deepEqual(
        buildPointCreateModeFields({ viewMode: 'construction', color: 'green' }),
        {
            acceptance_status: 'pending_acceptance',
            visible_in_construction: true,
            visible_in_acceptance: true
        }
    );
});

test('buildPointCreateModeFields keeps acceptance-mode points hidden from construction by default', () => {
    assert.deepEqual(
        buildPointCreateModeFields({ viewMode: 'acceptance', color: 'green' }),
        {
            acceptance_status: 'pending_acceptance',
            visible_in_construction: false,
            visible_in_acceptance: true
        }
    );
});

test('buildPointUpdateModeFields auto-enables acceptance visibility when a construction point becomes completed', () => {
    assert.deepEqual(
        buildPointUpdateModeFields(
            {
                color: 'blue',
                visible_in_construction: true,
                visible_in_acceptance: false,
                acceptance_status: 'pending_acceptance'
            },
            { color: 'green' },
            'construction'
        ),
        {
            visible_in_construction: true,
            visible_in_acceptance: true,
            acceptance_status: 'pending_acceptance'
        }
    );
});

test('buildPointUpdateModeFields does not auto-clear acceptance visibility when construction leaves completed', () => {
    assert.deepEqual(
        buildPointUpdateModeFields(
            {
                color: 'green',
                visible_in_construction: true,
                visible_in_acceptance: true,
                acceptance_status: 'accepted'
            },
            { color: 'blue' },
            'construction'
        ),
        {
            visible_in_construction: true,
            visible_in_acceptance: true,
            acceptance_status: 'accepted'
        }
    );
});

test('buildPointUpdateModeFields honors explicit construction-mode acceptance visibility changes', () => {
    assert.deepEqual(
        buildPointUpdateModeFields(
            {
                color: 'green',
                visible_in_construction: true,
                visible_in_acceptance: true,
                acceptance_status: 'pending_acceptance'
            },
            { visible_in_acceptance: false },
            'construction'
        ),
        {
            visible_in_construction: true,
            visible_in_acceptance: false,
            acceptance_status: 'pending_acceptance'
        }
    );
});

test('buildPointUpdateModeFields keeps acceptance defaults and normalizes acceptance status in acceptance mode', () => {
    assert.deepEqual(
        buildPointUpdateModeFields(
            {
                color: 'blue',
                visible_in_construction: false,
                visible_in_acceptance: undefined,
                acceptance_status: 'pending_acceptance'
            },
            { acceptance_status: 'accepted' },
            'acceptance'
        ),
        {
            visible_in_construction: false,
            visible_in_acceptance: true,
            acceptance_status: 'accepted'
        }
    );
});

test('buildPointUpdateModeFields falls back to the existing acceptance status in acceptance mode', () => {
    assert.deepEqual(
        buildPointUpdateModeFields(
            {
                color: 'green',
                visible_in_construction: true,
                visible_in_acceptance: false,
                acceptance_status: 'rectification_required'
            },
            {},
            'acceptance'
        ),
        {
            visible_in_construction: true,
            visible_in_acceptance: false,
            acceptance_status: 'rectification_required'
        }
    );
});

test('buildPointUpdateModeFields lets construction-origin acceptance points change acceptance visibility', () => {
    assert.deepEqual(
        buildPointUpdateModeFields(
            {
                color: 'green',
                visible_in_construction: true,
                visible_in_acceptance: true,
                acceptance_status: 'pending_acceptance'
            },
            { visible_in_acceptance: false },
            'acceptance'
        ),
        {
            visible_in_construction: true,
            visible_in_acceptance: false,
            acceptance_status: 'pending_acceptance'
        }
    );
});

test('buildPointUpdateModeFields keeps acceptance-origin point visibility locked in acceptance mode', () => {
    assert.deepEqual(
        buildPointUpdateModeFields(
            {
                color: 'blue',
                visible_in_construction: false,
                visible_in_acceptance: true,
                acceptance_status: 'pending_acceptance'
            },
            { visible_in_acceptance: false },
            'acceptance'
        ),
        {
            visible_in_construction: false,
            visible_in_acceptance: true,
            acceptance_status: 'pending_acceptance'
        }
    );
});

test('getPointVisibilityQuery returns the visibility flag for each supported mode', () => {
    assert.deepEqual(getPointVisibilityQuery('construction'), { visible_in_construction: true });
    assert.deepEqual(getPointVisibilityQuery('acceptance'), { visible_in_acceptance: true });
    assert.deepEqual(getPointVisibilityQuery('unexpected'), { visible_in_construction: true });
});

test('getPointConstructionFallbackFields forces acceptance-mode creates to use a safe hidden construction fallback', () => {
    assert.deepEqual(
        getPointConstructionFallbackFields({
            viewMode: 'acceptance',
            color: 'green'
        }),
        {
            color: 'blue',
            urgency: 'minor',
            completed_at: null
        }
    );
});

test('getPointConstructionFallbackFields defaults construction-mode creates to pending dispatch', () => {
    const completedAt = new Date('2026-04-10T00:00:00.000Z');

    assert.deepEqual(
        getPointConstructionFallbackFields({
            viewMode: 'construction',
            color: 'green',
            createdAt: completedAt
        }),
        {
            color: 'green',
            urgency: 'minor',
            completed_at: completedAt
        }
    );
});

test('getPointConstructionFallbackFields keeps construction-mode create state and requested dispatch status', () => {
    const completedAt = new Date('2026-04-10T00:00:00.000Z');

    assert.deepEqual(
        getPointConstructionFallbackFields({
            viewMode: 'construction',
            color: 'green',
            urgency: 'urgent',
            createdAt: completedAt
        }),
        {
            color: 'green',
            urgency: 'urgent',
            completed_at: completedAt
        }
    );
});
