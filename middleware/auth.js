const jwt = require('jsonwebtoken');
const { users } = require('../db/database');
const { normalizeUserRegionConfig } = require('../lib/region-access');
const { shouldRequirePasswordChange } = require('../lib/password-policy');

// JWT_SECRET must be set via environment variable in production
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET environment variable must be set in production');
}
if (!process.env.JWT_SECRET) {
    console.warn('[SECURITY WARNING] JWT_SECRET is not set; using an insecure development-only fallback secret. Do NOT run this in production.');
}
const JWT_SECRET = process.env.JWT_SECRET || 'dev-only-secret-change-in-production';

// Cookie 名称：登录后设置，仅用于静态资源（图片/视频）鉴权
const AUTH_COOKIE_NAME = 'auth_token';

// 手动解析 Cookie header（无需额外依赖 cookie-parser）
function parseCookies(req) {
    const cookieHeader = req.headers.cookie;
    if (!cookieHeader) return {};
    const cookies = {};
    cookieHeader.split(';').forEach(cookie => {
        const eqIndex = cookie.indexOf('=');
        if (eqIndex === -1) return;
        const name = cookie.slice(0, eqIndex).trim();
        const value = cookie.slice(eqIndex + 1).trim();
        if (name) {
            try {
                cookies[name] = decodeURIComponent(value);
            } catch {
                cookies[name] = value;
            }
        }
    });
    return cookies;
}

// 仅从 Authorization header 提取 token（用于 API 路由，防 CSRF）
function extractTokenFromHeader(req) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
        return authHeader.substring(7);
    }
    return null;
}

// 从 cookie 提取 token（仅用于静态资源鉴权，浏览器 img/video 标签不发送 Authorization header）
function extractTokenFromCookie(req) {
    const cookies = parseCookies(req);
    return cookies[AUTH_COOKIE_NAME] || null;
}

// 验证 token 并返回用户信息（复用逻辑）
async function verifyTokenAndLoadUser(token) {
    if (!token) return null;
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        const user = await users.findOne({ _id: decoded.userId });
        // Reject tokens whose version is stale (e.g. after logout invalidated them).
        // Missing tokenVersion on either side defaults to 0, so pre-existing tokens stay valid.
        if (user && (decoded.tokenVersion || 0) !== (user.tokenVersion || 0)) {
            return null;
        }
        if (!user) return null;
        const regionConfig = normalizeUserRegionConfig(user);
        return {
            id: user._id,
            username: user.username,
            role: user.role,
            regions: regionConfig.regions,
            default_region: regionConfig.default_region,
            must_change_password: shouldRequirePasswordChange(user)
        };
    } catch (err) {
        return null;
    }
}

// API 路由鉴权中间件：只从 Authorization header 提取 token，不接受 cookie。
// 这样即使攻击者诱导浏览器跨站请求（携带 cookie），没有 Authorization header 也无法通过鉴权，防 CSRF。
const authenticate = async (req, res, next) => {
    const token = extractTokenFromHeader(req);
    if (!token) {
        req.user = null;
        return next();
    }

    req.user = await verifyTokenAndLoadUser(token);
    next();
};

// Require authentication
const requireAuth = (req, res, next) => {
    if (!req.user) {
        return res.status(401).json({ error: '请先登录' });
    }
    next();
};

// 静态资源鉴权中间件：用于 /uploads 等需要登录才能访问的静态文件。
// 浏览器 <img>/<video> 标签不发送 Authorization header，因此从 HttpOnly cookie 提取 token。
// 静态资源是 GET 请求，不涉及状态变更，cookie 鉴权不构成 CSRF 风险。
const requireStaticAuth = async (req, res, next) => {
    // 优先 Authorization header（支持 curl/API 客户端），其次 cookie（支持浏览器 img 标签）
    const token = extractTokenFromHeader(req) || extractTokenFromCookie(req);
    const user = await verifyTokenAndLoadUser(token);
    if (!user) {
        return res.status(401).json({ error: '请先登录后访问' });
    }
    req.user = user;
    next();
};

// Require specific role
const requireRole = (...roles) => {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ error: '请先登录' });
        }

        // Admin has all permissions
        if (req.user.role === 'admin') {
            return next();
        }

        // Advanced user has normal user permissions too
        if (req.user.role === 'advanced' && roles.includes('normal')) {
            return next();
        }

        if (!roles.includes(req.user.role)) {
            return res.status(403).json({ error: '权限不足' });
        }
        next();
    };
};

module.exports = { authenticate, requireAuth, requireRole, requireStaticAuth, JWT_SECRET, AUTH_COOKIE_NAME };
