'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const policyModule = require('../lib/role-permissions');

const {
    buildBuiltinRoles,
    getPermissionCatalog,
    validatePermissionSet,
    validateRolePayload,
    evaluatePointWrite,
    evaluateMediaStage,
    evaluatePointDelete,
    evaluateModeRead,
    evaluateModeWrite,
    tierSatisfies,
    getRequiredTierLevel,
    createRolePolicy
} = policyModule;

// ---------------------------------------------------------------------------
// In-memory stores: tests never touch db/settings.db or db/users.db.
// ---------------------------------------------------------------------------
function createMemorySettingsStore(initialDoc = null) {
    let doc = initialDoc ? JSON.parse(JSON.stringify(initialDoc)) : null;
    return {
        async findOne(query) {
            if (!doc || doc._id !== query._id) return null;
            return JSON.parse(JSON.stringify(doc));
        },
        async update(query, update) {
            const current = doc && doc._id === query._id ? doc : { _id: query._id };
            doc = { ...current, ...JSON.parse(JSON.stringify(update.$set || {})) };
            return 1;
        },
        readDoc() {
            return doc ? JSON.parse(JSON.stringify(doc)) : null;
        }
    };
}

function createMemoryUsersStore(countsByRole = {}) {
    return {
        async count(query = {}) {
            return countsByRole[query.role] || 0;
        }
    };
}

function makePolicy(options = {}) {
    return createRolePolicy({
        store: options.store || createMemorySettingsStore(),
        usersStore: options.usersStore || createMemoryUsersStore()
    });
}

function getBuiltin(code) {
    return buildBuiltinRoles().find(role => role.code === code);
}

function validPermissions() {
    return getBuiltin('normal').permissions;
}

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

// ---------------------------------------------------------------------------
// Built-in defaults must preserve current production behaviour
// ---------------------------------------------------------------------------
test('内置角色默认权限保持现存行为', () => {
    const normal = getBuiltin('normal');
    const advanced = getBuiltin('advanced');
    const admin = getBuiltin('admin');

    assert.equal(normal.tier, 'normal');
    assert.equal(advanced.tier, 'advanced');
    assert.equal(admin.tier, 'admin');
    assert.equal(admin.immutable, true);

    // 普通用户：施工模式可新建，不可修改/删除；验收模式只读
    assert.equal(normal.permissions.construction.create.enabled, true);
    assert.equal(normal.permissions.construction.update.enabled, false);
    assert.equal(normal.permissions.construction.delete, false);
    assert.equal(normal.permissions.acceptance.create.enabled, false);
    assert.deepEqual(normal.permissions.acceptance.upload_media, ['rectification']);
    assert.deepEqual(normal.permissions.acceptance.delete_media, []);

    // 高级用户：施工模式可改可删；验收模式只读 + 整改照片
    assert.equal(advanced.permissions.construction.update.enabled, true);
    assert.equal(advanced.permissions.construction.delete, true);
    assert.equal(advanced.permissions.acceptance.update.enabled, false);
    assert.deepEqual(advanced.permissions.acceptance.delete_media, ['rectification']);

    // 管理员：两模式全字段 + 全部媒体阶段
    for (const mode of ['construction', 'acceptance']) {
        assert.equal(admin.permissions[mode].create.enabled, true);
        assert.equal(admin.permissions[mode].update.enabled, true);
        assert.equal(admin.permissions[mode].delete, true);
        assert.deepEqual(admin.permissions[mode].upload_media, ['before', 'after', 'acceptance', 'rectification']);
        assert.deepEqual(admin.permissions[mode].delete_media, ['before', 'after', 'acceptance', 'rectification']);
        assert.ok(admin.permissions[mode].create.fields.includes('region'));
        assert.ok(!normal.permissions[mode].create.fields.includes('region'));
    }
});

test('requireRole 级别语义：取最低门槛，且自定义角色不能达到 admin 级别', () => {
    assert.equal(getRequiredTierLevel(['normal', 'advanced', 'admin']), 1);
    assert.equal(getRequiredTierLevel(['advanced', 'admin']), 2);
    assert.equal(getRequiredTierLevel(['admin']), 3);

    assert.equal(tierSatisfies(['normal', 'advanced', 'admin'], 'normal'), true);
    assert.equal(tierSatisfies(['advanced', 'admin'], 'normal'), false);
    assert.equal(tierSatisfies(['advanced', 'admin'], 'advanced'), true);
    assert.equal(tierSatisfies(['admin'], 'advanced'), false);
    assert.equal(tierSatisfies(['normal'], null), false);
    assert.equal(tierSatisfies(['normal'], undefined), false);
});

