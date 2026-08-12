const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
const indexHtml = read('public', 'index.html');
const adminHtml = read('public', 'admin.html');
const appJs = read('public', 'js', 'app.js');
const adminJs = read('public', 'js', 'admin.js');
const pointsRoute = read('routes', 'points.js');

test('point media sections can add an image from the clipboard', () => {
    assert.match(indexHtml, /id="pasteBeforeMediaBtn"[^>]*>从剪贴板添加/);
    assert.match(indexHtml, /id="pasteAfterMediaBtn"[^>]*>从剪贴板添加/);
    assert.match(indexHtml, /id="pasteAcceptanceMediaBtn"[^>]*>从剪贴板添加/);
    assert.ok((indexHtml.match(/class="upload-btn clipboard-image-btn"[^>]*>从剪贴板添加/g) || []).length >= 3);
    assert.match(appJs, /navigator\.clipboard\.read\(\)/);
    assert.match(appJs, /item\.getType\(imageType\)/);
    assert.match(appJs, /new File\(\[blob\]/);
    assert.match(appJs, /handlePendingClipboardImage\(stage\)/);
    assert.match(appJs, /handleDetailClipboardImage\(pointId, normalizedStage\)/);
});

test('automatic logout closes point details and the point editor', () => {
    const logoutSource = appJs.slice(appJs.indexOf('async function logout()'), appJs.indexOf('// Load points'));
    assert.match(logoutSource, /closeAllDetailWindows\(\)/);
    assert.match(logoutSource, /closeEditWindow\(\)/);
    assert.match(appJs, /autoLogoutTimer = setTimeout\([\s\S]*logout\(\)/);
});

test('map and admin themes synchronize from the same saved theme', () => {
    assert.match(adminHtml, /localStorage\.getItem\('theme'\) \|\| 'light'/);
    assert.match(appJs, /function applyTheme\(theme/);
    assert.match(appJs, /map\.setMapStyle\(normalizedTheme === 'light'/);
    assert.match(appJs, /window\.addEventListener\('pageshow', initTheme\)/);
    assert.match(appJs, /window\.addEventListener\('storage'/);
    assert.match(adminJs, /function syncThemeFromStorage\(\)/);
    assert.match(adminJs, /window\.addEventListener\('pageshow', syncThemeFromStorage\)/);
    assert.match(adminJs, /window\.addEventListener\('storage'/);
});

test('new point coordinates are limited to the inclusive -180 to 180 range', () => {
    assert.match(indexHtml, /id="pointLng"[^>]*min="-180"[^>]*max="180"/);
    assert.match(indexHtml, /id="pointLat"[^>]*min="-180"[^>]*max="180"/);
    assert.match(appJs, /parsedValue >= -180 && parsedValue <= 180/);
    assert.match(appJs, /经纬度只允许录入 -180 到 180 之间的值/);
    assert.match(pointsRoute, /function parseCoordinateWithinAllowedRange/);
    assert.match(pointsRoute, /Longitude and latitude must be between -180 and 180/);
    assert.match(pointsRoute, /lng: parsedLng/);
    assert.match(pointsRoute, /lat: parsedLat/);
});
