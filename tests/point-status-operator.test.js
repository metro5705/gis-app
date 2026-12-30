const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const pointsRoute = fs.readFileSync(path.join(__dirname, '..', 'routes', 'points.js'), 'utf8');
const adminSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'admin.js'), 'utf8');
const adminHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'admin.html'), 'utf8');
const appSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
const archiveSource = fs.readFileSync(path.join(__dirname, '..', 'lib', 'status-change-archive.js'), 'utf8');

test('progress changes record the operator', () => {
    // 创建（单点 + 批量导入）
    assert.equal((pointsRoute.match(/status_changed_by: req\.user\.username \|\| ''/g) || []).length, 2);
    // 单点改进度
    assert.match(pointsRoute, /updates\.status_changed_by = req\.user\.username \|\| ''/);
    // 批量改进度
    assert.match(pointsRoute, /updates\.status_changed_by = operatorName/);
    assert.match(pointsRoute, /buildBatchStatusUpdates\(point, statusInput, viewMode, now, req\.user\.username\)/);
});

test('missing operators are backfilled from logs then fall back to the creator', () => {
    assert.match(pointsRoute, /const colorChangedBy = new Map\(\)/);
    assert.match(pointsRoute, /colorChangedBy\.set\(pointId, operator\)/);
    assert.match(pointsRoute, /recordColor\(pointId, changes\.color\.to, createdAt, log\.username\)/);
    assert.match(pointsRoute, /creatorNameById\.get\(String\(point\.creator_id \|\| ''\)\)/);
    // 归档日志也带上操作人
    assert.match(archiveSource, /username: String\(row\['用户名'\]/);
});

test('points API exposes status_changed_by', () => {
    assert.match(pointsRoute, /status_changed_by: p\.status_changed_by \|\| \(creator \? creator\.username : ''\)/);
    assert.match(pointsRoute, /status_changed_by: point\.status_changed_by \|\| ''/);
    assert.match(pointsRoute, /status_changed_by: finalPoint\.status_changed_by \|\| ''/);
});

test('acceptance status changes also record their operator', () => {
    assert.equal((pointsRoute.match(/acceptance_changed_by: req\.user\.username \|\| ''/g) || []).length, 2);
    assert.match(pointsRoute, /updates\.acceptance_changed_by = req\.user\.username \|\| ''/);
    assert.match(pointsRoute, /updates\.acceptance_changed_by = operatorName/);
    assert.match(pointsRoute, /acceptance_changed_by: p\.acceptance_changed_by \|\| \(creator \? creator\.username : ''\)/);
    assert.match(pointsRoute, /const acceptanceChangedBy = new Map\(\)/);
});

test('dashboard detail shows the modifier matching the displayed time column', () => {
    assert.match(adminHtml, /detail-creator-column">修改者</);
    assert.match(adminSource, /const operatorField = timeField === 'acceptance_changed_at' \? 'acceptance_changed_by' : 'status_changed_by'/);
    assert.match(adminSource, /point\[operatorField\] \|\| point\.status_changed_by \|\| point\.creator_name/);
});

test('map label visibility uses the same rule in both view modes', () => {
    const start = appSource.indexOf('function updateLabelVisibility()');
    const end = appSource.indexOf('function updateZoomIndicator');
    assert.ok(start > 0 && end > start, 'should locate updateLabelVisibility');
    const body = appSource.slice(start, end);
    assert.match(body, /const shouldHide = !mapDisplayConfig\.always_show_labels/);
    assert.doesNotMatch(body, /viewportCullingEnabled/);
});
