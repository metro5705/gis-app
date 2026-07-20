const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');

test('main page labels urgency controls as dispatch status', () => {
    assert.match(indexHtml, /派单状态/);
    assert.match(indexHtml, /建设派单/);
    assert.match(indexHtml, /维护派单/);
    assert.match(indexHtml, /待派单/);
    assert.doesNotMatch(indexHtml, /紧急程度/);
});

test('dispatch filter buttons render text and reuse progress button styling', () => {
    assert.match(appJs, /label:\s*'建设派单'/);
    assert.match(appJs, /label:\s*'维护派单'/);
    assert.match(appJs, /label:\s*'待派单'/);
    assert.match(appJs, /class="color-filter urgency-filter/);
    assert.match(appJs, /buildTwoLineLabel\(option\.label\)/);
    const renderFunction = appJs.slice(
        appJs.indexOf('function renderUrgencyFilters'),
        appJs.indexOf('function renderProgressSelect')
    );
    assert.doesNotMatch(renderFunction, /urgency-dot/);
});

test('dispatch status filters default to all options selected', () => {
    assert.match(appJs, /DEFAULT_URGENCY_FILTERS\s*=\s*\[[\s\S]*'urgent'[\s\S]*'important'[\s\S]*'minor'[\s\S]*\]/);
    assert.match(appJs, /let currentUrgencyFilters = new Set\(DEFAULT_URGENCY_FILTERS\)/);
    assert.match(appJs, /function resetUrgencyFiltersForMode/);
    assert.match(appJs, /resetUrgencyFiltersForMode\(nextMode\)/);
});

test('map filters require selected progress and dispatch states before showing points', () => {
    assert.match(appJs, /function hasActiveMapFilterSelection/);
    assert.match(appJs, /currentColorFilters\.size === 0[\s\S]*return false/);
    assert.match(appJs, /!isAcceptanceMode\(\) && currentUrgencyFilters\.size === 0[\s\S]*return false/);
    assert.match(appJs, /function filterVisiblePointsByActiveFilters/);
    assert.match(appJs, /if \(!currentColorFilters\.has\(progressValue\)\)[\s\S]*return false/);
    assert.match(appJs, /if \(!isAcceptanceMode\(\)\)[\s\S]*currentUrgencyFilters\.has\(urgencyValue\)/);

    const loadPointsFunction = appJs.slice(
        appJs.indexOf('async function loadPoints'),
        appJs.indexOf('function getPointFocusZoom')
    );
    assert.match(loadPointsFunction, /if \(!hasActiveMapFilterSelection\(\)\)[\s\S]*clearMarkers\(\)[\s\S]*return/);
    assert.match(loadPointsFunction, /allLoadedPoints\s*=\s*filterVisiblePointsByActiveFilters\(points\)[\s\S]*refreshVisibleMarkers\(\)/);
});
