const jwt = require('jsonwebtoken');
const { users } = require('../db/database');

const JWT_SECRET = 'gis-app-secret-key-2024';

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
        req.user = user ? { id: user._id, username: user.username, role: user.role } : null;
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
