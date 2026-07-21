const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(
    path.join(__dirname, '..', 'lib', 'system-settings.js'),
    'utf8'
);
const configSource = fs.readFileSync(
    path.join(__dirname, '..', 'lib', 'amap-config.js'),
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

test('Amap Web and Android credentials use .env/config.env with process environment fallback', () => {
    assert.match(configSource, /path\.join\(CONFIG_DIRECTORY, 'config\.env'\)/);
    assert.match(configSource, /process\.env/);
    assert.match(source, /readAmapConfig\(\)/);
    assert.doesNotMatch(source, /\*\*\*REMOVED\*\*\*/);
    assert.doesNotMatch(
        source,
        /const\s+DEFAULT_AMAP_(?:KEY|SECURITY_CODE)\s*=\s*['"][A-Za-z0-9_-]{20,}['"]/
    );
});

test('Amap credentials stay out of the database and are editable in the admin console', () => {
    assert.match(source, /\$set:\s*\{\s*amap:\s*\{\s*key:\s*'',\s*security_code:\s*'',\s*android_key:\s*''\s*\}\s*\}/);
    assert.match(source, /settings\.compactDatafile\(\)/);
    assert.match(source, /updateAmapSettings/);
    assert.match(routeSource, /settingsLib\.updateAmapSettings/);
    assert.doesNotMatch(routeSource, /res\.status\(409\)/);
    assert.match(adminSource, /id="amapSettingsForm"/);
    assert.match(adminSource, /id="amapKeyInput"/);
    assert.match(adminSource, /id="amapSecurityInput"/);
    assert.match(adminSource, /id="amapAndroidKeyInput"/);
    assert.match(settingsUiSource, /handleAmapSubmit/);
    assert.match(settingsUiSource, /api\.updateAmapSettings/);
});
