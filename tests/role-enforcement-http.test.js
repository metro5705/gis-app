'use strict';

/**
 * End-to-end (HTTP) enforcement tests for the configurable role policy.
 *
 * The NeDB module is replaced with an in-memory stub *before* routes are
 * required, so these tests never open or write db/*.db.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs/promises');
const express = require('express');

const { buildBuiltinRoles } = require('../lib/role-permissions');

// ---------------------------------------------------------------------------
// In-memory NeDB stub (installed into require.cache before routes load)
// ---------------------------------------------------------------------------
function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

function matchesQuery(doc, query) {
    return Object.entries(query || {}).every(([key, expected]) => {
        const value = doc[key];
        if (expected && typeof expected === 'object' && !(expected instanceof Date)) {
            if (Array.isArray(expected.$in)) {
                return expected.$in.map(String).includes(String(value));
            }
            if (expected.$gte !== undefined) {
                return new Date(value).getTime() >= new Date(expected.$gte).getTime();
            }
            if (expected.$ne !== undefined) {
                return String(value) !== String(expected.$ne);
            }
        }
        if (key === '_id') return String(value) === String(expected);
        return value === expected;
    });
}

function createCollection(initialDocs = []) {
    let docs = initialDocs.map(clone);

    const collection = {
        find(query = {}) {
            const result = docs.filter(doc => matchesQuery(doc, query));
            return {
                sort() {
                    return Promise.resolve(result);
                },
                limit() {
                    return this;
                },
                then(resolve, reject) {
                    return Promise.resolve(result).then(resolve, reject);
                },
                catch(reject) {
                    return Promise.resolve(result).catch(reject);
                }
            };
        },
        async findOne(query = {}) {
            return docs.find(doc => matchesQuery(doc, query)) || null;
        },
        async insert(doc) {
            if (Array.isArray(doc)) return Promise.all(doc.map(item => collection.insert(item)));
            const inserted = { _id: crypto.randomUUID(), ...clone(doc) };
            docs.push(inserted);
            return clone(inserted);
        },
        async update(query, update, options = {}) {
            const index = docs.findIndex(doc => matchesQuery(doc, query));
            if (index === -1) {
                if (options.upsert) {
                    docs.push({ ...clone(query), ...clone(update.$set || {}) });
                    return 1;
                }
                return 0;
            }
            docs[index] = { ...docs[index], ...clone(update.$set || {}) };
            return 1;
        },
        async remove(query, options = {}) {
            const before = docs.length;
            if (options.multi) {
                docs = docs.filter(doc => !matchesQuery(doc, query));
            } else {
                const index = docs.findIndex(doc => matchesQuery(doc, query));
                if (index !== -1) docs.splice(index, 1);
            }
            return before - docs.length;
        },
        async count(query = {}) {
            return docs.filter(doc => matchesQuery(doc, query)).length;
        },
        all() {
            return docs.map(clone);
        }
    };
    return collection;
}

const seededPointId = 'point-1';
const fakeDb = {
    users: createCollection([
        { _id: 'u-normal', username: 'normal-user', role: 'normal' },
        { _id: 'u-advanced', username: 'advanced-user', role: 'advanced' }
    ]),
    points: createCollection([
        {
            _id: seededPointId,
            name: '原始点位',
            serial_id: '',
            color: 'blue',
            urgency: 'minor',
            lng: 116,
            lat: 39,
            reporter: '',
            remark: '',
            region: '宁远',
            batch: '',
            acceptance_status: 'pending_acceptance',
            acceptance_workload: {},
            visible_in_construction: true,
            visible_in_acceptance: false,
            creator_id: 'u-normal',
            created_at: new Date('2026-01-01T00:00:00Z'),
            status_changed_at: new Date('2026-01-01T00:00:00Z')
        }
    ]),
    images: createCollection([
        { _id: 'image-1', point_id: seededPointId, filename: 'a.jpg', stage: 'before', created_at: new Date() }
    ]),
    logs: createCollection([]),
    settings: createCollection([]),
    recycleBin: createCollection([])
};

const dbPath = require.resolve('../db/database');
require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: fakeDb
};

const pointRoutes = require('../routes/points');
const rolesRoutes = require('../routes/roles');

// ---------------------------------------------------------------------------
// Permissions fixtures
// ---------------------------------------------------------------------------
const builtins = Object.fromEntries(buildBuiltinRoles().map(role => [role.code, role]));

function clonePermissions(code) {
    return clone(builtins[code].permissions);
}

const limitedCreate = clonePermissions('normal');
limitedCreate.construction.create.fields = ['name', 'lng', 'lat'];

const limitedUpdate = clonePermissions('advanced');
limitedUpdate.construction.update.fields = ['remark'];

const blindPermissions = clonePermissions('normal');
blindPermissions.construction.read = false;
blindPermissions.acceptance.read = false;

const users = {
    admin: {
        id: 'u-admin',
        username: 'admin',
        role: 'admin',
        tier: 'admin',
        permissions: clonePermissions('admin'),
        regions: ['宁远'],
        default_region: '宁远'
    },
    normal: {
        id: 'u-normal',
        username: 'normal-user',
        role: 'normal',
        tier: 'normal',
        permissions: clonePermissions('normal'),
        regions: ['宁远'],
        default_region: '宁远'
    },
    advanced: {
        id: 'u-advanced',
        username: 'advanced-user',
        role: 'advanced',
        tier: 'advanced',
        permissions: clonePermissions('advanced'),
        regions: ['宁远'],
        default_region: '宁远'
    },
    limitedCreate: {
        id: 'u-clerk',
        username: 'clerk',
        role: 'clerk',
        tier: 'normal',
        permissions: limitedCreate,
        regions: ['宁远'],
        default_region: '宁远'
    },
    limitedUpdate: {
        id: 'u-editor',
        username: 'editor',
        role: 'editor',
        tier: 'advanced',
        permissions: limitedUpdate,
        regions: ['宁远'],
        default_region: '宁远'
    },
    blind: {
        id: 'u-blind',
        username: 'blind',
        role: 'blind',
        tier: 'normal',
        permissions: blindPermissions,
        regions: ['宁远'],
        default_region: '宁远'
    }
};

const app = express();
app.use(express.json());
// 模拟 authenticate 已注入的 req.user（带 tier/permissions）
app.use((req, res, next) => {
    req.user = users[req.headers['x-test-user']] || null;
    next();
});
app.use('/api/points', pointRoutes);
app.use('/api/roles', rolesRoutes);

let server;
let baseUrl;

test.before(async () => {
    server = http.createServer(app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    for (const media of fakeDb.images.all().filter(item => item.md5)) {
        await fs.rm(path.join(__dirname, '../public/uploads', media.filename), { force: true });
    }
});

function constructionCreateBody(point) {
    const form = new FormData();
    form.append('point', JSON.stringify(point));
    const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/TKkAAAAASUVORK5CYII=', 'base64');
    form.append('before_media', new Blob([pixel], { type: 'image/png' }), 'fixture.png');
    return form;
}

async function api(path, { method = 'GET', user = 'normal', body } = {}) {
    const multipart = body instanceof FormData;
    const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
            ...(!multipart ? { 'Content-Type': 'application/json' } : {}),
            ...(user ? { 'x-test-user': user } : {})
        },
        ...(body !== undefined ? { body: multipart ? body : JSON.stringify(body) } : {})
    });
    const text = await response.text();
    let payload = null;
    try {
        payload = text ? JSON.parse(text) : null;
    } catch (err) {
        payload = text;
    }
    return { status: response.status, body: payload };
}

test('读取接口遵循 read 权限（403 ROLE_DENIED）', async () => {
    const allowed = await api('/api/points');
    assert.equal(allowed.status, 200);
    assert.ok(Array.isArray(allowed.body));

    const denied = await api('/api/points', { user: 'blind' });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.code, 'ROLE_DENIED');
});

test('新建点位：普通用户在施工模式可建，字段越权返回 403 且不落库', async () => {
    const before = fakeDb.points.all().length;

    const created = await api('/api/points', {
        method: 'POST',
        user: 'normal',
        body: constructionCreateBody({ name: '新建点位', color: 'blue', urgency: 'minor', lng: 116.1, lat: 39.1 })
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.name, '新建点位');
    assert.equal(fakeDb.points.all().length, before + 1);

    const denied = await api('/api/points', {
        method: 'POST',
        user: 'limitedCreate',
        body: { name: '越权点位', color: 'blue', lng: 116.2, lat: 39.2 }
    });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.code, 'ROLE_FIELD_DENIED');
    assert.deepEqual(denied.body.denied_fields, ['color']);
    assert.equal(fakeDb.points.all().length, before + 1);
});

test('修改点位：未授权字段明确拒绝，已授权字段生效，地域仅管理员可改', async () => {
    const ok = await api(`/api/points/${seededPointId}`, {
        method: 'PUT',
        user: 'advanced',
        body: { remark: '已更新' }
    });
    assert.equal(ok.status, 200);
    const storedAfterUpdate = await fakeDb.points.findOne({ _id: seededPointId });
    assert.equal(storedAfterUpdate.remark, '已更新');

    const regionDenied = await api(`/api/points/${seededPointId}`, {
        method: 'PUT',
        user: 'advanced',
        body: { region: '冷水滩' }
    });
    assert.equal(regionDenied.status, 403);
    assert.deepEqual(regionDenied.body.denied_fields, ['region']);

    const fieldDenied = await api(`/api/points/${seededPointId}`, {
        method: 'PUT',
        user: 'limitedUpdate',
        body: { name: '改名' }
    });
    assert.equal(fieldDenied.status, 403);
    assert.equal(fieldDenied.body.code, 'ROLE_FIELD_DENIED');
    assert.deepEqual(fieldDenied.body.denied_fields, ['name']);

    // 同一角色的整包提交（未变更 name）不误报
    const noop = await api(`/api/points/${seededPointId}`, {
        method: 'PUT',
        user: 'limitedUpdate',
        body: { name: '原始点位', remark: '再次更新' }
    });
    assert.equal(noop.status, 200);
});

test('权限矩阵可为普通级别角色授予修改与媒体删除，收回后即拒绝', async () => {
    const original = users.normal.permissions;
    const configured = clone(original);
    configured.construction.update = { enabled: true, fields: ['remark'] };
    configured.construction.delete_media = ['before'];
    users.normal.permissions = configured;
    try {
        const updated = await api(`/api/points/${seededPointId}`, {
            method: 'PUT', user: 'normal', body: { remark: '配置授权生效' }
        });
        assert.equal(updated.status, 200);
        const deniedField = await api(`/api/points/${seededPointId}`, {
            method: 'PUT', user: 'normal', body: { name: '不得更名' }
        });
        assert.equal(deniedField.status, 403);
        assert.deepEqual(deniedField.body.denied_fields, ['name']);
        const media = await api(`/api/points/${seededPointId}/images/image-1`, {
            method: 'DELETE', user: 'normal'
        });
        assert.equal(media.status, 200);
    } finally {
        users.normal.permissions = original;
    }
    const revoked = await api(`/api/points/${seededPointId}`, {
        method: 'PUT', user: 'normal', body: { remark: '不能再修改' }
    });
    assert.equal(revoked.status, 403);
});

test('显式地域授权只能在用户可访问的地域内新建或迁移点位', async () => {
    const priorPermissions = users.normal.permissions;
    const priorRegions = users.normal.regions;
    const permissions = clone(priorPermissions);
    permissions.construction.create.fields.push('region');
    permissions.construction.update = { enabled: true, fields: ['region'] };
    users.normal.permissions = permissions;
    users.normal.regions = ['宁远', '祁阳'];
    let createdId;
    try {
        const base = { name: '地域授权测试', color: 'blue', lng: 111.7, lat: 25.7 };
        const denied = await api('/api/points', {
            method: 'POST', user: 'normal', body: { ...base, region: '冷水滩' }
        });
        assert.equal(denied.status, 403);
        assert.deepEqual(denied.body.denied_fields, ['region']);

        const created = await api('/api/points', {
            method: 'POST', user: 'normal', body: constructionCreateBody({ ...base, region: '祁阳' })
        });
        assert.equal(created.status, 201);
        createdId = created.body.id || created.body._id;
        assert.equal((await fakeDb.points.findOne({ _id: createdId })).region, '祁阳');

        const moved = await api(`/api/points/${createdId}`, {
            method: 'PUT', user: 'normal', body: { region: '宁远' }
        });
        assert.equal(moved.status, 200);
        assert.equal((await fakeDb.points.findOne({ _id: createdId })).region, '宁远');

        const escape = await api(`/api/points/${createdId}`, {
            method: 'PUT', user: 'normal', body: { region: '冷水滩' }
        });
        assert.equal(escape.status, 403);
        assert.equal((await fakeDb.points.findOne({ _id: createdId })).region, '宁远');
    } finally {
        users.normal.permissions = priorPermissions;
        users.normal.regions = priorRegions;
        if (createdId) await fakeDb.points.remove({ _id: createdId });
    }
});

test('删除点位：普通用户被默认权限矩阵拦截，高级用户可删', async () => {
    const denied = await api(`/api/points/${seededPointId}`, { method: 'DELETE', user: 'normal' });
    assert.equal(denied.status, 403);

    const deleted = await api(`/api/points/${seededPointId}`, { method: 'DELETE', user: 'advanced' });
    assert.equal(deleted.status, 200);
    assert.equal(deleted.body.success, true);
});

test('媒体删除：验收模式非整改阶段仅管理员，高级用户被拒', async () => {
    // 新建一个点位与图片，避免依赖已被删除的种子点位
    const point = await fakeDb.points.insert({
        name: '媒体点位',
        color: 'blue',
        urgency: 'minor',
        lng: 116,
        lat: 39,
        region: '宁远',
        creator_id: 'u-normal',
        created_at: new Date()
    });
    const image = await fakeDb.images.insert({
        point_id: point._id,
        filename: 'b.jpg',
        stage: 'before',
        created_at: new Date()
    });

    const denied = await api(`/api/points/${point._id}/images/${image._id}?view_mode=acceptance`, {
        method: 'DELETE',
        user: 'advanced'
    });
    assert.equal(denied.status, 403);

    const allowed = await api(`/api/points/${point._id}/images/${image._id}?view_mode=construction`, {
        method: 'DELETE',
        user: 'advanced'
    });
    assert.equal(allowed.status, 200);
});

test('未认证请求被拒绝', async () => {
    const response = await api('/api/points', { user: null });
    assert.equal(response.status, 401);
});

// ---------------------------------------------------------------------------
// /api/roles contract
// ---------------------------------------------------------------------------
test('GET /api/roles：登录可读，返回角色矩阵与字段目录', async () => {
    const response = await api('/api/roles', { user: 'normal' });
    assert.equal(response.status, 200);
    assert.ok(Array.isArray(response.body.roles));
    assert.deepEqual(response.body.roles.map(role => role.code), ['normal', 'advanced', 'admin']);

    const normal = response.body.roles[0];
    assert.equal(normal.tier, 'normal');
    assert.equal(normal.builtin, true);
    assert.equal(normal.immutable, false);
    assert.equal(typeof normal.user_count, 'number');
    assert.equal(normal.permissions.construction.create.enabled, true);
    assert.deepEqual(normal.permissions.acceptance.upload_media, ['rectification']);
    assert.ok(normal.permissions.construction.create.fields.includes('name'));

    const admin = response.body.roles.find(role => role.code === 'admin');
    assert.equal(admin.immutable, true);
    assert.equal(admin.permissions.acceptance.delete, true);
    assert.ok(admin.permissions.acceptance.delete_media.includes('rectification'));

    const catalog = response.body.permission_catalog;
    assert.deepEqual(catalog.modes.map(mode => mode.key), ['construction', 'acceptance']);
    assert.ok(catalog.fields.some(field => field.key === 'acceptance_workload'));
    assert.deepEqual(catalog.media_stages.map(stage => stage.key), ['before', 'after', 'acceptance', 'rectification']);
});

test('POST /api/roles：普通用户被拒，管理员创建成功，重复代码 409', async () => {
    const forbidden = await api('/api/roles', {
        method: 'POST',
        user: 'normal',
        body: { code: 'clerk', name: '录入员', tier: 'normal', permissions: clonePermissions('normal') }
    });
    assert.equal(forbidden.status, 403);

    const created = await api('/api/roles', {
        method: 'POST',
        user: 'admin',
        body: { code: 'clerk', name: '录入员', tier: 'normal', permissions: clonePermissions('normal') }
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.code, 'clerk');
    assert.equal(created.body.builtin, false);
    assert.equal(created.body.immutable, false);

    const duplicate = await api('/api/roles', {
        method: 'POST',
        user: 'admin',
        body: { code: 'clerk', name: '录入员2', tier: 'normal', permissions: clonePermissions('normal') }
    });
    assert.equal(duplicate.status, 409);

    const invalid = await api('/api/roles', {
        method: 'POST',
        user: 'admin',
        body: { code: 'clerk2', name: '录入员2', tier: 'admin', permissions: clonePermissions('normal') }
    });
    assert.equal(invalid.status, 400);
    assert.ok(Array.isArray(invalid.body.details));

    const list = await api('/api/roles', { user: 'admin' });
    assert.ok(list.body.roles.some(role => role.code === 'clerk'));
});

test('PUT /api/roles/:code：admin 角色不可改，自定义角色可按字段更新', async () => {
    const adminDenied = await api('/api/roles/admin', {
        method: 'PUT',
        user: 'admin',
        body: { name: '超级管理员' }
    });
    assert.equal(adminDenied.status, 403);

    const updatedPermissions = clonePermissions('normal');
    updatedPermissions.construction.update.enabled = true;
    updatedPermissions.construction.update.fields = ['remark'];
    const updated = await api('/api/roles/clerk', {
        method: 'PUT',
        user: 'admin',
        body: { name: '录入员（改）', permissions: updatedPermissions }
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.name, '录入员（改）');
    assert.deepEqual(updated.body.permissions.construction.update.fields, ['remark']);

    const unknown = await api('/api/roles/ghost', {
        method: 'PUT',
        user: 'admin',
        body: { name: 'ghost' }
    });
    assert.equal(unknown.status, 404);
});

test('DELETE /api/roles/:code：内置角色不可删，有用户时 409，空角色可删', async () => {
    const builtinDenied = await api('/api/roles/normal', { method: 'DELETE', user: 'admin' });
    assert.equal(builtinDenied.status, 403);

    const deleted = await api('/api/roles/clerk', { method: 'DELETE', user: 'admin' });
    assert.equal(deleted.status, 200);
    assert.equal(deleted.body.success, true);

    // 新建角色并挂一个用户后再删除：409
    await api('/api/roles', {
        method: 'POST',
        user: 'admin',
        body: { code: 'clerk2', name: '录入员2', tier: 'normal', permissions: clonePermissions('normal') }
    });
    await fakeDb.users.insert({ username: 'clerk2-user', role: 'clerk2', password: 'x' });

    const assigned = await api('/api/roles/clerk2', { method: 'DELETE', user: 'admin' });
    assert.equal(assigned.status, 409);
    assert.equal(assigned.body.user_count, 1);

    const list = await api('/api/roles', { user: 'admin' });
    assert.ok(!list.body.roles.some(role => role.code === 'clerk'));
    assert.ok(list.body.roles.some(role => role.code === 'clerk2'));
});
