const fs = require('fs');
const path = require('path');

const CONFIG_DIRECTORY = path.join(__dirname, '..', '.env');
const CONFIG_PATH = path.join(CONFIG_DIRECTORY, 'config.env');
const AMAP_WEB_KEY_NAME = 'AMAP_WEB_KEY';
const AMAP_WEB_SECURITY_CODE_NAME = 'AMAP_WEB_SECURITY_CODE';
const AMAP_ANDROID_KEY_NAME = 'AMAP_ANDROID_KEY';

function parseValue(rawValue) {
    const value = String(rawValue || '').trim();
    if (value.startsWith('"') && value.endsWith('"')) {
        try {
            return JSON.parse(value);
        } catch (error) {
            throw configError('config.env 中包含无效的双引号值');
        }
    }
    if (value.startsWith("'") && value.endsWith("'")) {
        return value.slice(1, -1);
    }
    return value;
}

function parseConfigFile(content) {
    const values = {};
    String(content || '').split(/\r?\n/).forEach(line => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) return;
        const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
        if (!match) return;
        values[match[1]] = parseValue(match[2]);
    });
    return values;
}

function readFileValues(filePath) {
    try {
        return parseConfigFile(fs.readFileSync(filePath, 'utf8'));
    } catch (error) {
        if (error.code === 'ENOENT') return {};
        throw error;
    }
}

function readAmapConfig(filePath = CONFIG_PATH, environment = process.env) {
    const values = readFileValues(filePath);
    const valueFor = name => Object.prototype.hasOwnProperty.call(values, name)
        ? values[name]
        : environment[name];
    return {
        key: String(valueFor(AMAP_WEB_KEY_NAME) || '').trim(),
        security_code: String(valueFor(AMAP_WEB_SECURITY_CODE_NAME) || '').trim(),
        android_key: String(valueFor(AMAP_ANDROID_KEY_NAME) || '').trim()
    };
}

function configError(message) {
    const error = new Error(message);
    error.code = 'INVALID_AMAP_CONFIG';
    return error;
}

function normalizeValue(value, label) {
    const text = String(value ?? '').trim();
    if (/[\r\n\0]/.test(text)) {
        throw configError(`${label} 不能包含换行符或空字符`);
    }
    if (text.length > 512) {
        throw configError(`${label} 长度不能超过 512 个字符`);
    }
    return text;
}

function serializeConfig(config) {
    return [
        '# Managed by the GIS Web settings page. Do not commit this file.',
        `${AMAP_WEB_KEY_NAME}=${JSON.stringify(config.key)}`,
        `${AMAP_WEB_SECURITY_CODE_NAME}=${JSON.stringify(config.security_code)}`,
        `${AMAP_ANDROID_KEY_NAME}=${JSON.stringify(config.android_key)}`,
        ''
    ].join('\n');
}

async function updateAmapConfig(input = {}, options = {}) {
    const filePath = options.filePath || CONFIG_PATH;
    const environment = options.environment || process.env;
    const current = readAmapConfig(filePath, environment);
    const next = {
        key: Object.prototype.hasOwnProperty.call(input, 'key')
            ? normalizeValue(input.key, AMAP_WEB_KEY_NAME)
            : current.key,
        security_code: Object.prototype.hasOwnProperty.call(input, 'security_code')
            ? normalizeValue(input.security_code, AMAP_WEB_SECURITY_CODE_NAME)
            : current.security_code,
        android_key: Object.prototype.hasOwnProperty.call(input, 'android_key')
            ? normalizeValue(input.android_key, AMAP_ANDROID_KEY_NAME)
            : current.android_key
    };

    await fs.promises.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
    const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    try {
        await fs.promises.writeFile(temporaryPath, serializeConfig(next), {
            encoding: 'utf8',
            flag: 'wx',
            mode: 0o600
        });
        await fs.promises.rename(temporaryPath, filePath);
        await fs.promises.chmod(filePath, 0o600);
    } catch (error) {
        await fs.promises.unlink(temporaryPath).catch(() => {});
        throw error;
    }

    environment[AMAP_WEB_KEY_NAME] = next.key;
    environment[AMAP_WEB_SECURITY_CODE_NAME] = next.security_code;
    environment[AMAP_ANDROID_KEY_NAME] = next.android_key;
    return next;
}

function loadAmapConfigIntoProcess(filePath = CONFIG_PATH) {
    const config = readAmapConfig(filePath, process.env);
    process.env[AMAP_WEB_KEY_NAME] = config.key;
    process.env[AMAP_WEB_SECURITY_CODE_NAME] = config.security_code;
    process.env[AMAP_ANDROID_KEY_NAME] = config.android_key;
    return config;
}

module.exports = {
    CONFIG_DIRECTORY,
    CONFIG_PATH,
    readAmapConfig,
    updateAmapConfig,
    loadAmapConfigIntoProcess
};
