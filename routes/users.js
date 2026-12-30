const express = require('express');
const bcrypt = require('bcryptjs');
const { users } = require('../db/database');
const { requireSuperAdmin } = require('../middleware/auth');
const { SUPER_ADMIN_USERNAME, SUPER_ADMIN_ROLE, effectiveRole } = require('../lib/admin-access');
const { validatePassword } = require('../lib/password-policy');
const { getRoleDefinition } = require('../lib/role-permissions');
const { settingChanges } = require('../lib/settings-audit');
const { scopeConsoleRegions, matchesConsoleRegion } = require('../lib/console-region-scope');
const { addSettingsLog } = require('./logs');
const {
    normalizeUserRegionConfig,
    normalizeUserRegions,
    normalizeDefaultRegion
} = require('../lib/region-access');

const router = express.Router();
const USER_AUDIT_FIELDS = { username: '用户名', role: '角色', regions: '授权地域', default_region: '默认地域' };

function serializeUser(user) {
    const regionConfig = normalizeUserRegionConfig(user);
    return {
        id: user._id,
        username: user.username,
        role: effectiveRole(user),
        regions: regionConfig.regions,
        default_region: regionConfig.default_region,
        must_change_password: !!user.must_change_password,
        created_at: user.created_at,
        last_login_at: user.last_login_at || null
    };
}

// Get all users (admin only)
router.get('/', requireSuperAdmin, scopeConsoleRegions, async (req, res) => {
    try {
        const allUsers = await users.find({}).sort({ _id: 1 });
        const result = allUsers.map(serializeUser)
            .filter(user => matchesConsoleRegion(req.consoleRegions, user.default_region));
        res.json(result);
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

// Create user (admin only)
router.post('/', requireSuperAdmin, async (req, res) => {
    try {
        const { username, password, role } = req.body;

        if (typeof username !== 'string' || !username.trim() || !password || typeof role !== 'string' || !role) {
            return res.status(400).json({ error: '用户名、密码和角色不能为空' });
        }
        if (username.trim().toLowerCase() === SUPER_ADMIN_USERNAME) {
            return res.status(400).json({ error: '超级管理员用户名不可分配' });
        }

        // 角色代码来自可配置角色定义（内置 normal/advanced/admin + 自定义角色）
        const roleDefinition = await getRoleDefinition(role);
        if (!roleDefinition || roleDefinition.code === SUPER_ADMIN_ROLE) {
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
            role: roleDefinition.code,
            regions,
            default_region: defaultRegion,
            must_change_password: true,
            created_at: new Date(),
            last_login_at: null
        });

        const result = serializeUser(newUser);
        await addSettingsLog(req.user, 'users', settingChanges(USER_AUDIT_FIELDS, null, result), { action: 'create', target: result.username });
        res.status(201).json(result);
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

// Update user (admin only)
router.put('/:id', requireSuperAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        const { username, password, role } = req.body;

        const user = await users.findOne({ _id: id });
        if (!user) {
            return res.status(404).json({ error: '用户不存在' });
        }

        const builtinAccount = user.username === SUPER_ADMIN_USERNAME;
        if (username !== undefined && (typeof username !== 'string' || !username.trim())) {
            return res.status(400).json({ error: '无效的用户名' });
        }
        if (username !== undefined && username !== user.username &&
            (builtinAccount || username.trim().toLowerCase() === SUPER_ADMIN_USERNAME)) {
            return res.status(400).json({ error: '超级管理员用户名不可修改或分配' });
        }

        const updates = {};

        if (role !== undefined && role !== null && role !== '') {
            const roleDefinition = typeof role === 'string' ? await getRoleDefinition(role) : null;
            if (!roleDefinition || builtinAccount !== (roleDefinition.code === SUPER_ADMIN_ROLE)) {
                return res.status(400).json({ error: '无效的角色' });
            }
            updates.role = roleDefinition.code;
        }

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

        const result = serializeUser(await users.findOne({ _id: id }));
        const changes = settingChanges(USER_AUDIT_FIELDS, serializeUser(user), result);
        if (updates.password) changes.push({ label: '密码', redacted: true });
        await addSettingsLog(req.user, 'users', changes, { target: result.username });
        res.json(result);
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

// Delete user (admin only)
router.delete('/:id', requireSuperAdmin, async (req, res) => {
    try {
        const { id } = req.params;

        const user = await users.findOne({ _id: id });
        if (!user) {
            return res.status(404).json({ error: '用户不存在' });
        }

        if (user.username === SUPER_ADMIN_USERNAME) {
            return res.status(400).json({ error: '不能删除内置超级管理员' });
        }

        // Prevent self-deletion
        if (id === req.user.id) {
            return res.status(400).json({ error: '不能删除自己' });
        }

        await users.remove({ _id: id });
        await addSettingsLog(req.user, 'users', settingChanges(USER_AUDIT_FIELDS, serializeUser(user), null), { action: 'delete', target: user.username });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

module.exports = router;
