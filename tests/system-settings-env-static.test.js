const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(
    path.join(__dirname, '..', 'lib', 'system-settings.js'),
    'utf8'
);
const routeSource = fs.readFileSync(
    path.join(__dirname, '..', 'routes', 'settings.js'),
    'utf8'
);
const adminSource = fs.readFileSync(
    path.join(__dirname, '..', 'public', 'admin.html'),
    'utf8'
);
const settingsUiSource = fs.readFileSync(
    path.join(__dirname, '..', 'public', 'js', 'settings.js'),
    'utf8'
);

test('Amap Web credentials are read from environment variables', () => {
    assert.match(source, /process\.env\.AMAP_WEB_KEY/);
    assert.match(source, /process\.env\.AMAP_WEB_SECURITY_CODE/);
    assert.doesNotMatch(source, /\*\*\*REMOVED\*\*\*/);
    assert.doesNotMatch(
        source,
        /const\s+DEFAULT_AMAP_(?:KEY|SECURITY_CODE)\s*=\s*['"][A-Za-z0-9_-]{20,}['"]/
    );
});

test('Amap Web credentials are not persisted or editable in the admin console', () => {
    assert.match(source, /\$set:\s*\{\s*amap:\s*\{\s*key:\s*'',\s*security_code:\s*''\s*\}\s*\}/);
    assert.match(source, /settings\.compactDatafile\(\)/);
    assert.doesNotMatch(source, /updateAmapSettings/);
    assert.match(routeSource, /AMAP_WEB_KEY 和 AMAP_WEB_SECURITY_CODE 环境变量/);
    assert.match(routeSource, /res\.status\(409\)/);
    assert.doesNotMatch(adminSource, /id="amapSettingsForm"|id="amapKeyInput"|id="amapSecurityInput"/);
    assert.doesNotMatch(settingsUiSource, /handleAmapSubmit|updateAmapSettings/);
});
