const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');

test('Android requests device location and returns raw WGS84 longitude and latitude', () => {
    const manifest = read('gis-app-android', 'app', 'src', 'main', 'AndroidManifest.xml');
    const provider = read(
        'gis-app-android', 'app', 'src', 'main', 'java', 'com', 'local',
        'hazardmanagement', 'ui', 'CurrentLocationProvider.kt'
    );

    assert.match(manifest, /android\.permission\.ACCESS_FINE_LOCATION/);
    assert.match(manifest, /android\.permission\.ACCESS_COARSE_LOCATION/);
    assert.match(provider, /LocationManagerCompat\.getCurrentLocation/);
    assert.match(provider, /Coordinate\(location\.longitude,\s*location\.latitude\)/);
    assert.doesNotMatch(provider, /gcj02ToWgs84|wgs84ToGcj02/);
});

test('Android map shows a location button above add and renders the WGS84 location', () => {
    const ui = read(
        'gis-app-android', 'app', 'src', 'main', 'java', 'com', 'local',
        'hazardmanagement', 'ui', 'HazardApp.kt'
    );
    const map = read(
        'gis-app-android', 'app', 'src', 'main', 'java', 'com', 'local',
        'hazardmanagement', 'ui', 'AmapComposable.kt'
    );

    assert.match(ui, /SmallFloatingActionButton\(onClick = requestMapLocation\)[\s\S]*Icon\(Icons\.Default\.MyLocation, "显示定位"\)[\s\S]*FloatingActionButton\(onClick = \{ formOpen = true \}/);
    assert.match(ui, /currentLocation = currentLocation/);
    assert.match(map, /renderCurrentLocation\(currentLocation\)/);
    assert.match(map, /val coordinate = wgs84ToAMap\(location\.lng, location\.lat\)/);
    assert.match(map, /title\("当前位置"\)/);
});

test('Android new-point form can fill WGS84 coordinates from current location', () => {
    const ui = read(
        'gis-app-android', 'app', 'src', 'main', 'java', 'com', 'local',
        'hazardmanagement', 'ui', 'HazardApp.kt'
    );

    assert.match(ui, /requestFormLocation = rememberWgs84LocationRequester/);
    assert.match(ui, /lngText = String\.format\(Locale\.US, "%.6f", location\.lng\)/);
    assert.match(ui, /latText = String\.format\(Locale\.US, "%.6f", location\.lat\)/);
    assert.match(ui, /if \(existing == null\) \{[\s\S]*Text\("获取当前定位（WGS84）"\)/);
    assert.match(ui, /originalGCJCoordinate = null[\s\S]*convertsGCJToWGS84 = false/);
});
