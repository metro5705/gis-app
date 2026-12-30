const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const pointsRoute = fs.readFileSync(path.join(__dirname, '..', 'routes', 'points.js'), 'utf8');
const logsRoute = fs.readFileSync(path.join(__dirname, '..', 'routes', 'logs.js'), 'utf8');
const adminSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'admin.js'), 'utf8');

test('point records initialize status_changed_at on create and batch import', () => {
    const matches = pointsRoute.match(/status_changed_at: createdAt/g) || [];
    assert.ok(matches.length >= 2, 'create + batch import should both initialize status_changed_at');
});

test('progress changes stamp status_changed_at for single and batch updates', () => {
    assert.match(pointsRoute, /updates\.status_changed_at = new Date\(\)/);
    assert.match(pointsRoute, /updates\.status_changed_at = now/);
});

test('points API exposes status_changed_at with created_at fallback', () => {
    assert.match(pointsRoute, /function normalizeStatusChangedAt\(value, fallbackCreatedAt\)/);
    assert.match(pointsRoute, /status_changed_at: normalizeStatusChangedAt\(p\.status_changed_at, p\.created_at\)/);
    assert.match(pointsRoute, /status_changed_at: normalizeStatusChangedAt\(point\.status_changed_at, point\.created_at\)/);
    assert.match(pointsRoute, /status_changed_at: normalizeStatusChangedAt\(finalPoint\.status_changed_at, finalPoint\.created_at\)/);
});

test('missing status_changed_at is backfilled from update and batch logs', () => {
    assert.match(pointsRoute, /async function hydratePointStatusChangedDates/);
    assert.match(pointsRoute, /details\.color_changes/);
    assert.match(pointsRoute, /await hydratePointStatusChangedDates\(allPoints\)/);
    // 批量状态日志记录实际发生变更的点位明细
    assert.match(pointsRoute, /color_changes: colorChanges/);
});

test('dashboard detail time column uses 修改时间 for construction progress states', () => {
    assert.match(adminSource, /const usesStatusChangedAt = \['yellow', 'temporary', 'red'\]\.includes\(value\)/);
    assert.match(adminSource, /timeHeader: '修改时间'/);
    assert.match(adminSource, /timeField: 'status_changed_at'/);
    assert.match(adminSource, /const timeValue = point\[timeField\] \|\| point\.created_at/);
});

test('acceptance workload changes are recorded in the point update log', () => {
    assert.match(pointsRoute, /changes\.acceptance_workload = \{/);
    assert.match(logsRoute, /acceptance_workload: '验收工作量'/);
    assert.match(logsRoute, /function formatAcceptanceWorkloadDiff\(from, to\)/);
});

test('acceptance status changes stamp acceptance_changed_at', () => {
    assert.match(pointsRoute, /acceptance_changed_at: createdAt/);
    assert.match(pointsRoute, /updates\.acceptance_changed_at = new Date\(\)/);
    assert.match(pointsRoute, /updates\.acceptance_changed_at = now/);
    assert.match(pointsRoute, /acceptance_changed_at: normalizeStatusChangedAt\(p\.acceptance_changed_at, p\.created_at\)/);
});

test('completed points reuse completed_at as their status change time', () => {
    assert.match(pointsRoute, /if \(!inferred && isCompletedColor\(point\.color\)\) \{/);
    assert.match(pointsRoute, /inferred = normalizeCompletedAtValue\(point\.completed_at\)/);
});

test('archived logs are merged when backfilling status change times', () => {
    assert.match(pointsRoute, /require\('\.\.\/lib\/status-change-archive'\)/);
    assert.match(pointsRoute, /loadStatusChangeArchive\(\)\.forEach/);
});

test('acceptance-mode dashboard shows 修改时间 from acceptance change time', () => {
    assert.match(adminSource, /timeField: 'acceptance_changed_at'/);
    assert.match(adminSource, /const timeField = isAcceptanceMode\(\) \? 'acceptance_changed_at' : 'status_changed_at'/);
});

test('dashboard detail list sorts by the displayed time descending', () => {
    assert.match(adminSource, /function sortPointsByDateField\(points, field = 'created_at'\)/);
    assert.match(adminSource, /return bValue - aValue/);
});
