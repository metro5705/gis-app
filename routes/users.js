const express = require('express');
const bcrypt = require('bcryptjs');
const { users } = require('../db/database');
const { requireRole } = require('../middleware/auth');

const router = express.Router();

// Get all users (admin only)
router.get('/', requireRole('admin'), async (req, res) => {
    try {
        const allUsers = await users.find({}).sort({ _id: 1 });
        const result = allUsers.map(u => ({
            id: u._id,
            username: u.username,
            role: u.role,
            created_at: u.created_at
        }));
        res.json(result);
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

// Create user (admin only)
router.post('/', requireRole('admin'), async (req, res) => {
    try {
        const { username, password, role } = req.body;

        if (!username || !password || !role) {
            return res.status(400).json({ error: '用户名、密码和角色不能为空' });
        }

        if (!['normal', 'advanced', 'admin'].includes(role)) {
            return res.status(400).json({ error: '无效的角色' });
        }

        const existing = await users.findOne({ username });
        if (existing) {
            return res.status(400).json({ error: '用户名已存在' });
        }

        const hashedPassword = bcrypt.hashSync(password, 10);
        const newUser = await users.insert({
            username,
            password: hashedPassword,
            role,
            created_at: new Date()
        });

        res.status(201).json({
            id: newUser._id,
            username: newUser.username,
            role: newUser.role
        });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

// Update user (admin only)
router.put('/:id', requireRole('admin'), async (req, res) => {
    try {
        const { id } = req.params;
        const { username, password, role } = req.body;

        const user = await users.findOne({ _id: id });
        if (!user) {
            return res.status(404).json({ error: '用户不存在' });
        }

        // Prevent modifying last admin
        if (user.role === 'admin' && role !== 'admin') {
            const adminCount = await users.count({ role: 'admin' });
            if (adminCount <= 1) {
                return res.status(400).json({ error: '不能修改最后一个管理员的角色' });
            }
        }

        const updates = {};

        if (username && username !== user.username) {
            const existing = await users.findOne({ username, _id: { $ne: id } });
            if (existing) {
                return res.status(400).json({ error: '用户名已存在' });
            }
            updates.username = username;
        }

        if (password) {
            updates.password = bcrypt.hashSync(password, 10);
        }

        if (role && ['normal', 'advanced', 'admin'].includes(role)) {
            updates.role = role;
        }

        if (Object.keys(updates).length > 0) {
            await users.update({ _id: id }, { $set: updates });
        }

        const updatedUser = await users.findOne({ _id: id });
        res.json({
            id: updatedUser._id,
            username: updatedUser.username,
            role: updatedUser.role,
            created_at: updatedUser.created_at
        });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

// Delete user (admin only)
router.delete('/:id', requireRole('admin'), async (req, res) => {
    try {
        const { id } = req.params;

        const user = await users.findOne({ _id: id });
        if (!user) {
            return res.status(404).json({ error: '用户不存在' });
        }

        // Prevent deleting last admin
        if (user.role === 'admin') {
            const adminCount = await users.count({ role: 'admin' });
            if (adminCount <= 1) {
                return res.status(400).json({ error: '不能删除最后一个管理员' });
            }
        }

        // Prevent self-deletion
        if (id === req.user.id) {
            return res.status(400).json({ error: '不能删除自己' });
        }

        await users.remove({ _id: id });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

module.exports = router;
