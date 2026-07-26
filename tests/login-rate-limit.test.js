const test = require('node:test');
const assert = require('node:assert/strict');

const { getLoginAttemptKey } = require('../lib/login-rate-limit');

function makeReq({ ip, deviceId, userAgent } = {}) {
    return {
        ip: ip || '127.0.0.1',
        get(name) {
            const key = String(name || '').toLowerCase();
            if (key === 'x-client-device-id') return deviceId || '';
            if (key === 'user-agent') return userAgent || '';
            return '';
        }
    };
}

test('builds the same key for the same ip and same device id', () => {
    const first = getLoginAttemptKey(makeReq({ ip: '1.1.1.1', deviceId: 'device-a', userAgent: 'UA-1' }));
    const second = getLoginAttemptKey(makeReq({ ip: '1.1.1.1', deviceId: 'device-a', userAgent: 'UA-1' }));
    assert.equal(first, second);
});

test('separates rate-limit buckets by ip even for the same username elsewhere', () => {
    const first = getLoginAttemptKey(makeReq({ ip: '1.1.1.1', deviceId: 'device-a', userAgent: 'UA-1' }));
    const second = getLoginAttemptKey(makeReq({ ip: '2.2.2.2', deviceId: 'device-a', userAgent: 'UA-1' }));
    assert.notEqual(first, second);
});

test('ignores spoofable client headers so a single IP cannot bypass the limiter', () => {
    const first = getLoginAttemptKey(makeReq({ ip: '1.1.1.1', deviceId: 'device-a', userAgent: 'UA-1' }));
    const second = getLoginAttemptKey(makeReq({ ip: '1.1.1.1', deviceId: 'device-b', userAgent: 'UA-2' }));
    assert.equal(first, second);
});
