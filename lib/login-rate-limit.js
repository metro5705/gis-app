const { ipKeyGenerator } = require('express-rate-limit');

function normalizeClientPart(value, fallback) {
    const text = String(value || '').trim();
    return text || fallback;
}

function getClientIp(req) {
    return ipKeyGenerator(normalizeClientPart(req && req.ip, 'unknown-ip'));
}

function getClientDeviceId(req) {
    return normalizeClientPart(req && typeof req.get === 'function' ? req.get('x-client-device-id') : '', '');
}

function getClientUserAgent(req) {
    return normalizeClientPart(req && typeof req.get === 'function' ? req.get('user-agent') : '', 'unknown-agent');
}

function getLoginAttemptKey(req) {
    const clientId = getClientDeviceId(req) || getClientUserAgent(req);
    return `${getClientIp(req)}::${clientId}`;
}

module.exports = {
    getLoginAttemptKey
};
