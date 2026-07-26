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

// Verify JWT token
const authenticate = async (req, res, next) => {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        req.user = null;
        return next();
    }

    try {
        const token = authHeader.substring(7);
        const decoded = jwt.verify(token, JWT_SECRET);
        const user = await users.findOne({ _id: decoded.userId });
        // Reject tokens whose version is stale (e.g. after logout invalidated them).
        // Missing tokenVersion on either side defaults to 0, so pre-existing tokens stay valid.
        if (user && (decoded.tokenVersion || 0) !== (user.tokenVersion || 0)) {
            req.user = null;
            return next();
        }
        const regionConfig = user ? normalizeUserRegionConfig(user) : null;
        req.user = user ? {
            id: user._id,
            username: user.username,
            role: user.role,
            regions: regionConfig.regions,
            default_region: regionConfig.default_region,
            must_change_password: shouldRequirePasswordChange(user)
        } : null;
    } catch (err) {
        req.user = null;
    }
    next();
};

// Require authentication
const requireAuth = (req, res, next) => {
    if (!req.user) {
        return res.status(401).json({ error: '请先登录' });
    }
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

module.exports = { authenticate, requireAuth, requireRole, JWT_SECRET };
