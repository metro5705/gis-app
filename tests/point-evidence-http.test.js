'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const express = require('express');
const Datastore = require('nedb-promises');
const { buildBuiltinRoles } = require('../lib/role-permissions');

const db = Object.fromEntries(['points', 'images', 'users', 'logs', 'settings', 'recycleBin']
    .map(key => [key, Datastore.create({ inMemoryOnly: true })]));
const dbModule = require.resolve('../db/database');
require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: db };
const uploadDir = path.resolve(__dirname, '../public/uploads');
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/TKkAAAAASUVORK5CYII=', 'base64');
const sample = { name: '规则测试', color: 'blue', lng: 111, lat: 25 };
const adminRole = buildBuiltinRoles().find(role => role.code === 'admin');
const delegated = JSON.parse(JSON.stringify(adminRole.permissions));
const people = {
    admin: { id: 'administrator', username: 'admin', role: 'admin', tier: 'admin', permissions: adminRole.permissions },
    worker: { id: 'delegated-user', username: 'worker', role: 'delegate', tier: 'advanced', permissions: delegated },
    noMedia: { id: 'no-media', username: 'noMedia', role: 'other', tier: 'advanced', permissions: {
        ...delegated, construction: { ...delegated.construction, upload_media: { before: false, after: false, acceptance: false, rectification: false } }
    } }
};
for (const user of Object.values(people)) {
    user.regions = ['永州市'];
    user.default_region = '宁远';
}

