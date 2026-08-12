const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
const sha256 = (...parts) => crypto.createHash('sha256')
  .update(fs.readFileSync(path.join(root, ...parts)))
  .digest('hex');

test('Android map converts stored WGS84 points with the AMap GPS converter', () => {
  const map = read(
    'gis-app-android', 'app', 'src', 'main', 'java', 'com', 'local',
    'hazardmanagement', 'ui', 'AmapComposable.kt'
  );
  assert.match(map, /CoordinateConverter\(context\.applicationContext\)/);
  assert.match(map, /from\(CoordinateConverter\.CoordType\.GPS\)/);
  assert.match(map, /wgs84ToAMap\(point\.lng, point\.lat\)/);
  assert.match(map, /wgs84ToAMap\(viewport\.longitude, viewport\.latitude\)/);
});

test('Android labels follow the server zoom threshold independently of point count', () => {
  const policy = read(
    'gis-app-android', 'app', 'src', 'main', 'java', 'com', 'local',
    'hazardmanagement', 'map', 'MapDisplayPolicy.kt'
  );
  assert.match(policy, /fun areLabelsVisible\(zoom: Double, display: MapDisplay\)/);
  assert.match(policy, /display\.alwaysShowLabels\s*\|\|\s*zoom >= display\.labelHideZoomThreshold/);
  assert.doesNotMatch(policy, /areLabelsVisible\(pointCount/);
});

test('Android point media uses a three-column thumbnail grid and iOS-style full-screen controls', () => {
  const ui = read(
    'gis-app-android', 'app', 'src', 'main', 'java', 'com', 'local',
    'hazardmanagement', 'ui', 'HazardApp.kt'
  );
  assert.match(ui, /FlowRow\([\s\S]*maxItemsInEachRow = 3/);
  assert.doesNotMatch(ui, /Text\(media\.filename/);
  assert.match(ui, /Modifier\.align\(Alignment\.TopEnd\)[\s\S]*contentDescription = "删除媒体"/);
  assert.match(ui, /HorizontalPager\(/);
  assert.match(ui, /detectTransformGestures/);
  assert.match(ui, /detectTapGestures\(onDoubleTap/);
  assert.match(ui, /detectVerticalDragGestures/);
  assert.match(ui, /确认删除这个点位？/);
  assert.match(ui, /确认删除这个媒体文件？/);
});

test('Android GCJ conversion is a reversible create-only switch', () => {
  const ui = read(
    'gis-app-android', 'app', 'src', 'main', 'java', 'com', 'local',
    'hazardmanagement', 'ui', 'HazardApp.kt'
  );
  assert.match(ui, /var originalGCJCoordinate[\s\S]*fun setGCJConversionEnabled/);
  assert.match(ui, /if \(existing == null\) \{[\s\S]*Text\("GCJ-02 转 WGS84"[\s\S]*Switch\(/);
  assert.match(ui, /originalGCJCoordinate\?\.let[\s\S]*lngText = lng[\s\S]*latText = lat/);
});

test('Android uses the same app and login logo as iOS', () => {
  const manifest = read('gis-app-android', 'app', 'src', 'main', 'AndroidManifest.xml');
  const ui = read(
    'gis-app-android', 'app', 'src', 'main', 'java', 'com', 'local',
    'hazardmanagement', 'ui', 'HazardApp.kt'
  );
  const androidLogoHash = sha256(
    'gis-app-android', 'app', 'src', 'main', 'res', 'drawable-nodpi', 'app_logo.png'
  );
  const iosLogoHash = sha256(
    'gis-app-ios', 'HazardManagement', 'Resources', 'Assets.xcassets',
    'AppLogo.imageset', 'AppLogo-1024.png'
  );

  assert.equal(androidLogoHash, iosLogoHash);
  assert.match(manifest, /android:icon="@drawable\/app_logo"/);
  assert.match(manifest, /android:roundIcon="@drawable\/app_logo"/);
  assert.match(ui, /painterResource\(R\.drawable\.app_logo\)/);
});

test('Android settings omits privacy and deployment hint copy', () => {
  const ui = read(
    'gis-app-android', 'app', 'src', 'main', 'java', 'com', 'local',
    'hazardmanagement', 'ui', 'HazardApp.kt'
  );
  const settingsStart = ui.indexOf('private fun SettingsScreen');
  const settingsEnd = ui.indexOf('private fun PrivacyPolicyDialog');
  const settings = ui.slice(settingsStart, settingsEnd);

  assert.ok(settingsStart > -1 && settingsEnd > settingsStart);
  assert.doesNotMatch(settings, /隐私|privacy/i);
  assert.doesNotMatch(ui, /局域网部署请填写服务器实际 IP，不要填写 localhost。/);
  assert.doesNotMatch(ui, /建议通过 HTTPS 服务器发布更新。/);
});

test('Android point labels use a lighter black outline', () => {
  const marker = read(
    'gis-app-android', 'app', 'src', 'main', 'java', 'com', 'local',
    'hazardmanagement', 'map', 'WebMarkerBitmapFactory.kt'
  );

  assert.match(marker, /strokeWidth = dp\(2f\)\.toFloat\(\)/);
  assert.doesNotMatch(marker, /strokeWidth = dp\(4f\)\.toFloat\(\)/);
});

test('Android release build enables code and resource shrinking', () => {
  const build = read('gis-app-android', 'app', 'build.gradle.kts');
  assert.match(build, /release \{[\s\S]*isMinifyEnabled = true/);
  assert.match(build, /release \{[\s\S]*isShrinkResources = true/);
  assert.match(build, /signingConfig = if \(hasReleaseSigning\)/);
  assert.match(build, /signingConfigs\.getByName\("release"\)/);
  assert.match(build, /signingConfigs\.getByName\("debug"\)/);
});

test('Android build does not embed Amap credentials', () => {
  const build = read('gis-app-android', 'app', 'build.gradle.kts');
  const manifest = read('gis-app-android', 'app', 'src', 'main', 'AndroidManifest.xml');
  assert.doesNotMatch(build, /AMAP_(?:WEB|ANDROID)_/);
  assert.doesNotMatch(manifest, /com\.amap\.api\.v2\.apikey|AMAP_ANDROID_KEY/);
});

test('Android release keeps Gson API DTO names during R8 optimization', () => {
  const rules = read('gis-app-android', 'app', 'proguard-rules.pro');
  assert.match(rules, /-keep class com\.local\.hazardmanagement\.model\.\*\* \{ \*; \}/);
  assert.match(rules, /-keep class com\.local\.hazardmanagement\.network\.LoginRequest \{ \*; \}/);
  assert.match(rules, /-keep class com\.local\.hazardmanagement\.network\.ChangePasswordRequest \{ \*; \}/);
  assert.match(rules, /-keep class com\.local\.hazardmanagement\.network\.ErrorEnvelope \{ \*; \}/);
});

test('Android package version is 0.0.8', () => {
  const build = read('gis-app-android', 'app', 'build.gradle.kts');
  assert.match(build, /versionCode = 8/);
  assert.match(build, /versionName = "0\.0\.8"/);
});
