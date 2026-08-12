const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const {
    STATUS_ORDER,
    STATUS_LABELS,
    URGENCY_LABELS,
    ACCEPTANCE_STATUS_ORDER,
    ACCEPTANCE_STATUS_LABELS
} = require('../lib/point-status');

const SYSTEM_ROUTE_PATH = require.resolve('../routes/system');
const SYSTEM_SETTINGS_PATH = require.resolve('../lib/system-settings');
const TEST_TIME = '2026-06-30T12:00:00.000Z';
const AMAP_SENTINEL = 'server-amap-value';

test('importing the system router does not load system settings', () => {
    delete require.cache[SYSTEM_ROUTE_PATH];
    delete require.cache[SYSTEM_SETTINGS_PATH];

    require(SYSTEM_ROUTE_PATH);

    assert.equal(require.cache[SYSTEM_SETTINGS_PATH], undefined);
});

function createInjectedRouter(overrides = {}) {
    const { createSystemRouter } = require(SYSTEM_ROUTE_PATH);
    return createSystemRouter({
        version: '1.0.0-test',
        now: () => new Date(TEST_TIME),
        // 公开 config 接口使用的设置：不含 android_key
        getPublicSettings: async () => ({
            amap: {
                key: AMAP_SENTINEL,
                security_code: AMAP_SENTINEL
            },
            marker_colors: {
                yellow: { outer: '#F0C830', inner: '#F5DC60' }
            },
            marker_rules: [],
            map_display: { always_show_labels: false }
        }),
        // 已认证 bootstrap 接口使用的设置：含 android_key
        getMobileSettings: async () => ({
            amap: {
                key: AMAP_SENTINEL,
                security_code: AMAP_SENTINEL,
                android_key: AMAP_SENTINEL
            },
            marker_colors: {
                yellow: { outer: '#F0C830', inner: '#F5DC60' }
            },
            marker_rules: [],
            map_display: { always_show_labels: false }
        }),
        ...overrides
    });
}

async function withSystemServer(run, routerOptions = {}) {
    const app = express();
    app.use('/api', createInjectedRouter(routerOptions));
    app.use((error, req, res, next) => {
        res.status(500).json({ error: error.message });
    });

    const server = await new Promise((resolve, reject) => {
        const listeningServer = app.listen(0, '127.0.0.1', () => resolve(listeningServer));
        listeningServer.on('error', reject);
    });

    try {
        const { port } = server.address();
        await run(`http://127.0.0.1:${port}`);
    } finally {
        await new Promise((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve());
        });
    }
}

test('GET /api/health returns the public service health contract', async () => {
    await withSystemServer(async baseUrl => {
        const response = await fetch(`${baseUrl}/api/health`);

        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), {
            status: 'ok',
            service: 'gis-point-app',
            version: '1.0.0-test',
            api_version: 1,
            server_time: TEST_TIME
        });
    });
});

test('GET /api/mobile/config exposes public settings without android_key', async () => {
    await withSystemServer(async baseUrl => {
        const response = await fetch(`${baseUrl}/api/mobile/config`);
        const body = await response.json();

        assert.equal(response.status, 200);
        assert.deepEqual(Object.keys(body).sort(), [
            'api_version',
            'capabilities',
            'limits',
            'server_time',
            'service',
            'settings',
            'statuses',
            'version'
        ]);
        assert.equal(body.service, 'gis-point-app');
        assert.equal(body.version, '1.0.0-test');
        assert.equal(body.api_version, 1);
        assert.equal(body.server_time, TEST_TIME);
        assert.deepEqual(body.capabilities, {
            view_modes: ['construction', 'acceptance'],
            anonymous_browsing: false,
            media_upload: true,
            watermark_parse: true,
            android_updates: true
        });
        assert.deepEqual(body.limits, {
            image_mb: 20,
            video_mb: 50,
            media_stage_counts: { before: 3, after: 3, acceptance: 9 }
        });
        assert.deepEqual(body.statuses, {
            construction_order: STATUS_ORDER,
            construction_labels: STATUS_LABELS,
            urgency_labels: URGENCY_LABELS,
            acceptance_order: ACCEPTANCE_STATUS_ORDER,
            acceptance_labels: ACCEPTANCE_STATUS_LABELS
        });
        // 公开 config 接口不包含 android_key，避免泄露到任意未登录访问者
        assert.deepEqual(body.settings, {
            amap: {
                key: AMAP_SENTINEL,
                security_code: AMAP_SENTINEL
            },
            marker_colors: {
                yellow: { outer: '#F0C830', inner: '#F5DC60' }
            },
            marker_rules: [],
            map_display: { always_show_labels: false }
        });
        assert.equal(body.settings.amap.android_key, undefined);
    });
});

test('GET /api/mobile/android-update returns uncached public APK metadata', async () => {
    const update = {
        version_name: '0.0.2',
        version_code: 2,
        apk_url: '/downloads/android/gis-app-android-0.0.2.apk',
        sha256: 'a'.repeat(64),
        size_bytes: 123,
        release_notes: '测试更新',
        published_at: TEST_TIME
    };

    await withSystemServer(async baseUrl => {
        const response = await fetch(`${baseUrl}/api/mobile/android-update`);

        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.deepEqual(await response.json(), update);
    }, {
        getAndroidUpdate: async () => update
    });
});

test('GET /api/mobile/config hides settings errors from public callers', async () => {
    const settingsError = new Error('secret settings failure');
    const capturedErrors = [];
    const originalConsoleError = console.error;
    let result;

    console.error = (...args) => capturedErrors.push(args);
    try {
        await withSystemServer(async baseUrl => {
            const response = await fetch(`${baseUrl}/api/mobile/config`);
            result = {
                status: response.status,
                body: await response.json()
            };
        }, {
            getPublicSettings: async () => {
                throw settingsError;
            }
        });
    } finally {
        console.error = originalConsoleError;
    }

    assert.equal(result.status, 500);
    assert.deepEqual(result.body, { error: 'Internal server error' });
    assert.equal(JSON.stringify(result.body).includes(settingsError.message), false);
    assert.equal(capturedErrors.length, 1);
    assert.equal(capturedErrors[0][0], 'Failed to build mobile config:');
    assert.equal(capturedErrors[0][1], settingsError);
});

test('GET /api/mobile/bootstrap rejects callers without a valid auth token', async () => {
    let result;
    await withSystemServer(async baseUrl => {
        const response = await fetch(`${baseUrl}/api/mobile/bootstrap`);
        result = {
            status: response.status,
            body: await response.json()
        };
    });

    assert.equal(result.status, 401);
    // requireAuth 中间件统一返回的未登录提示，不泄露内部细节
    assert.equal(typeof result.body.error, 'string');
    assert.notEqual(result.body.error, '');
});
