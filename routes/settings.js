const express = require('express');
const { requireSuperAdmin } = require('../middleware/auth');
const { addSettingsLog } = require('./logs');
const { settingChanges, AMAP_AUDIT_FIELDS, VERSION_AUDIT_FIELDS, PRICE_AUDIT_FIELDS } = require('../lib/settings-audit');
const { readAmapConfig } = require('../lib/amap-config');
const settingsLib = require('../lib/system-settings');
const { getMinimumVersions, updateMinimumVersions } = require('../lib/mobile-login-versions');
const { ACCEPTANCE_WORKLOAD_FIELDS } = require('../lib/acceptance-workload');
const { getWorkloadPrices, updateWorkloadPrices } = require('../lib/acceptance-workload-prices');

const router = express.Router();
const MAP_DISPLAY_AUDIT_FIELDS = {
    zoom_indicator_visible: '显示缩放级别指示器',
    label_hide_zoom_threshold: '隐藏点位标签的缩放阈值',
    viewport_culling_threshold: '视口裁剪点位数阈值',
    always_show_labels: '始终显示点位标签',
    default_zoom: '默认缩放级别'
};

// Several sections share one NeDB document. Compare the predecessor of the actual save, not a stale concurrent snapshot.
let settingsWrite = Promise.resolve();
function putSetting(path, handler) {
    router.put(path, requireSuperAdmin, (req, res, next) => {
        const write = settingsWrite.then(() => handler(req, res));
        settingsWrite = write.catch(() => {});
        write.catch(next);
    });
}

function describeMarkerRules(rules) {
    return Object.fromEntries(rules.map(({ markerKey, enabled, logic, conditions }) => {
        const criteria = conditions.map(({ field, value }) => {
            const option = settingsLib.RULE_FIELD_OPTIONS[field]?.find(item => item.value === value);
            return `${settingsLib.RULE_FIELD_LABELS[field]}：${option?.label || value}`;
        });
        return [markerKey, `${enabled ? '启用' : '停用'}；${logic === 'or' ? '任一' : '全部'}条件：${criteria.join('、') || '无'}`];
    }));
}

// 公开接口：前端加载高德地图、应用图标颜色和匹配规则时使用
// （amap key 在前端本就公开可见，故此处不再鉴权）
router.get('/public', async (req, res) => {
    try {
        const data = await settingsLib.getPublicSettings();
        res.json(data);
    } catch (err) {
        console.error('Get public settings error:', err);
        res.status(500).json({ error: '服务器错误' });
    }
});

// 管理员查看完整设置（amap key/密钥脱敏）
router.get('/', requireSuperAdmin, async (req, res) => {
    try {
        const data = await settingsLib.getMaskedSettings();
        res.json(data);
    } catch (err) {
        console.error('Get settings error:', err);
        res.status(500).json({ error: '服务器错误' });
    }
});

router.get('/mobile-login-versions', requireSuperAdmin, async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store').json(await getMinimumVersions());
    } catch (err) {
        console.error('Get mobile login versions error:', err);
        res.status(500).json({ error: '服务器错误' });
    }
});

putSetting('/mobile-login-versions', async (req, res) => {
    try {
        const before = await getMinimumVersions();
        const versions = await updateMinimumVersions(req.body, req.user.username);
        await addSettingsLog(req.user, 'mobile_login_versions', settingChanges(VERSION_AUDIT_FIELDS, before, versions), {
            saved: { mobile_login_versions: versions }
        });
        res.json(versions);
    } catch (err) {
        if (err.code === 'INVALID_MOBILE_LOGIN_VERSIONS') {
            return res.status(400).json({ error: err.message });
        }
        console.error('Update mobile login versions error:', err);
        res.status(500).json({ error: '服务器错误' });
    }
});

router.get('/acceptance-workload-prices', requireSuperAdmin, async (req, res) => {
    try {
        const prices = await getWorkloadPrices();
        res.set('Cache-Control', 'no-store').json({ prices, fields: ACCEPTANCE_WORKLOAD_FIELDS });
    } catch (err) {
        console.error('Get acceptance workload prices error:', err);
        res.status(500).json({ error: '服务器错误' });
    }
});

putSetting('/acceptance-workload-prices', async (req, res) => {
    try {
        const before = await getWorkloadPrices();
        const prices = await updateWorkloadPrices(req.body?.prices, req.user.username);
        await addSettingsLog(req.user, 'acceptance_workload_prices', settingChanges(PRICE_AUDIT_FIELDS, before, prices), {
            saved: { prices }
        });
        res.json({ prices, fields: ACCEPTANCE_WORKLOAD_FIELDS });
    } catch (err) {
        if (err.code === 'INVALID_WORKLOAD_PRICES') return res.status(400).json({ error: err.message });
        console.error('Update acceptance workload prices error:', err);
        res.status(500).json({ error: '服务器错误' });
    }
});