let server, base;
test.before(async () => {
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => { req.user = people[req.get('x-fixture-user')]; next(); });
    app.use('/points', require('../routes/points'));
    await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}/points`;
});
test.after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    for (const image of await db.images.find({})) {
        await fs.rm(path.join(uploadDir, image.filename), { force: true });
    }
});

async function write(method, suffix, body, user = 'worker') {
    const multipart = body instanceof FormData;
    const response = await fetch(base + suffix, {
        method, headers: { 'x-fixture-user': user, ...(!multipart && { 'Content-Type': 'application/json' }) },
        body: multipart ? body : JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() };
}

function form(point, bytes = pixel) {
    const data = new FormData();
    data.append('point', JSON.stringify(point));
    data.append('before_media', new Blob([bytes], { type: 'image/png' }), 'fixture.png');
    return data;
}

async function seedPoint(extra = {}) {
    return db.points.insert({ ...sample, region: '宁远', visible_in_construction: true,
        visible_in_acceptance: true, acceptance_status: 'pending_acceptance', ...extra });
}

async function media(point, stage) {
    const data = new FormData();
    data.append('stage', stage);
    data.append('image', new Blob([pixel], { type: 'image/png' }), 'fixture.png');
    const response = await write('POST', `/${point._id}/images?view_mode=${stage === 'acceptance' ? 'acceptance' : 'construction'}`, data);
    assert.equal(response.status, 201, JSON.stringify(response.body));
}

function blocked(result, missing, admin = false) {
    assert.equal(result.status, 422, JSON.stringify(result.body));
    assert.equal(result.body.code, 'POINT_REQUIREMENTS_UNMET');
    assert.equal(result.body.can_override, admin);
    assert.deepEqual(result.body.missing, missing);
    assert.ok(result.body.error);
}

test('施工创建必须带已保存的整改前附件；伪造字段、管理员未确认均不落库', async () => {
    blocked(await write('POST', '', { ...sample, force_requirements: true, before_media: ['not-a-file'] }), ['before']);
    blocked(await write('POST', '', { ...sample, force_requirements: 'true' }, 'admin'), ['before'], true);
    assert.equal(await db.points.count({}), 0);
    const forced = await write('POST', '', { ...sample, force_requirements: true }, 'admin');
    assert.equal(forced.status, 201, JSON.stringify(forced.body));
    const valid = await write('POST', '', form(sample));
    assert.equal(valid.status, 201, JSON.stringify(valid.body));
    const stored = await db.images.findOne({ point_id: valid.body.id, stage: 'before' });
    assert.ok(stored);
    assert.deepEqual(await fs.readFile(path.join(uploadDir, stored.filename)), pixel);
    const empty = await write('POST', '', form({ ...sample, name: '空文件' }, Buffer.alloc(0)));
    assert.equal(empty.status, 400, JSON.stringify(empty.body));
    assert.equal(await db.points.count({ name: '空文件' }), 0);
    const disallowed = await write('POST', '', form({ ...sample, name: '附件权限检查' }), 'noMedia');
    assert.equal(disallowed.status, 403, JSON.stringify(disallowed.body));
    assert.equal(await db.points.count({ name: '附件权限检查' }), 0);
    assert.equal(await db.points.count({}), 2);
});

test('改为待割接或已完工需要整改后附件；普通修改不受影响', async () => {
    const point = await seedPoint();
    await media(point, 'before');
    for (const color of ['green', 'yellow']) {
        blocked(await write('PUT', `/${point._id}`, { color, force_requirements: true }), ['after']);
        assert.equal((await db.points.findOne({ _id: point._id })).color, 'blue');
    }
    await db.images.insert({ point_id: point._id, stage: 'after', filename: 'nonexistent-fixture.png' });
    blocked(await write('PUT', `/${point._id}`, { color: 'green' }), ['after']);
    const disjoint = await write('PUT', `/${point._id}`, { remark: '允许修改其他字段' });
    assert.equal(disjoint.status, 200);
    await media(point, 'after');
    const afterFile = (await db.images.find({ point_id: point._id, stage: 'after' })).find(image => image.md5);
    blocked(await write('PUT', `/${point._id}`, { color: 'green', pending_media_delete_ids: [afterFile._id] }), ['after']);
    for (const color of ['yellow', 'green']) {
        const saved = await write('PUT', `/${point._id}`, { color });
        assert.equal(saved.status, 200, JSON.stringify(saved.body));
        assert.equal(saved.body.color, color);
    }
});

test('验收改进度要求验收附件和实际填写的工作量，显式填入 0 视为非空', async () => {
    const point = await seedPoint();
    const suffix = `/${point._id}?view_mode=acceptance`;
    for (const acceptance_status of ['accepted', 'rectification_required']) {
        blocked(await write('PUT', suffix, { acceptance_status }), ['acceptance', 'acceptance_workload']);
    }
    blocked(await write('PUT', suffix, { acceptance_status: 'rectification_required', acceptance_workload: { pole_raise_count: 1 } }), ['acceptance']);
    assert.deepEqual((await db.points.findOne({ _id: point._id })).acceptance_workload, undefined);
    await media(point, 'acceptance');
    blocked(await write('PUT', suffix, { acceptance_status: 'rectification_required', acceptance_workload: { pole_raise_count: '  ' } }), ['acceptance_workload']);
    const saved = await write('PUT', suffix, { acceptance_status: 'rectification_required', acceptance_workload: { pole_raise_count: 0 } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const accepted = await write('PUT', suffix, { acceptance_status: 'accepted' });
    assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
    assert.equal(accepted.body.acceptance_status, 'accepted');
});

test('批量进度在确认前不写入任何点位，管理员确认后实际保存', async () => {
    const ready = await seedPoint();
    const missing = await seedPoint();
    await media(ready, 'after');
    const body = { ids: [ready._id, missing._id], color: 'green' };
    blocked(await write('PUT', '/batch/status', body, 'admin'), ['after'], true);
    assert.equal((await db.points.findOne({ _id: ready._id })).color, 'blue');
    blocked(await write('PUT', `/${missing._id}`, body, 'admin'), ['after'], true);
    assert.equal((await write('PUT', '/batch/status', { ...body, force_requirements: true }, 'admin')).status, 200);
    assert.equal((await db.points.findOne({ _id: missing._id })).color, 'green');
    assert.equal((await write('PUT', `/${missing._id}`, { color: 'green', remark: '不重复检查状态' })).status, 200);
});

test('施工批量新建不能跳过整改前附件；管理员可确认，验收新建不受影响', async () => {
    const body = { points: [{ ...sample, lng: 110, name: '批导' }] };
    blocked(await write('POST', '/batch', { ...body, force_requirements: true }), ['before']);
    blocked(await write('POST', '/batch', body, 'admin'), ['before'], true);
    assert.equal(await db.points.count({ name: '批导' }), 0);
    const valid = await write('POST', '/batch', { ...body, force_requirements: true }, 'admin');
    assert.equal(valid.status, 200);
    assert.equal(valid.body.imported_count, 1);
    assert.equal((await write('POST', '', { ...sample, view_mode: 'acceptance' })).status, 201);
});
