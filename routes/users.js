const express = require('express');
const bcrypt = require('bcryptjs');
const { users } = require('../db/database');
const { requireRole } = require('../middleware/auth');
const { validatePassword } = require('../lib/password-policy');
const {
    normalizeUserRegionConfig,
    normalizeUserRegions,
    normalizeDefaultRegion
} = require('../lib/region-access');

const router = express.Router();

function serializeUser(user) {
    const regionConfig = normalizeUserRegionConfig(user);
    return {
        id: user._id,
        username: user.username,
        role: user.role,
        regions: regionConfig.regions,
        default_region: regionConfig.default_region,
        must_change_password: !!user.must_change_password,
        created_at: user.created_at,
        last_login_at: user.last_login_at || null
    };
}

// Get all users (admin only)
router.get('/', requireRole('admin'), async (req, res) => {
    try {
        const allUsers = await users.find({}).sort({ _id: 1 });
        const result = allUsers.map(serializeUser);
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

        const passwordCheck = validatePassword(password);
        if (!passwordCheck.valid) {
            return res.status(400).json({ error: passwordCheck.error });
        }

        const existing = await users.findOne({ username });
        if (existing) {
            return res.status(400).json({ error: '用户名已存在' });
        }

        const hashedPassword = bcrypt.hashSync(password, 10);
        const regions = normalizeUserRegions(req.body.regions);
        const defaultRegion = normalizeDefaultRegion(req.body.default_region, regions);
        const newUser = await users.insert({
            username,
            password: hashedPassword,
            role,
            regions,
            default_region: defaultRegion,
            must_change_password: true,
            created_at: new Date(),
            last_login_at: null
        });

        res.status(201).json(serializeUser(newUser));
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
            const passwordCheck = validatePassword(password);
            if (!passwordCheck.valid) {
                return res.status(400).json({ error: passwordCheck.error });
            }
            updates.password = bcrypt.hashSync(password, 10);
            updates.must_change_password = true;
        }

        if (role && ['normal', 'advanced', 'admin'].includes(role)) {
            updates.role = role;
        }

        if (req.body.regions !== undefined || req.body.default_region !== undefined) {
            const regions = normalizeUserRegions(
                req.body.regions !== undefined ? req.body.regions : user.regions,
                normalizeUserRegionConfig(user).regions
            );
            updates.regions = regions;
            updates.default_region = normalizeDefaultRegion(
                req.body.default_region !== undefined ? req.body.default_region : user.default_region,
                regions
            );
        }

        if (Object.keys(updates).length > 0) {
            await users.update({ _id: id }, { $set: updates });
        }

        const updatedUser = await users.findOne({ _id: id });
        res.json(serializeUser(updatedUser));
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