// 更新高德地图配置，明文只写入服务器本地 .env/config.env。
putSetting('/amap', async (req, res) => {
    try {
        const { key, security_code, android_key } = req.body || {};
        const payload = {};
        if (key !== undefined) payload.key = key;
        if (security_code !== undefined) payload.security_code = security_code;
        if (android_key !== undefined) payload.android_key = android_key;

        if (Object.keys(payload).length === 0) {
            return res.status(400).json({ error: '请至少提交一项要修改的内容' });
        }

        const before = readAmapConfig();
        const { amap: after } = await settingsLib.updateAmapSettings(payload, req.user.username);
        const changes = Object.entries(AMAP_AUDIT_FIELDS)
            .filter(([field]) => before[field] !== after[field])
            .map(([, label]) => ({ label, redacted: true }));
        await addSettingsLog(req.user, 'amap', changes);

        const data = await settingsLib.getMaskedSettings();
        res.json({ success: true, settings: data });
    } catch (err) {
        if (err.code === 'INVALID_AMAP_CONFIG') {
            return res.status(400).json({ error: err.message });
        }
        console.error('Update amap settings error:', err);
        res.status(500).json({ error: '服务器错误' });
    }
});

// 更新点位图标颜色（同时重写 SVG 文件）
// 请求体：{ colors: { green: {outer, inner}, yellow: {...}, ... } }
putSetting('/marker-colors', async (req, res) => {
    try {
        const colors = (req.body && req.body.colors) || {};
        const before = (await settingsLib.getMaskedSettings()).marker_colors;
        const { marker_colors: after } = await settingsLib.updateMarkerColors(colors, req.user.username);
        const changes = Object.entries(settingsLib.MARKER_LABELS).flatMap(([key, label]) => settingChanges({
            outer: `${label} · 外圈`, inner: `${label} · 内圈`
        }, before[key], after[key]));
        await addSettingsLog(req.user, 'marker_colors', changes);

        const data = await settingsLib.getMaskedSettings();
        res.json({ success: true, settings: data });
    } catch (err) {
        console.error('Update marker colors error:', err);
        res.status(500).json({ error: '服务器错误' });
    }
});

// 更新点位图标匹配规则
// 请求体：{ rules: [ { markerKey, enabled, logic, conditions: [{field, value}] }, ... ] }
putSetting('/marker-rules', async (req, res) => {
    try {
        const rules = (req.body && req.body.rules) || [];
        const before = (await settingsLib.getMaskedSettings()).marker_rules;
        const { marker_rules: after } = await settingsLib.updateMarkerRules(rules, req.user.username);
        const changes = settingChanges(settingsLib.MARKER_LABELS, describeMarkerRules(before), describeMarkerRules(after));
        await addSettingsLog(req.user, 'marker_rules', changes);

        const data = await settingsLib.getMaskedSettings();
        res.json({ success: true, settings: data });
    } catch (err) {
        console.error('Update marker rules error:', err);
        res.status(500).json({ error: '服务器错误' });
    }
});

// 更新地图显示配置
// 请求体：{ map_display: { zoom_indicator_visible, label_hide_zoom_threshold, viewport_culling_threshold, always_show_labels, default_zoom } }
//        或直接平铺字段
putSetting('/map-display', async (req, res) => {
    try {
        const payload = (req.body && req.body.map_display) || req.body || {};
        const before = (await settingsLib.getMaskedSettings()).map_display;
        const { map_display: after } = await settingsLib.updateMapDisplaySettings(payload, req.user.username);
        await addSettingsLog(req.user, 'map_display', settingChanges(MAP_DISPLAY_AUDIT_FIELDS, before, after));

        const data = await settingsLib.getMaskedSettings();
        res.json({ success: true, settings: data });
    } catch (err) {
        console.error('Update map display error:', err);
        res.status(500).json({ error: '服务器错误' });
    }
});

// 更新点位批次列表
// 请求体：{ batches: ["批次1", "批次2", ...] }
putSetting('/batches', async (req, res) => {
    try {
        const batches = (req.body && req.body.batches) || [];
        const before = await settingsLib.getMaskedSettings();
        const after = await settingsLib.updateBatches(batches, req.user.username);
        await addSettingsLog(req.user, 'batches', settingChanges({ batches: '批次列表' }, before, after));

        const data = await settingsLib.getMaskedSettings();
        res.json({ success: true, settings: data });
    } catch (err) {
        console.error('Update batches error:', err);
        res.status(500).json({ error: '服务器错误' });
    }
});

module.exports = router;
