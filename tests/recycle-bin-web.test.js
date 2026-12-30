const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');

test('admin console exposes an administrator-only recycle bin page', () => {
    const html = read('public', 'admin.html');
    const script = read('public', 'js', 'admin.js');

    assert.match(html, /data-tab="recycleBin" id="recycleBinTabBtn" hidden>回收站/);
    assert.match(html, /id="recycleBinPanel"/);
    assert.match(html, /id="recycleBinTableBody"/);
    assert.match(script, /recycleBinTabBtn\.hidden = currentUser\.role !== 'admin'/);
    assert.match(script, /tabId === 'recycleBin'[\s\S]*currentUser\.role !== 'admin'/);
});

test('admin recycle bin lists deletion metadata and supports restore or permanent deletion', () => {
    const script = read('public', 'js', 'admin.js');
    const api = read('public', 'js', 'api.js');

    assert.match(script, /deleted_by_username/);
    assert.match(script, /formatDateTime\(item\.deleted_at\)/);
    assert.match(script, /recycle-restore-btn/);
    assert.match(script, /recycle-delete-btn/);
    assert.match(script, /永久删除后无法恢复/);
    assert.match(api, /getRecycleBinItems\(/);
    assert.match(api, /restoreRecycleBinItem\(id\)/);
    assert.match(api, /permanentlyDeleteRecycleBinItem\(id\)/);
});

test('admin recycle bin search filters by name, deleter and filename', () => {
    const api = read('public', 'js', 'api.js');
    const admin = read('public', 'js', 'admin.js');
    const html = read('public', 'admin.html');

    assert.match(api, /getRecycleBinItems\(search = ''\)/);
    assert.match(api, /params\.set\('q', search\)/);
    assert.match(admin, /recycleBinSearchInput/);
    assert.match(html, /id="recycleBinSearchInput"/);
    assert.match(html, /搜索点位名称\/删除人\/文件名/);
});

test('admin recycle bin supports selecting items for batch permanent deletion', () => {
    const html = read('public', 'admin.html');
    const script = read('public', 'js', 'admin.js');
    const api = read('public', 'js', 'api.js');

    assert.match(html, /id="selectAllRecycleBinItems"/);
    assert.match(html, /id="batchDeleteRecycleBinBtn"[^>]*>批量永久删除/);
    assert.match(script, /class="recycle-select-checkbox"/);
    assert.match(script, /handleBatchDeleteRecycleBinItems/);
    assert.match(script, /永久删除选中的 \$\{ids\.length\} 个项目/);
    assert.match(api, /permanentlyDeleteRecycleBinItems\(ids\)/);
    assert.match(api, /\/recycle-bin\/batch/);
});
