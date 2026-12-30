'use strict';

/**
 * /api/roles — 可配置角色与字段权限管理。
 *
 * 挂载方式（server.js，属本次改动范围之外，需由主流程补一行）：
 *   const roleRoutes = require('./routes/roles');
 *   app.use('/api/roles', roleRoutes);
 *
 * GET    登录用户读取自己的角色；超级管理员读取全部及字段目录
 * POST   超级管理员：创建角色
 * PUT    超级管理员：修改角色（admin 不可修改）
 * DELETE 超级管理员：删除角色（内置角色不可删除；仍有用户时 409）
 */

const express = require('express');
const { requireAuth, requireSuperAdmin } = require('../middleware/auth');
const { isSuperAdmin, effectiveRole } = require('../lib/admin-access');
const { addSettingsLog } = require('./logs');
const { settingChanges } = require('../lib/settings-audit');
const {
    getPermissionCatalog,
    getRoleDefinition,
    listRolesWithCounts,
    createRole,
    updateRole,
    deleteRole
} = require('../lib/role-permissions');

const router = express.Router();

const catalog = getPermissionCatalog();
const labelsFor = entries => Object.fromEntries(entries.map(({ key, label }) => [key, label]));
const fieldLabels = labelsFor(catalog.fields);
const stageLabels = labelsFor(catalog.media_stages);
const tierLabels = labelsFor(catalog.tiers);

function roleChanges(before, after) {
    const describe = role => role && { name: role.name, tier: tierLabels[role.tier] };
    const changes = settingChanges({ name: '角色名称', tier: '角色级别' }, describe(before), describe(after));
    for (const mode of catalog.modes) {
        for (const { key, label, type, modes } of catalog.operations) {
            if (modes && !modes.includes(mode.key)) continue;
            const value = role => {
                const permission = role?.permissions?.[mode.key]?.[key];
                if (!permission && permission !== false) return null;
                if (type === 'fields') {
                    const fields = permission.fields.map(field => fieldLabels[field]).join('、') || '无';
                    return `${permission.enabled ? '启用' : '停用'}（字段：${fields}）`;
                }
                return type === 'media_stages' ? permission.map(stage => stageLabels[stage]) : permission;
            };
            changes.push(...settingChanges({ value: `${mode.label} · ${label}` }, { value: value(before) }, { value: value(after) }));
        }
    }
    return changes;
}

function auditRole(actor, action, before, after) {
    const { name, code } = after || before;
    return addSettingsLog(actor, 'roles', roleChanges(before, after), { action, target: `${name} (${code})` });
}

// Native clients still discover their own role through this endpoint.
router.get('/', requireAuth, async (req, res) => {
    try {
        if (!isSuperAdmin(req.user)) {
            const role = await getRoleDefinition(effectiveRole(req.user));
            if (!role) return res.json({ roles: [] });
            const { code, name, tier, builtin, immutable, permissions } = role;
            return res.json({ roles: [{ code, name, tier, builtin, immutable, permissions }] });
        }
        const roles = await listRolesWithCounts();
        res.json({
            roles,
            permission_catalog: getPermissionCatalog()
        });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

// POST /api/roles — 新建角色（管理员）
router.post('/', requireSuperAdmin, async (req, res) => {
    try {
        const result = await createRole(req.body, req.user);
        if (!result.ok) {
            return res.status(result.status || 400).json({
                error: result.error,
                ...(result.details ? { details: result.details } : {})
            });
        }
        await auditRole(req.user, 'create', null, result.role);
        res.status(result.status || 201).json(result.role);
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

// PUT /api/roles/:code — 修改角色（管理员；admin 角色不可修改）
router.put('/:code', requireSuperAdmin, async (req, res) => {
    try {
        const result = await updateRole(req.params.code, req.body, req.user);
        if (!result.ok) {
            return res.status(result.status || 400).json({
                error: result.error,
                ...(result.details ? { details: result.details } : {})
            });
        }
        await auditRole(req.user, 'update', result.previous, result.role);
        res.json(result.role);
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

// DELETE /api/roles/:code — 删除角色（管理员；内置角色不可删除；仍有用户时拒绝）
router.delete('/:code', requireSuperAdmin, async (req, res) => {
    try {
        const result = await deleteRole(req.params.code, req.user);
        if (!result.ok) {
            return res.status(result.status || 400).json({
                error: result.error,
                ...(result.user_count !== undefined ? { user_count: result.user_count } : {})
            });
        }
        await auditRole(req.user, 'delete', result.deleted, null);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

module.exports = router;
