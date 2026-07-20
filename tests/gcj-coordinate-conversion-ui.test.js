const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');

test('add point form exposes a GCJ-02 to WGS84 conversion checkbox below latitude', () => {
    const latitudeInputIndex = indexHtml.indexOf('id="pointLat"');
    const checkboxIndex = indexHtml.indexOf('id="convertGcjToWgs"');

    assert.notEqual(latitudeInputIndex, -1);
    assert.notEqual(checkboxIndex, -1);
    assert.ok(checkboxIndex > latitudeInputIndex);
    assert.match(indexHtml, /将GCJ-02坐标转换为WGS84坐标/);
});

test('app binds the conversion checkbox to immediate coordinate conversion', () => {
    assert.match(appJs, /convertGcjToWgs/);
    assert.match(appJs, /handleGcjToWgsCheckboxChange/);
    assert.match(appJs, /addEventListener\('change',\s*handleGcjToWgsCheckboxChange\)/);
    assert.match(appJs, /gcj02towgs84\(\s*parsedLng,\s*parsedLat\s*\)/);
});

test('conversion checkbox can be unchecked to restore original coordinates', () => {
    assert.match(appJs, /gcjConversionOriginalCoordinates/);
    assert.match(appJs, /restoreGcjConversionOriginalCoordinates/);
    assert.match(appJs, /if \(!checkbox\.checked\)/);
    const conversionHandler = appJs.slice(
        appJs.indexOf('function handleGcjToWgsCheckboxChange'),
        appJs.indexOf('function resetGcjConversionOnCoordinateEdit')
    );
    assert.doesNotMatch(conversionHandler, /checkbox\.disabled = true/);
});
