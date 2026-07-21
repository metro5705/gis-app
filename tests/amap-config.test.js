const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { readAmapConfig, updateAmapConfig } = require('../lib/amap-config');

test('Amap config falls back to process values and persists updates in config.env', async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gis-amap-config-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const filePath = path.join(directory, '.env', 'config.env');
    const environment = {
        AMAP_WEB_KEY: 'environment-key',
        AMAP_WEB_SECURITY_CODE: 'environment-security-code',
        AMAP_ANDROID_KEY: 'environment-android-key'
    };

    assert.deepEqual(readAmapConfig(filePath, environment), {
        key: 'environment-key',
        security_code: 'environment-security-code',
        android_key: 'environment-android-key'
    });

    await updateAmapConfig({ key: 'file-key' }, { filePath, environment });
    assert.deepEqual(readAmapConfig(filePath, environment), {
        key: 'file-key',
        security_code: 'environment-security-code',
        android_key: 'environment-android-key'
    });

    await updateAmapConfig(
        { security_code: 'file-security-code', android_key: 'file-android-key' },
        { filePath, environment }
    );
    assert.deepEqual(readAmapConfig(filePath, environment), {
        key: 'file-key',
        security_code: 'file-security-code',
        android_key: 'file-android-key'
    });
    assert.equal(environment.AMAP_WEB_KEY, 'file-key');
    assert.equal(environment.AMAP_WEB_SECURITY_CODE, 'file-security-code');
    assert.equal(environment.AMAP_ANDROID_KEY, 'file-android-key');

    const content = fs.readFileSync(filePath, 'utf8');
    assert.match(content, /^AMAP_WEB_KEY="file-key"$/m);
    assert.match(content, /^AMAP_WEB_SECURITY_CODE="file-security-code"$/m);
    assert.match(content, /^AMAP_ANDROID_KEY="file-android-key"$/m);
});

test('Amap config rejects line breaks before writing the file', async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gis-amap-invalid-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const filePath = path.join(directory, '.env', 'config.env');

    await assert.rejects(
        updateAmapConfig({ key: 'invalid\nvalue' }, { filePath, environment: {} }),
        error => error.code === 'INVALID_AMAP_CONFIG'
    );
    assert.equal(fs.existsSync(filePath), false);
});
