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
    // Key only on the trusted client IP. Request headers (X-Client-Device-Id /
    // User-Agent) are attacker-controlled and must not be able to shard the
    // rate-limit bucket, which would let one IP bypass the login limiter.
    return getClientIp(req);
}

module.exports = {
    getLoginAttemptKey
};
