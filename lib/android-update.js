const fs = require('fs');
const path = require('path');

const DEFAULT_MANIFEST_PATH = path.join(
    __dirname,
    '..',
    'public',
    'downloads',
    'android',
    'latest.json'
);

function validateManifest(manifest, manifestPath) {
    const versionName = String(manifest && manifest.version_name || '').trim();
    const versionCode = Number(manifest && manifest.version_code);
    const apkFile = String(manifest && manifest.apk_file || '').trim();
    const sha256 = String(manifest && manifest.sha256 || '').trim().toLowerCase();
    const sizeBytes = Number(manifest && manifest.size_bytes);

    if (!versionName) throw new Error('Android update version_name is required');
    if (!Number.isSafeInteger(versionCode) || versionCode < 1) {
        throw new Error('Android update version_code must be a positive integer');
    }
    if (path.basename(apkFile) !== apkFile || !/\.apk$/i.test(apkFile)) {
        throw new Error('Android update apk_file must be a plain APK filename');
    }
    if (!/^[a-f0-9]{64}$/.test(sha256)) {
        throw new Error('Android update sha256 must contain 64 hexadecimal characters');
    }
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1) {
        throw new Error('Android update size_bytes must be a positive integer');
    }

    const apkPath = path.join(path.dirname(manifestPath), apkFile);
    const stat = fs.statSync(apkPath);
    if (!stat.isFile() || stat.size !== sizeBytes) {
        throw new Error('Android update APK is missing or its size does not match latest.json');
    }

    return {
        version_name: versionName,
        version_code: versionCode,
        apk_url: `/downloads/android/${encodeURIComponent(apkFile)}`,
        sha256,
        size_bytes: sizeBytes,
        release_notes: String(manifest.release_notes || '').trim(),
        published_at: String(manifest.published_at || '').trim()
    };
}

function getAndroidUpdate(manifestPath = DEFAULT_MANIFEST_PATH) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    return validateManifest(manifest, manifestPath);
}

module.exports = {
    DEFAULT_MANIFEST_PATH,
    getAndroidUpdate,
    validateManifest
};
