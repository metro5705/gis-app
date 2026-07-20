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

// 高德地图凭据仅允许通过服务进程环境变量配置。
router.put('/amap', requireRole('admin'), (req, res) => {
    res.status(409).json({
        error: '请通过 AMAP_WEB_KEY 和 AMAP_WEB_SECURITY_CODE 环境变量配置高德地图凭据'
    });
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
