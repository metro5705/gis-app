const express = require('express');
const fs = require('node:fs/promises');
const path = require('node:path');
const { extractTokenFromHeader, parseCookies, verifyTokenAndLoadUser, requireRole } = require('../middleware/auth');
const { listPoints } = require('./points');

const router = express.Router();
const COOKIE = 'gis_dashboard_session';
const ENTRY = '/mobile-dashboard';
const consolePage = path.join(__dirname, '../public/admin.html');

const dashboardRead = [
    async (req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        // No cross-origin consumers: native navigation and WebView fetches are same-origin.
        res.removeHeader('Access-Control-Allow-Origin');
        res.removeHeader('Access-Control-Allow-Credentials');
        req.dashboardBearer = extractTokenFromHeader(req);
        req.user = await verifyTokenAndLoadUser(req.dashboardBearer || parseCookies(req)[COOKIE], req.headers, true);
        if (req.user && req.user.must_change_password) {
            return res.status(403).json({ error: '请先修改密码' });
        }
        next();
    },
    requireRole('advanced')
];

router.get('/', dashboardRead, async (req, res, next) => {
    try {
        const canAccept = req.user.permissions.acceptance.read === true;
        const canConstruct = req.user.permissions.construction.read === true;
        const mode = req.query.view_mode;
        if (mode !== undefined && mode !== 'construction' && mode !== 'acceptance') {
            return res.status(400).json({ error: '无效的看板模式' });
        }
        if ((mode === 'construction' && !canConstruct) || (mode === 'acceptance' && !canAccept)) {
            return res.status(403).json({ error: '没有权限查看此看板模式' });
        }
        let html = (await fs.readFile(consolePage, 'utf8'))
            .replace(/<!-- console-only:start -->[\s\S]*?<!-- console-only:end -->/g, '')
            .replace('<html lang="zh-CN">', '<html lang="zh-CN" data-theme="light" data-dashboard-embed>')
            .replace('<body class="admin-body">', `<body class="admin-body dashboard-embed" data-acceptance="${canAccept}" data-construction="${canConstruct}"${mode ? ` data-view-mode="${mode}"` : ''}>`);
        // Older clients do not send a mode and still need the embedded switch.
        if (mode) html = html.replace(/<!-- dashboard-header:start -->[\s\S]*?<!-- dashboard-header:end -->/, '');
        if (req.dashboardBearer && req.method === 'GET') {
            // Reuse the existing session's revocation/expiry; never put it in the document or URL.
            res.cookie(COOKIE, req.dashboardBearer, { path: ENTRY, httpOnly: true, secure: req.secure, sameSite: 'lax' });
        }
        res.send(html);
    } catch (err) {
        next(err);
    }
});

router.get('/points', dashboardRead, listPoints);

module.exports = router;
