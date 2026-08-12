const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const projectRoot = path.join(__dirname, '..');
const read = (...segments) => fs.readFileSync(path.join(projectRoot, ...segments), 'utf8');

test('mobile config routes forward server-managed Amap configuration to the client', () => {
    const route = read('routes', 'system.js');
    // 公共 config 与已认证 bootstrap 共用 buildMobileConfig(settings, ...)，
    // 其中 settings.amap 由注入的 getPublicSettings / getMobileSettings 提供。
    assert.match(route, /amap:\s*settings\.amap/);
});

test('Android initializes Amap with the Android key from mobile bootstrap only', () => {
    const models = read(
        'gis-app-android', 'app', 'src', 'main', 'java', 'com', 'local',
        'hazardmanagement', 'model', 'ApiModels.kt'
    );
    const build = read('gis-app-android', 'app', 'build.gradle.kts');
    const manifest = read('gis-app-android', 'app', 'src', 'main', 'AndroidManifest.xml');
    const map = read(
        'gis-app-android', 'app', 'src', 'main', 'java', 'com', 'local',
        'hazardmanagement', 'ui', 'AmapComposable.kt'
    );

    assert.match(models, /data class AmapSettings/);
    assert.match(models, /@SerializedName\("android_key"\) val androidKey: String/);
    assert.match(models, /val amap: AmapSettings = AmapSettings\(\)/);
    assert.match(map, /bootstrap\?\.settings\?\.amap\?\.androidKey/);
    assert.match(map, /MapsInitializer\.setApiKey\(androidKey\)[\s\S]*MapView\(context\)/);
    assert.doesNotMatch(build, /AMAP_(?:WEB|ANDROID)_/);
    assert.doesNotMatch(manifest, /com\.amap\.api\.v2\.apikey|AMAP_ANDROID_KEY/);
    assert.doesNotMatch(map, /BuildConfig\.AMAP_ANDROID_KEY/);
});

test('iOS accepts optional Amap Web configuration from mobile bootstrap', () => {
    const models = read(
        'gis-app-ios', 'HazardManagement', 'Models', 'APIModels.swift'
    );

    assert.match(models, /struct AmapWebSettings: Codable/);
    assert.match(models, /var amap: AmapWebSettings\? = nil/);
    assert.match(models, /case securityCode = "security_code"/);
});