// ---------------------------------------------------------------------------
// Permission config validation
// ---------------------------------------------------------------------------
test('权限配置校验：接受规范结构与显式地域授权，拒绝未知键和字段', () => {
    assert.equal(validatePermissionSet(validPermissions(), { roleCode: 'normal' }).ok, true);

    const unknownMode = { ...clone(validPermissions()), superuser: clone(validPermissions().construction) };
    const unknownModeResult = validatePermissionSet(unknownMode, { roleCode: 'normal' });
    assert.equal(unknownModeResult.ok, false);
    assert.ok(unknownModeResult.errors.some(err => err.path === 'permissions.superuser'));

    const unknownOperation = clone(validPermissions());
    unknownOperation.construction.publish = { enabled: true, fields: [] };
    const unknownOperationResult = validatePermissionSet(unknownOperation, { roleCode: 'normal' });
    assert.equal(unknownOperationResult.ok, false);
    assert.ok(unknownOperationResult.errors.some(err => err.path === 'permissions.construction.publish'));

    const unknownField = clone(validPermissions());
    unknownField.construction.create.fields.push('serial_id');
    const unknownFieldResult = validatePermissionSet(unknownField, { roleCode: 'normal' });
    assert.equal(unknownFieldResult.ok, false);
    assert.ok(unknownFieldResult.errors.some(err => /未知字段/.test(err.message)));

    // 地域可授予非管理员，执行时仍不得超出用户所属地域范围。
    const regionField = clone(validPermissions());
    regionField.construction.create.fields.push('region');
    const regionFieldResult = validatePermissionSet(regionField, { roleCode: 'normal' });
    assert.equal(regionFieldResult.ok, true);
    // admin 角色允许包含 region
    const adminPermissions = getBuiltin('admin').permissions;
    assert.equal(validatePermissionSet(adminPermissions, { roleCode: 'admin' }).ok, true);

    // visible_in_acceptance 仅支持修改操作
    const visibleOnCreate = clone(validPermissions());
    visibleOnCreate.construction.create.fields.push('visible_in_acceptance');
    const visibleOnCreateResult = validatePermissionSet(visibleOnCreate, { roleCode: 'normal' });
    assert.equal(visibleOnCreateResult.ok, false);
    assert.ok(visibleOnCreateResult.errors.some(err => /不支持新建操作/.test(err.message)));

    // 非法媒体阶段
    const badStage = clone(validPermissions());
    badStage.construction.upload_media.push('screenshot');
    const badStageResult = validatePermissionSet(badStage, { roleCode: 'normal' });
    assert.equal(badStageResult.ok, false);
    assert.ok(badStageResult.errors.some(err => /未知媒体阶段/.test(err.message)));

    // create/update 必须是对象而不是布尔值
    const booleanCreate = clone(validPermissions());
    booleanCreate.construction.create = true;
    const booleanCreateResult = validatePermissionSet(booleanCreate, { roleCode: 'normal' });
    assert.equal(booleanCreateResult.ok, false);
    assert.ok(booleanCreateResult.errors.some(err => /必须是对象/.test(err.message)));
});

test('角色载荷校验：保留代码、禁止 admin 代码与 admin 级别、内置角色级别锁定', () => {
    const create = validateRolePayload({
        code: 'inspector',
        name: '巡检员',
        tier: 'normal',
        permissions: validPermissions()
    });
    assert.equal(create.ok, true);
    assert.equal(create.value.code, 'inspector');

    // 未提供 permissions 时按 tier 复制同级别内置角色
    const withoutPermissions = validateRolePayload({ code: 'auditor', name: '审计员', tier: 'advanced' });
    assert.equal(withoutPermissions.ok, true);
    assert.deepEqual(withoutPermissions.value.permissions, getBuiltin('advanced').permissions);

    assert.equal(validateRolePayload({ code: 'admin', name: 'x', tier: 'normal' }).ok, false);
    assert.equal(validateRolePayload({ code: 'Bad Code', name: 'x', tier: 'normal' }).ok, false);
    assert.equal(validateRolePayload({ code: 'ops', name: '', tier: 'normal' }).ok, false);
    assert.equal(validateRolePayload({ code: 'ops', name: '运维', tier: 'admin' }).ok, false);
    assert.equal(validateRolePayload({ code: 'ops', name: '运维', tier: 'normal', extra: 1 }).ok, false);

    // 修改内置角色：tier 不可变
    const existing = getBuiltin('normal');
    const tierChange = validateRolePayload(
        { name: '普通用户', tier: 'advanced', permissions: existing.permissions },
        { isUpdate: true, existing }
    );
    assert.equal(tierChange.ok, false);
    assert.ok(tierChange.errors.some(err => err.path === 'tier'));
});

