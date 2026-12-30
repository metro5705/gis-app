const express = require('express');
const { version: packageVersion } = require('../package.json');
const {
    API_VERSION,
    SERVICE_NAME,
    MOBILE_CAPABILITIES,
    MAX_IMAGE_SIZE_MB,
    MAX_VIDEO_SIZE_MB,
    MEDIA_STAGE_LIMITS
} = require('../lib/mobile-config');
const {
    STATUS_ORDER,
    STATUS_LABELS,
    URGENCY_LABELS,
    ACCEPTANCE_STATUS_ORDER,
    ACCEPTANCE_STATUS_LABELS
} = require('../lib/point-status');
const { requireAuth } = require('../middleware/auth');

// 公共移动端配置（无需登录）：capabilities/limits/statuses/marker 配置/amap（不含 android_key）
// Android/iOS 客户端启动时调用，获取应用基础配置
function buildMobileConfig(settings, version, now) {
    return {
        service: SERVICE_NAME,
        version,
        api_version: API_VERSION,
        server_time: now().toISOString(),
        capabilities: MOBILE_CAPABILITIES,
        limits: {
            image_mb: MAX_IMAGE_SIZE_MB,
            video_mb: MAX_VIDEO_SIZE_MB,
            media_stage_counts: MEDIA_STAGE_LIMITS
        },
        statuses: {
            construction_order: STATUS_ORDER,
            construction_labels: STATUS_LABELS,
            urgency_labels: URGENCY_LABELS,
            acceptance_order: ACCEPTANCE_STATUS_ORDER,
            acceptance_labels: ACCEPTANCE_STATUS_LABELS
        },
        settings: {
            amap: settings.amap,
            marker_colors: settings.marker_colors,
            marker_rules: settings.marker_rules,
            map_display: settings.map_display,
            batches: settings.batches || []
        }
    };
}

function createSystemRouter(options = {}) {
    const router = express.Router();
    const version = options.version ?? packageVersion;
    const now = options.now || (() => new Date());
    const getPublicSettings = options.getPublicSettings
        || (() => require('../lib/system-settings').getPublicSettings());
    const getMobileSettings = options.getMobileSettings
        || (() => require('../lib/system-settings').getMobileSettings());
    const getAndroidUpdate = options.getAndroidUpdate
        || (() => require('../lib/android-update').getAndroidUpdate());

    router.get('/health', (req, res) => {
        res.json({
            status: 'ok',
            service: SERVICE_NAME,
            version,
            api_version: API_VERSION,
            server_time: now().toISOString()
        });
    });

    // 公开移动端配置（无需登录）：客户端首次启动时获取基础配置
    router.get('/mobile/config', async (req, res, next) => {
        try {
            const publicSettings = await getPublicSettings();
            res.json(buildMobileConfig(publicSettings, version, now));
        } catch (error) {
            console.error('Failed to build mobile config:', error);
            next(new Error('Internal server error'));
        }
    });

    // 完整移动端 bootstrap 需要认证（含 android_key 等平台密钥）
    router.get('/mobile/bootstrap', requireAuth, async (req, res, next) => {
        try {
            const mobileSettings = await getMobileSettings();
            res.json(buildMobileConfig(mobileSettings, version, now));
        } catch (error) {
            console.error('Failed to build mobile bootstrap:', error);
            next(new Error('Internal server error'));
        }
    });

    router.get('/mobile/android-update', async (req, res, next) => {
        try {
            const update = await getAndroidUpdate();
            res.set('Cache-Control', 'no-store');
            res.json(update);
        } catch (error) {
            console.error('Failed to load Android update metadata:', error);
            next(new Error('Android update metadata is unavailable'));
        }
    });

    return router;
}

const router = createSystemRouter();

module.exports = router;
module.exports.createSystemRouter = createSystemRouter;
module.exports.buildMobileConfig = buildMobileConfig;