const test = require('node:test');
const assert = require('node:assert/strict');

const {
    ADVANCED_DELETE_LIMITS,
    getDeletedPointCountFromLog,
    validateAdvancedDeleteOperation
} = require('../lib/advanced-delete-limits');

test('exposes the advanced delete limit constants', () => {
    assert.deepEqual(ADVANCED_DELETE_LIMITS, {
        maxPerOperation: 2,
        minIntervalMs: 60 * 1000,
        maxPerHour: 10,
        rollingWindowMs: 60 * 60 * 1000
    });
});

test('counts deleted points correctly from single and batch delete logs', () => {
    assert.equal(getDeletedPointCountFromLog({ type: 'point_delete', details: {} }), 1);
    assert.equal(getDeletedPointCountFromLog({ type: 'point_batch_delete', details: { deleted_count: 2 } }), 2);
    assert.equal(getDeletedPointCountFromLog({ type: 'point_batch_delete', details: { deleted_count: '3' } }), 3);
    assert.equal(getDeletedPointCountFromLog({ type: 'other', details: { deleted_count: 9 } }), 0);
});

test('always allows admins regardless of delete counts and recent logs', () => {
    const now = new Date('2026-04-02T12:00:00Z');
    assert.deepEqual(
        validateAdvancedDeleteOperation({
            role: 'admin',
            requestedDeleteCount: 99,
            recentLogs: [
                {
                    type: 'point_batch_delete',
                    created_at: new Date('2026-04-02T11:59:45Z'),
                    details: { deleted_count: 8 }
                }
            ],
            now
        }),
        { allowed: true }
    );
});

test('blocks advanced users that try to delete more than two points in one operation', () => {
    const now = new Date('2026-04-02T12:00:00Z');
    assert.equal(
        validateAdvancedDeleteOperation({
            role: 'advanced',
            requestedDeleteCount: 3,
            recentLogs: [],
            now
        }).error,
        '高级用户单次最多删除2个点位'
    );
});

test('blocks advanced users whose last delete operation was within one minute', () => {
    const now = new Date('2026-04-02T12:00:00Z');
    assert.equal(
        validateAdvancedDeleteOperation({
            role: 'advanced',
            requestedDeleteCount: 1,
            recentLogs: [
                {
                    type: 'point_delete',
                    created_at: new Date('2026-04-02T11:59:30Z'),
                    details: {}
                }
            ],
            now
        }).error,
        '高级用户两次删除操作间隔需大于1分钟'
    );
});

test('blocks advanced users that would exceed ten deleted points in a rolling hour', () => {
    const now = new Date('2026-04-02T12:00:00Z');
    assert.equal(
        validateAdvancedDeleteOperation({
            role: 'advanced',
            requestedDeleteCount: 2,
            recentLogs: [
                {
                    type: 'point_batch_delete',
                    created_at: new Date('2026-04-02T11:15:00Z'),
                    details: { deleted_count: 6 }
                },
                {
                    type: 'point_delete',
                    created_at: new Date('2026-04-02T10:58:59Z'),
                    details: {}
                },
                {
                    type: 'point_batch_delete',
                    created_at: new Date('2026-04-02T11:40:00Z'),
                    details: { deleted_count: 3 }
                }
            ],
            now
        }).error,
        '高级用户1小时内最多删除10个点位'
    );
});

test('allows advanced users when all delete limits are satisfied', () => {
    const now = new Date('2026-04-02T12:00:00Z');
    assert.deepEqual(
        validateAdvancedDeleteOperation({
            role: 'advanced',
            requestedDeleteCount: 2,
            recentLogs: [
                {
                    type: 'point_delete',
                    created_at: new Date('2026-04-02T11:58:00Z'),
                    details: {}
                },
                {
                    type: 'point_batch_delete',
                    created_at: new Date('2026-04-02T11:10:00Z'),
                    details: { deleted_count: 2 }
                },
                {
                    type: 'point_batch_delete',
                    created_at: new Date('2026-04-02T10:58:30Z'),
                    details: { deleted_count: 8 }
                }
            ],
            now
        }),
        { allowed: true }
    );
});
