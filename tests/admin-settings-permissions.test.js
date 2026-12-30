const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '../public/admin.html'), 'utf8');
const script = fs.readFileSync(path.join(__dirname, '../public/js/admin.js'), 'utf8');

test('all seven system settings subsections are collapsed by default', () => {
    const settings = html.match(/<div class="panel-body settings-panel-body">([\s\S]*?)\n            <\/div>\n        <\/div>/)?.[1];
    assert.ok(settings);
    const sections = [...settings.matchAll(/<details class="settings-section(?: [^"]+)?"([^>]*)>\s*<summary><h3>([^<]+)<\/h3><\/summary>/g)];
    assert.deepEqual(sections.map(match => match[2]), [
        '高德地图 API 配置', '点位图标颜色', '点位图标匹配规则',
        '地图显示', '点位批次', '用户及权限管理', '地域标签管理'
    ]);
    for (const [, attributes, heading] of sections) {
        assert.doesNotMatch(attributes, /(?:^|\s)open(?=\s|=|$)/i, heading);
    }
    assert.equal((settings.match(/<\/details>/g) || []).length, sections.length);
    assert.match(settings, /<summary><h3>用户及权限管理<\/h3><\/summary>[\s\S]*?id="addRoleBtn"[\s\S]*?id="addUserBtn"[\s\S]*?id="usersTableBody"/);
    assert.match(settings, /<summary><h3>地域标签管理<\/h3><\/summary>[\s\S]*?id="addRegionForm"/);
    assert.match(settings, /<th>地域权限<\/th>/);
    assert.doesNotMatch(html, /data-tab="users"/);
});

test('system settings header does not display update metadata', () => {
    const header = html.match(/id="settingsPanel">\s*<div class="panel-header">([\s\S]*?)<div class="panel-body settings-panel-body">/)?.[1];
    assert.ok(header);
    assert.doesNotMatch(header, /settingsUpdatedInfo|最近更新/);
});

test('settings tab loads users and remains restricted to administrators', () => {
    assert.match(script, /tabId === 'settings' && \(!currentUser \|\| currentUser\.role !== 'admin'\)/);
    assert.match(script, /else if \(tabId === 'settings'\) \{[\s\S]*?await loadUsers\(\)/);
    assert.match(script, /usersTableBody\.addEventListener\('click'/);
    assert.match(script, /escapeHtml\(\(user\.regions \|\| \[\]\)\.join\('、'\)\)/);
});
