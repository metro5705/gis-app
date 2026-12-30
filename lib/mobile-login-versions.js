const { settings } = require('../db/database');
const { getAndroidUpdate } = require('./android-update');

const ID = 'mobile_login_versions';
const PLATFORMS = ['ios', 'android'];
const VERSION = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;

function parseVersion(value) {
    if (typeof value !== 'string' || !VERSION.test(value.trim())) return null;
    return value.trim().split('.').map(Number);
}

function meetsMinimum(value, minimum) {
    const version = parseVersion(value);
    if (!version) return false;
    const floor = parseVersion(minimum);
    for (let i = 0; i < version.length; i++) {
        if (version[i] !== floor[i]) return version[i] > floor[i];
    }
    return true;
}

function detectPlatform(headers) {
    const explicit = headers['x-client-platform']?.trim().toLowerCase();
    if (PLATFORMS.includes(explicit)) return explicit;

    // Published native clients use OkHttp's default UA or URLSession's app/CFNetwork/Darwin UA.
    // An OS name in a browser or WeChat UA does not identify a native app.
    const ua = headers['user-agent']?.trim() || '';
    if (/^okhttp\/[\d.]+$/i.test(ua)) return 'android';
    if (/^(?:\S+\/\S+\s+)?CFNetwork\/[\d.]+\s+Darwin\/[\d.]+$/i.test(ua)) return 'ios';
    return null;
}

async function getMinimumVersions() {
    const doc = await settings.findOne({ _id: ID });
    return { ios: doc?.ios || '', android: doc?.android || '' };
}

async function getLoginUpgrade(headers) {
    const platform = detectPlatform(headers);
    if (!platform) return null;
    const minimum = (await getMinimumVersions())[platform];
    if (!minimum || meetsMinimum(headers['x-client-version'], minimum)) return null;
    return {
        code: 'MOBILE_UPDATE_REQUIRED',
        error: `当前${platform === 'ios' ? ' iOS' : ' Android'} 客户端版本不受支持，请更新至 ${minimum} 或更高版本后登录。`,
        minimum_version: minimum
    };
}

function invalidSettings(message) {
    return Object.assign(new Error(message), { code: 'INVALID_MOBILE_LOGIN_VERSIONS' });
}

async function updateMinimumVersions(input, updatedBy) {
    const versions = {};
    for (const platform of PLATFORMS) {
        const value = input?.[platform];
        if (typeof value !== 'string' || (value.trim() !== '' && !parseVersion(value))) {
            throw invalidSettings(`${platform === 'ios' ? 'iOS' : 'Android'} 最低版本须留空或使用三段数字格式（例如 0.2.4，每段最多 6 位）。`);
        }
        versions[platform] = value.trim();
    }
    if (versions.android) {
        let published;
        try {
            published = getAndroidUpdate();
        } catch {
            // The update endpoint uses the same manifest and checks that its APK exists.
        }
        if (!parseVersion(published?.version_name)) {
            throw invalidSettings('没有可用的 Android 正式更新包，请先发布更新包再设置最低版本。');
        }
        if (!meetsMinimum(published.version_name, versions.android)) {
            throw invalidSettings(`Android 最低版本不能高于已发布版本 ${published.version_name}。`);
        }
    }
    await settings.update({ _id: ID }, {
        $set: { ...versions, updated_at: new Date(), updated_by: updatedBy }
    }, { upsert: true });
    return versions;
}

module.exports = { detectPlatform, getMinimumVersions, updateMinimumVersions, getLoginUpgrade };