// ---------------------------------------------------------------------------
// Field-level evaluation
// ---------------------------------------------------------------------------
test('字段权限：普通用户施工模式可新建但不能修改，越权字段被明确拒绝', () => {
    const permissions = getBuiltin('normal').permissions;

    const create = evaluatePointWrite({
        permissions,
        mode: 'construction',
        operation: 'create',
        body: { name: 'A', lng: 1, lat: 2, color: 'blue', urgency: 'minor', remark: '' },
        actorRole: 'normal',
        defaultRegion: '宁远'
    });
    assert.equal(create.allowed, true);

    // 未授予地域字段时，创建请求不能借客户端传值指定其他地域。
    const createWithRegion = evaluatePointWrite({
        permissions,
        mode: 'construction',
        operation: 'create',
        body: { name: 'A', lng: 1, lat: 2, color: 'blue', region: '冷水滩' },
        actorRole: 'normal',
        defaultRegion: '宁远'
    });
    assert.equal(createWithRegion.allowed, false);
    assert.deepEqual(createWithRegion.denied_fields, ['region']);

    const updateDenied = evaluatePointWrite({
        permissions,
        mode: 'construction',
        operation: 'update',
        body: { color: 'green' },
        existingPoint: { color: 'blue', region: '宁远' },
        actorRole: 'normal'
    });
    assert.equal(updateDenied.allowed, false);
    assert.equal(updateDenied.code, 'ROLE_OPERATION_DENIED');

    const acceptanceCreate = evaluatePointWrite({
        permissions,
        mode: 'acceptance',
        operation: 'create',
        body: { name: 'A', acceptance_status: 'pending_acceptance' },
        actorRole: 'normal'
    });
    assert.equal(acceptanceCreate.allowed, false);
});

test('字段权限：高级用户施工模式可改字段，但不能改地域，且整包提交的未变更字段不报错', () => {
    const permissions = getBuiltin('advanced').permissions;
    const existingPoint = {
        name: 'A',
        color: 'blue',
        urgency: 'minor',
        lng: 1,
        lat: 2,
        reporter: 'r',
        remark: 'm',
        batch: 'B1',
        region: '宁远',
        acceptance_status: 'pending_acceptance',
        acceptance_issue: '',
        acceptance_workload: { new_overhead_km: 1 },
        visible_in_acceptance: false
    };

    const fullPayload = evaluatePointWrite({
        permissions,
        mode: 'construction',
        operation: 'update',
        body: { ...existingPoint, color: 'green' },
        existingPoint,
        actorRole: 'advanced',
        defaultRegion: '宁远'
    });
    assert.equal(fullPayload.allowed, true);

    const regionChange = evaluatePointWrite({
        permissions,
        mode: 'construction',
        operation: 'update',
        body: { region: '冷水滩' },
        existingPoint,
        actorRole: 'advanced',
        defaultRegion: '宁远'
    });
    assert.equal(regionChange.allowed, false);
    assert.deepEqual(regionChange.denied_fields, ['region']);

    // 自定义角色只允许 remark，提交 name 变更被拒绝，提交未变更 name 放行
    const limitedPermissions = clone(permissions);
    limitedPermissions.construction.update.fields = ['remark'];
    const denied = evaluatePointWrite({
        permissions: limitedPermissions,
        mode: 'construction',
        operation: 'update',
        body: { name: 'B', remark: 'new' },
        existingPoint,
        actorRole: 'advanced'
    });
    assert.equal(denied.allowed, false);
    assert.deepEqual(denied.denied_fields, ['name']);
    assert.match(denied.error, /点位名称/);

    const noop = evaluatePointWrite({
        permissions: limitedPermissions,
        mode: 'construction',
        operation: 'update',
        body: { name: 'A', remark: 'new' },
        existingPoint,
        actorRole: 'advanced'
    });
    assert.equal(noop.allowed, true);
});

