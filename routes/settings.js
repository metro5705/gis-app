const express = require('express');
const { requireRole } = require('../middleware/auth');
const { addLog, LOG_TYPES } = require('./logs');
const settingsLib = require('../lib/system-settings');

const router = express.Router();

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
router.get('/', requireRole('admin'), async (req, res) => {
    try {
        const data = await settingsLib.getMaskedSettings();
        res.json(data);
    } catch (err) {
        console.error('Get settings error:', err);
        res.status(500).json({ error: '服务器错误' });
    }
});

// 更新高德地图配置，明文只写入服务器本地 .env/config.env。
router.put('/amap', requireRole('admin'), async (req, res) => {
    try {
        const { key, security_code, android_key } = req.body || {};
        const payload = {};
        if (key !== undefined) payload.key = key;
        if (security_code !== undefined) payload.security_code = security_code;
        if (android_key !== undefined) payload.android_key = android_key;

        if (Object.keys(payload).length === 0) {
            return res.status(400).json({ error: '请至少提交一项要修改的内容' });
        }

        await settingsLib.updateAmapSettings(payload, req.user.username);
        await addLog(LOG_TYPES.SETTINGS_UPDATE, req.user.id, req.user.username, {
            ip: req.ip,
            section: 'amap',
            updated_key: payload.key !== undefined,
            updated_security_code: payload.security_code !== undefined,
            updated_android_key: payload.android_key !== undefined
        });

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
router.put('/marker-colors', requireRole('admin'), async (req, res) => {
    try {
        const colors = (req.body && req.body.colors) || {};
        await settingsLib.updateMarkerColors(colors, req.user.username);

        await addLog(LOG_TYPES.SETTINGS_UPDATE, req.user.id, req.user.username, {
            ip: req.ip,
            section: 'marker_colors'
        });

        const data = await settingsLib.getMaskedSettings();
        res.json({ success: true, settings: data });
    } catch (err) {
        console.error('Update marker colors error:', err);
        res.status(500).json({ error: '服务器错误' });
    }
});

// 更新点位图标匹配规则
// 请求体：{ rules: [ { markerKey, enabled, logic, conditions: [{field, value}] }, ... ] }
router.put('/marker-rules', requireRole('admin'), async (req, res) => {
    try {
        const rules = (req.body && req.body.rules) || [];
        await settingsLib.updateMarkerRules(rules, req.user.username);

        await addLog(LOG_TYPES.SETTINGS_UPDATE, req.user.id, req.user.username, {
            ip: req.ip,
            section: 'marker_rules'
        });

        const data = await settingsLib.getMaskedSettings();
        res.json({ success: true, settings: data });
    } catch (err) {
        console.error('Update marker rules error:', err);
        res.status(500).json({ error: '服务器错误' });
    }
});

// 更新地图显示配置
// 请求体：{ map_display: { zoom_indicator_visible, label_hide_zoom_threshold, viewport_culling_threshold, always_show_labels } }
//        或直接平铺字段
router.put('/map-display', requireRole('admin'), async (req, res) => {
    try {
        const payload = (req.body && req.body.map_display) || req.body || {};
        await settingsLib.updateMapDisplaySettings(payload, req.user.username);

        await addLog(LOG_TYPES.SETTINGS_UPDATE, req.user.id, req.user.username, {
            ip: req.ip,
            section: 'map_display'
        });

        const data = await settingsLib.getMaskedSettings();
        res.json({ success: true, settings: data });
    } catch (err) {
        console.error('Update map display error:', err);
        res.status(500).json({ error: '服务器错误' });
    }
});

module.exports = router;
