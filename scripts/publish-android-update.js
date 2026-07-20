const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const [apkInput, versionNameInput, versionCodeInput, releaseNotesInput = ''] = process.argv.slice(2);

function usage() {
    console.error('Usage: npm run publish:android -- <apk-path> <version-name> <version-code> [release-notes]');
    process.exitCode = 1;
}

function sha256(filePath) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        const stream = fs.createReadStream(filePath);
        stream.on('error', reject);
        stream.on('data', chunk => hash.update(chunk));
        stream.on('end', () => resolve(hash.digest('hex')));
    });
}

async function main() {
    if (!apkInput || !versionNameInput || !versionCodeInput) return usage();

    const source = path.resolve(apkInput);
    const versionName = String(versionNameInput).trim();
    const versionCode = Number(versionCodeInput);
    if (!fs.existsSync(source) || !fs.statSync(source).isFile() || !/\.apk$/i.test(source)) {
        throw new Error('The APK path must point to an existing .apk file');
    }
    if (!/^[0-9A-Za-z._-]+$/.test(versionName)) {
        throw new Error('The version name may contain only letters, numbers, dots, underscores, and hyphens');
    }
    if (!Number.isSafeInteger(versionCode) || versionCode < 1) {
        throw new Error('The version code must be a positive integer');
    }

    const outputDirectory = path.join(__dirname, '..', 'public', 'downloads', 'android');
    const apkFile = `gis-app-android-${versionName}.apk`;
    const destination = path.join(outputDirectory, apkFile);
    fs.mkdirSync(outputDirectory, { recursive: true });
    if (source !== path.resolve(destination)) fs.copyFileSync(source, destination);

    const manifest = {
        version_name: versionName,
        version_code: versionCode,
        apk_file: apkFile,
        sha256: await sha256(destination),
        size_bytes: fs.statSync(destination).size,
        release_notes: String(releaseNotesInput).trim(),
        published_at: new Date().toISOString()
    };
    const manifestPath = path.join(outputDirectory, 'latest.json');
    const temporaryPath = `${manifestPath}.tmp`;
    fs.writeFileSync(temporaryPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    fs.renameSync(temporaryPath, manifestPath);

    console.log(JSON.stringify({ apk: destination, manifest: manifestPath, ...manifest }, null, 2));
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