test('媒体与删除权限按模式和阶段分别判定', () => {
    const normal = getBuiltin('normal').permissions;
    const advanced = getBuiltin('advanced').permissions;
    const admin = getBuiltin('admin').permissions;

    assert.equal(evaluateMediaStage({ permissions: normal, mode: 'construction', action: 'upload_media', stage: 'before' }).allowed, true);
    assert.equal(evaluateMediaStage({ permissions: normal, mode: 'construction', action: 'delete_media', stage: 'before' }).allowed, false);
    assert.equal(evaluateMediaStage({ permissions: normal, mode: 'acceptance', action: 'upload_media', stage: 'rectification' }).allowed, true);
    assert.equal(evaluateMediaStage({ permissions: normal, mode: 'acceptance', action: 'delete_media', stage: 'rectification' }).allowed, false);
    assert.equal(evaluateMediaStage({ permissions: advanced, mode: 'acceptance', action: 'delete_media', stage: 'rectification' }).allowed, true);
    assert.equal(evaluateMediaStage({ permissions: advanced, mode: 'acceptance', action: 'delete_media', stage: 'before' }).allowed, false);
    assert.equal(evaluateMediaStage({ permissions: admin, mode: 'acceptance', action: 'delete_media', stage: 'before' }).allowed, true);

    assert.equal(evaluatePointDelete({ permissions: normal, mode: 'construction' }).allowed, false);
    assert.equal(evaluatePointDelete({ permissions: advanced, mode: 'construction' }).allowed, true);
    assert.equal(evaluatePointDelete({ permissions: advanced, mode: 'acceptance' }).allowed, false);
    assert.equal(evaluatePointDelete({ permissions: admin, mode: 'acceptance' }).allowed, true);

    assert.equal(evaluateModeWrite({ permissions: advanced, mode: 'acceptance' }), false);
    assert.equal(evaluateModeWrite({ permissions: admin, mode: 'acceptance' }), true);
    // 仅有媒体上传权限不算“模式可写”，避免绕过点位字段校验
    const mediaOnly = clone(normal);
    mediaOnly.acceptance.create.enabled = false;
    mediaOnly.acceptance.update.enabled = false;
    mediaOnly.acceptance.delete = false;
    assert.equal(evaluateModeWrite({ permissions: mediaOnly, mode: 'acceptance' }), false);

    assert.equal(evaluateModeRead({ permissions: normal, mode: 'acceptance' }).allowed, true);
    const noRead = clone(normal);
    noRead.construction.read = false;
    assert.equal(evaluateModeRead({ permissions: noRead, mode: 'construction' }).allowed, false);
});

// ---------------------------------------------------------------------------
// Store-backed role CRUD
// ---------------------------------------------------------------------------
test('角色列表默认内置，admin 权限不可被持久化数据篡改', async () => {
    const tamperedAdmin = clone(getBuiltin('admin'));
    tamperedAdmin.permissions.construction.update.fields = [];
    tamperedAdmin.permissions.construction.delete = false;
    const store = createMemorySettingsStore({
        _id: 'role_permissions',
        roles: [tamperedAdmin]
    });
    const policy = makePolicy({ store });

    const roles = await policy.listRoleDefinitions();
    const admin = roles.find(role => role.code === 'admin');
    assert.equal(admin.immutable, true);
    assert.equal(admin.permissions.construction.delete, true);
    assert.ok(admin.permissions.construction.update.fields.includes('name'));

    const codes = roles.map(role => role.code).sort();
    assert.deepEqual(codes, ['admin', 'advanced', 'normal']);
});

