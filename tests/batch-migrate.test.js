const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');

test('后端支持批次用量查询与按批次批量迁移', () => {
    const points = read('routes', 'points.js');
    assert.match(points, /router\.get\('\/batch\/usage',\s*requireRole\('admin'\)/);
    assert.match(points, /router\.put\('\/batch\/migrate',\s*requireRole\('admin'\)/);
    assert.match(points, /normalizeBatch\(req\.query\.name\)/);
    assert.match(points, /points\.update\(\{ _id: point\._id \}, \{ \$set: \{ batch: to \} \}\)/);
});

test('前端批次条目网格化、拖拽排序与删除迁移', () => {
    const settings = read('public', 'js', 'settings.js');
    const api = read('public', 'js', 'api.js');
    const html = read('public', 'admin.html');

    assert.match(settings, /class="batch-chip"/);
    assert.match(settings, /batch-drag-handle/);
    assert.match(settings, /bindBatchDragSort\(\)/);
    assert.match(settings, /handleBatchDelete\(idx\)/);
    assert.match(settings, /api\.getBatchUsage\(name\)/);
    assert.match(settings, /api\.migrateBatch\(pending\.name, target\)/);
    assert.match(api, /async getBatchUsage\(name = ''\)/);
    assert.match(api, /async migrateBatch\(from = '', to = ''\)/);
    assert.match(html, /id="batchMigrateConfirmModal"/);
    assert.match(html, /id="batchMigrateTargetModal"/);
    assert.match(html, /class="settings-actions batch-actions"/);
});
