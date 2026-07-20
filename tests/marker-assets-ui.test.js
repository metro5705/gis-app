const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');

test('map markers use progress status assets for construction points', () => {
    assert.match(appJs, /const MARKER_ASSET_BY_COLOR = \{/);
    assert.match(appJs, /green:\s*'\/assets\/markers\/pin_green\.svg'/);
    assert.match(appJs, /temporary:\s*'\/assets\/markers\/pin_blue\.svg'/);
    assert.match(appJs, /red:\s*'\/assets\/markers\/pin_gray\.svg'/);
    assert.match(appJs, /function getMarkerAssetForColor/);
    assert.match(appJs, /\['yellow',\s*'blue'\]\.includes\(colorValue\)/);
    assert.match(appJs, /getMarkerAssetForUrgency\(resolveUrgencyForColor\(colorValue,\s*point && point\.urgency\)\)/);
    assert.match(appJs, /getMarkerAssetForColor\(colorValue\)/);
});

test('map marker assets use the magenta file name instead of the old red file', () => {
    assert.match(appJs, /pin_magenta\.svg/);
    assert.doesNotMatch(appJs, /pin_red\.svg/);
});
