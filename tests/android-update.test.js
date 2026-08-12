const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DEFAULT_MANIFEST_PATH, getAndroidUpdate, validateManifest } = require('../lib/android-update');

test('published Android manifest matches the hosted APK artifact', () => {
    const update = getAndroidUpdate();
    const apkPath = path.join(path.dirname(DEFAULT_MANIFEST_PATH), path.basename(update.apk_url));
    const hash = crypto.createHash('sha256').update(fs.readFileSync(apkPath)).digest('hex');

    assert.equal(update.version_name, '0.0.8');
    assert.equal(update.version_code, 8);
    assert.equal(fs.statSync(apkPath).size, update.size_bytes);
    assert.equal(hash, update.sha256);
});

test('loads a published Android APK manifest and exposes a safe public URL', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gis-android-update-'));
    const apkFile = 'gis-app-android-0.0.2.apk';
    const manifestPath = path.join(directory, 'latest.json');
    fs.writeFileSync(path.join(directory, apkFile), Buffer.from('apk'));
    fs.writeFileSync(manifestPath, JSON.stringify({
        version_name: '0.0.2',
        version_code: 2,
        apk_file: apkFile,
        sha256: 'a'.repeat(64),
        size_bytes: 3,
        release_notes: '修复地图显示',
        published_at: '2026-07-16T00:00:00.000Z'
    }));

    try {
        assert.deepEqual(getAndroidUpdate(manifestPath), {
            version_name: '0.0.2',
            version_code: 2,
            apk_url: '/downloads/android/gis-app-android-0.0.2.apk',
            sha256: 'a'.repeat(64),
            size_bytes: 3,
            release_notes: '修复地图显示',
            published_at: '2026-07-16T00:00:00.000Z'
        });
    } finally {
        fs.rmSync(directory, { recursive: true, force: true });
    }
});

test('rejects path traversal and mismatched APK sizes', () => {
    const base = {
        version_name: '0.0.2',
        version_code: 2,
        sha256: 'b'.repeat(64),
        size_bytes: 1
    };

    assert.throws(
        () => validateManifest({ ...base, apk_file: '../update.apk' }, 'C:\\updates\\latest.json'),
        /plain APK filename/
    );

    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gis-android-update-size-'));
    const manifestPath = path.join(directory, 'latest.json');
    fs.writeFileSync(path.join(directory, 'update.apk'), Buffer.from('apk'));
    try {
        assert.throws(
            () => validateManifest({ ...base, apk_file: 'update.apk' }, manifestPath),
            /size does not match/
        );
    } finally {
        fs.rmSync(directory, { recursive: true, force: true });
    }
});
