const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { users } = require('../db/database');
const { JWT_SECRET, AUTH_COOKIE_NAME } = require('../middleware/auth');
const { addLog, LOG_TYPES } = require('./logs');
const { normalizeUserRegionConfig } = require('../lib/region-access');
const { validatePassword, isSamePasswordText, shouldRequirePasswordChange } = require('../lib/password-policy');

const router = express.Router();

// Cookie 有效期与 JWT 一致（7 天）
const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const isProduction = process.env.NODE_ENV === 'production';

function buildAuthCookieOptions() {
    return {
        httpOnly: true,        // 防止 JS 读取，防 XSS 窃取
        secure: isProduction,  // 生产环境仅 HTTPS 传输
        sameSite: 'lax',       // 防 CSRF，允许同站导航携带
        path: '/',             // 全站有效（uploads 在根路径下）
        maxAge: COOKIE_MAX_AGE_MS
    };
}

function clearAuthCookieOptions() {
    return {
        httpOnly: true,
        secure: isProduction,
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

        const mustChangePassword = shouldRequirePasswordChange(user);
        const lastLoginAt = new Date();
        await users.update({ _id: user._id }, {
            $set: {
                last_login_at: lastLoginAt,
                ...(mustChangePassword ? { must_change_password: true } : {})
            }
        });
        const regionConfig = normalizeUserRegionConfig(user);

        const token = jwt.sign({ userId: user._id, tokenVersion: user.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '7d' });

        // Record login log
        await addLog(LOG_TYPES.LOGIN, user._id, user.username, { ip: req.ip });

        // 设置 HttpOnly cookie，供静态资源（/uploads 图片/视频）鉴权使用
        res.cookie(AUTH_COOKIE_NAME, token, buildAuthCookieOptions());

        res.json({
            token,
            user: {
                id: user._id,
                username: user.username,
                role: user.role,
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
        res.clearCookie(AUTH_COOKIE_NAME, clearAuthCookieOptions());
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

module.exports = router;
