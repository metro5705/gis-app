const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { users } = require('../db/database');
const { JWT_SECRET, AUTH_COOKIE_NAME } = require('../middleware/auth');
const { addLog, LOG_TYPES } = require('./logs');
const { normalizeUserRegionConfig } = require('../lib/region-access');
const { validatePassword, isSamePasswordText, shouldRequirePasswordChange } = require('../lib/password-policy');
const { parseUserAgent } = require('../lib/user-agent');
const { detectPlatform, getLoginUpgrade } = require('../lib/mobile-login-versions');
const { effectiveRole } = require('../lib/admin-access');

const router = express.Router();

// Web / 小程序保持 7 天。原生会话固定 48 小时，不随活动续期。
const MOBILE_TTL = 48 * 60 * 60;
const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const isProduction = process.env.NODE_ENV === 'production';

// 只有真正走 HTTPS 时才给 cookie 加 Secure。生产环境若通过 http://IP:3000 直连回退，
// 浏览器会直接丢弃 Secure cookie，导致 /uploads 图片/视频全部 401。
// server.js 已设置 trust proxy = loopback，nginx 也转发了 X-Forwarded-Proto: https，
// 所以经域名反向代理访问时 req.protocol 仍为 https，Secure 保持不变。
function isSecureRequest(req) {
    return isProduction && Boolean(req && req.protocol === 'https');
}

function buildAuthCookieOptions(req, maxAge = COOKIE_MAX_AGE_MS) {
    return {
        httpOnly: true,          // 防止 JS 读取，防 XSS 窃取
        secure: isSecureRequest(req), // HTTPS 时仅加密传输；http 直连回退时不加 Secure
        sameSite: 'lax',         // 防 CSRF，允许同站导航携带
        path: '/',               // 全站有效（uploads 在根路径下）
        maxAge
    };
}

function clearAuthCookieOptions(req) {
    return {
        httpOnly: true,
        secure: isSecureRequest(req),
        sameSite: 'lax',
        path: '/'
    };
}

// Login
router.post('/login', async (req, res) => {
    try {
        const { username, password } = req.body;

        if (!username || !password) {
            return res.status(400).json({ error: '用户名和密码不能为空' });
        }

        const user = await users.findOne({ username });

        if (!user || !bcrypt.compareSync(password, user.password)) {
            return res.status(401).json({ error: '用户名或密码错误' });
        }

        const upgrade = await getLoginUpgrade(req.headers);
        if (upgrade) return res.status(426).json(upgrade);

        const mustChangePassword = shouldRequirePasswordChange(user);
        const lastLoginAt = new Date();
        await users.update({ _id: user._id }, {
            $set: {
                last_login_at: lastLoginAt,
                ...(mustChangePassword ? { must_change_password: true } : {})
            }
        });
        const regionConfig = normalizeUserRegionConfig(user);

        const platform = detectPlatform(req.headers);
        const lifetime = platform ? MOBILE_TTL : COOKIE_MAX_AGE_MS / 1000;
        const issued = Math.floor(lastLoginAt.getTime() / 1000);
        const claims = { userId: user._id, tokenVersion: user.tokenVersion || 0, iat: issued };
        if (platform) claims.mobile = { platform, version: (req.headers['x-client-version'] || '').trim() };
        const token = jwt.sign(claims, JWT_SECRET, { expiresIn: lifetime });

        // Record login log（仅登录记录 IP，并附带操作系统与浏览器/客户端版本）
        const uaInfo = parseUserAgent(req.headers['user-agent']);
        await addLog(LOG_TYPES.LOGIN, user._id, user.username, {
            region: regionConfig.default_region,
            ip: req.ip,
            os: uaInfo.os,
            browser: uaInfo.browser,
            client_version: req.headers['x-client-version'] || undefined
        });

        // 设置 HttpOnly cookie，供静态资源（/uploads 图片/视频）鉴权使用
        res.cookie(AUTH_COOKIE_NAME, token, buildAuthCookieOptions(req, lifetime * 1000));

        res.json({
            token,
            ...(platform && { expires_at: new Date((issued + lifetime) * 1000).toISOString() }),
            user: {
                id: user._id,
                username: user.username,
                role: effectiveRole(user),
                regions: regionConfig.regions,
                default_region: regionConfig.default_region,
                must_change_password: mustChangePassword,
                last_login_at: lastLoginAt
            }
        });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

// Get current user info
router.get('/me', (req, res) => {
    if (!req.user) {
        return res.status(401).json({ error: '未登录' });
    }
    res.json({ user: req.user });
});

router.put('/password', async (req, res) => {
    if (!req.user) {
        return res.status(401).json({ error: '未登录' });
    }

    try {
        const { old_password, new_password } = req.body || {};
        if (!old_password || !new_password) {
            return res.status(400).json({ error: '旧密码和新密码不能为空' });
        }
        if (isSamePasswordText(old_password, new_password)) {
            return res.status(400).json({ error: '新密码不能与当前密码相同' });
        }

        const validation = validatePassword(new_password);
        if (!validation.valid) {
            return res.status(400).json({ error: validation.error });
        }

        const user = await users.findOne({ _id: req.user.id });
        if (!user || !bcrypt.compareSync(old_password, user.password)) {
            return res.status(400).json({ error: '旧密码错误' });
        }

        await users.update({ _id: req.user.id }, {
            $set: {
                password: bcrypt.hashSync(new_password, 10),
                must_change_password: false
            }
        });

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

// Server-side logout: bump the user's token version so every token issued
// before now (all existing sessions/devices) is immediately rejected.
router.post('/logout', async (req, res) => {
    if (!req.user) {
        return res.status(401).json({ error: '未登录' });
    }

    try {
        const user = await users.findOne({ _id: req.user.id });
        const nextTokenVersion = ((user && user.tokenVersion) || 0) + 1;
        await users.update({ _id: req.user.id }, { $set: { tokenVersion: nextTokenVersion } });
        // 清除静态资源鉴权 cookie
        res.clearCookie(AUTH_COOKIE_NAME, clearAuthCookieOptions(req));
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

module.exports = router;
// 供测试/排障直接校验 cookie 属性，不影响路由行为
module.exports.cookieOptions = { buildAuthCookieOptions, clearAuthCookieOptions, isSecureRequest };