test('角色 CRUD：创建、修改、删除与保护规则', async () => {
    const store = createMemorySettingsStore();
    const usersStore = createMemoryUsersStore({ inspector: 2 });
    const policy = makePolicy({ store, usersStore });

    const created = await policy.createRole({
        code: 'inspector',
        name: '巡检员',
        tier: 'normal',
        permissions: validPermissions()
    }, { username: 'admin' });
    assert.equal(created.ok, true);
    assert.equal(created.status, 201);

    const duplicate = await policy.createRole({
        code: 'inspector',
        name: '巡检员2',
        tier: 'normal',
        permissions: validPermissions()
    }, { username: 'admin' });
    assert.equal(duplicate.ok, false);
    assert.equal(duplicate.status, 409);

    const invalid = await policy.createRole({
        code: 'ops',
        name: '运维',
        tier: 'admin',
        permissions: validPermissions()
    }, { username: 'admin' });
    assert.equal(invalid.ok, false);
    assert.equal(invalid.status, 400);

    const updatedPermissions = clone(validPermissions());
    updatedPermissions.construction.update.enabled = true;
    updatedPermissions.construction.update.fields = ['remark'];
    const updated = await policy.updateRole('inspector', {
        name: '巡检员（改）',
        permissions: updatedPermissions
    }, { username: 'admin' });
    assert.equal(updated.ok, true);
    assert.equal(updated.role.name, '巡检员（改）');
    assert.deepEqual(updated.role.permissions.construction.update.fields, ['remark']);

    const adminUpdate = await policy.updateRole('admin', { name: '超级管理员' }, { username: 'admin' });
    assert.equal(adminUpdate.ok, false);
    assert.equal(adminUpdate.status, 403);

    const deleteBuiltin = await policy.deleteRole('admin', { username: 'admin' });
    assert.equal(deleteBuiltin.ok, false);
    assert.equal(deleteBuiltin.status, 403);

    const deleteAssignable = await policy.deleteRole('normal', { username: 'admin' });
    assert.equal(deleteAssignable.ok, false);
    assert.equal(deleteAssignable.status, 403);

    const deleteAssigned = await policy.deleteRole('inspector', { username: 'admin' });
    assert.equal(deleteAssigned.ok, false);
    assert.equal(deleteAssigned.status, 409);
    assert.equal(deleteAssigned.user_count, 2);

    const unassignedPolicy = makePolicy({ store, usersStore: createMemoryUsersStore({}) });
    const deleted = await unassignedPolicy.deleteRole('inspector', { username: 'admin' });
    assert.equal(deleted.ok, true);
    const roles = await unassignedPolicy.listRoleDefinitions();
    assert.ok(!roles.some(role => role.code === 'inspector'));

    // 落库内容只包含角色定义，可被重新加载
    const stored = store.readDoc();
    assert.equal(stored._id, 'role_permissions');
    assert.ok(Array.isArray(stored.roles));
    assert.ok(stored.roles.some(role => role.code === 'normal'));
});

test('用户角色解析：未知角色 fail closed，自定义角色按自身权限生效', async () => {
    const store = createMemorySettingsStore();
    const policy = makePolicy({ store });

    const unknown = await policy.resolveUserRole({ role: 'ghost' });
    assert.equal(unknown.permissions, null);
    assert.equal(unknown.tier, null);

    await policy.createRole({
        code: 'clerk',
        name: '录入员',
        tier: 'normal',
        permissions: validPermissions()
    }, { username: 'admin' });

    const clerk = await policy.resolveUserRole({ role: 'clerk' });
    assert.equal(clerk.tier, 'normal');
    assert.equal(clerk.permissions.construction.create.enabled, true);

    // req.user.permissions 已由 authenticate 注入时不再查库
    const injected = { role: 'clerk', permissions: validPermissions() };
    const permissions = await policy.resolveUserPermissions(injected);
    assert.equal(permissions.construction.create.enabled, true);

    const deleteCheck = await policy.checkPointDelete({ user: { role: 'clerk', tier: 'normal' }, mode: 'construction' });
    assert.equal(deleteCheck.allowed, false);
});

test('权限字段目录完整覆盖可写字段与媒体阶段', () => {
    const catalog = getPermissionCatalog();
    assert.deepEqual(catalog.modes.map(mode => mode.key), ['construction', 'acceptance']);
    assert.deepEqual(catalog.media_stages.map(stage => stage.key), ['before', 'after', 'acceptance', 'rectification']);
    assert.ok(catalog.fields.some(field => field.key === 'acceptance_workload'));
    assert.ok(catalog.fields.some(field => field.key === 'visible_in_acceptance' && field.operations.includes('update')));
    const region = catalog.fields.find(field => field.key === 'region');
    assert.equal(region.admin_only, false);
    assert.ok(catalog.tiers.some(tier => tier.key === 'admin' && tier.admin_only === true));
});
