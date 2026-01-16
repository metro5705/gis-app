const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { users } = require('../db/database');
const { JWT_SECRET } = require('../middleware/auth');
const { addLog, LOG_TYPES } = require('./logs');

const router = express.Router();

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

        const token = jwt.sign({ userId: user._id }, JWT_SECRET, { expiresIn: '7d' });

        // Record login log
        await addLog(LOG_TYPES.LOGIN, user._id, user.username, { ip: req.ip });

        res.json({
            token,
            user: {
                id: user._id,
                username: user.username,
                role: user.role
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

module.exports = router;
