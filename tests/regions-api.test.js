const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const express = require('express');

const regionAccess = require('../lib/region-access');
const { createRegionsRouter } = require('../routes/regions');

function matchesQuery(doc, query) {
    return Object.entries(query || {}).every(([key, expected]) => {
        if (key === '$or') {
            return Array.isArray(expected) && expected.some(clause => matchesQuery(doc, clause));
        }
        const actual = key.split('.').reduce((value, part) => (value == null ? undefined : value[part]), doc);
        if (expected && typeof expected === 'object' && Array.isArray(expected.$in)) {
            return expected.$in.includes(actual);
        }
        if (Array.isArray(actual)) return actual.includes(expected);
        return actual === expected;
    });
}

function makeCollection(items = []) {
    return {
        items,
        async count(query = {}) {
            return items.filter(item => matchesQuery(item, query)).length;
        }
    };
}

function authMiddlewares() {
    const requireAuth = (req, res, next) => {
        if (!req.user) return res.status(401).json({ error: '请先登录' });
        next();
    };
    const requireRole = (...roles) => (req, res, next) => {
        if (!req.user) return res.status(401).json({ error: '请先登录' });
        if (req.user.role === 'admin' || roles.includes(req.user.role)) return next();
        return res.status(403).json({ error: '权限不足' });
    };
    return { requireAuth, requireRole };
}

async function setup(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gis-regions-api-'));
    regionAccess.configureRegionStore({ dbPath: path.join(dir, 'regions.db'), resetCache: true });

    const deps = {
        users: makeCollection([]),
        points: makeCollection([]),
        recycleBin: makeCollection([])
    };
    const { requireAuth, requireRole } = authMiddlewares();
    const router = createRegionsRouter({ deps, requireAuth, requireRole });

    const app = express();
    app.use(express.json());
    // 模拟 server.js 的 authenticate：从测试头注入 req.user
    app.use((req, res, next) => {
        const role = req.headers['x-test-role'];
        req.user = role ? { id: 'u1', username: 'tester', role } : null;
        next();
    });
    app.use('/api/regions', router);

    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;

    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (err) { /* ignore */ }
    });

    async function api(method, urlPath, options = {}) {
        const headers = {};
        if (options.role) headers['x-test-role'] = options.role;
        if (options.body !== undefined) headers['content-type'] = 'application/json';
        const response = await fetch(base + urlPath, {
            method,
            headers,
            body: options.body === undefined ? undefined : JSON.stringify(options.body)
        });
        let json = null;
        try { json = await response.json(); } catch (err) { /* no body */ }
        return { status: response.status, body: json };
    }

    return { deps, api };
}

test('region GET requires authentication and returns the agreed shape', async t => {
    const { api } = await setup(t);

    const anonymous = await api('GET', '/api/regions');
    assert.equal(anonymous.status, 401);

    const response = await api('GET', '/api/regions', { role: 'normal' });
    assert.equal(response.status, 200);
    assert.deepEqual(Object.keys(response.body).sort(), ['regions', 'root']);
    assert.equal(response.body.root.id, regionAccess.ROOT_REGION_ID);
    assert.equal(response.body.root.name, '永州市');
    assert.ok(Number.isFinite(response.body.root.center.lng));
    assert.ok(Number.isFinite(response.body.root.center.lat));

    assert.equal(response.body.regions.length, 11);
    const names = response.body.regions.map(region => region.name);
    assert.deepEqual(names, ['冷水滩', '祁阳', '零陵', '东安', '双牌', '道县', '宁远', '新田', '蓝山', '江永', '江华']);
    response.body.regions.forEach(region => {
        assert.ok(region.id);
        assert.equal(region.parent_id, regionAccess.ROOT_REGION_ID);
        assert.equal(region.level, 2);
        assert.deepEqual(Object.keys(region.center).sort(), ['lat', 'lng']);
        assert.ok(Number.isFinite(region.center.lng));
        assert.ok(Number.isFinite(region.center.lat));
    });
});

test('creates first-level peers of 永州市 and requires a first-level parent for new second-level tags', async t => {
    const { api } = await setup(t);
    const create = body => api('POST', '/api/regions', { role: 'admin', body });
    const first = await create({ name: '新一级', level: 1 });
    assert.equal(first.status, 201);
    assert.equal(first.body.region.parent_id, null);
    assert.equal(first.body.region.level, 1);

    const parentId = first.body.region.id;
    const second = await create({ name: '新二级', level: 2, parent_id: parentId });
    assert.equal(second.status, 201);
    assert.equal(second.body.region.level, 2);
    assert.equal(second.body.region.parent_id, parentId);

    for (const body of [
        { level: 2 },
        { level: 2, parent_id: '' },
        { level: 2, parent_id: second.body.region.id },
        { level: 1, parent_id: parentId },
        { level: 3, parent_id: parentId }
    ]) {
        assert.equal((await create({ name: '层级无效', ...body })).status, 400);
    }
    await regionAccess.initializeRegions({ force: true });
    const list = await api('GET', '/api/regions', { role: 'admin' });
    assert.deepEqual(list.body.regions.filter(region => region.id === parentId || region.id === second.body.region.id)
        .map(({ level, parent_id }) => [level, parent_id]), [[1, null], [2, parentId]]);
});

test('reparents a referenced second-level label without changing its identity', async t => {
    const { api, deps } = await setup(t);
    const admin = { role: 'admin' };
    const list = await api('GET', '/api/regions', admin);
    const child = list.body.regions.find(region => region.name === '冷水滩');
    const { body: { region: parent } } = await api('POST', '/api/regions', {
        ...admin, body: { name: '测试市', level: 1 }
    });
    const update = (id, parent_id) => api('PUT', `/api/regions/${id}`, { ...admin, body: { parent_id } });
    deps.points.items.push({ region: child.name });

    const moved = await update(child.id, parent.id);
    assert.equal(moved.status, 200);
    assert.equal(moved.body.region.id, child.id);
    assert.equal(moved.body.region.name, child.name);
    assert.equal(moved.body.region.parent_id, parent.id);
    assert.equal(deps.points.items[0].region, child.name);
    assert.equal(regionAccess.canUserAccessPointRegion({ regions: [parent.name] }, child.name), true);
    assert.equal((await update(child.id, 'region-祁阳')).status, 400);
    assert.equal((await update(parent.id, list.body.root.id)).status, 400);
    assert.equal((await api('DELETE', `/api/regions/${parent.id}`, admin)).status, 409);
    assert.equal((await update(child.id, list.body.root.id)).status, 200);
    assert.equal(regionAccess.canUserAccessPointRegion({ regions: [parent.name] }, child.name), false);
});

test('only administrators can create regions and input is validated', async t => {
    const { api } = await setup(t);

    const forbidden = await api('POST', '/api/regions', {
        role: 'normal',
        body: { name: '测试区', lng: 111.5, lat: 25.5 }
    });
    assert.equal(forbidden.status, 403);

    const created = await api('POST', '/api/regions', {
        role: 'admin',
        body: { name: '测试区', lng: 111.5, lat: 25.5 }
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.success, true);
    assert.equal(created.body.region.name, '测试区');
    assert.deepEqual(created.body.region.center, { lng: 111.5, lat: 25.5 });
    assert.ok(created.body.region.id);

    const duplicate = await api('POST', '/api/regions', {
        role: 'admin',
        body: { name: '测试区', lng: 111, lat: 25 }
    });
    assert.equal(duplicate.status, 409);
    assert.match(duplicate.body.error, /已存在/);

    const rootDuplicate = await api('POST', '/api/regions', {
        role: 'admin',
        body: { name: '永州市', lng: 111, lat: 25 }
    });
    assert.equal(rootDuplicate.status, 409);

    const emptyName = await api('POST', '/api/regions', {
        role: 'admin',
        body: { name: '  ', lng: 111, lat: 25 }
    });
    assert.equal(emptyName.status, 400);

    const badLng = await api('POST', '/api/regions', {
        role: 'admin',
        body: { name: '越界', lng: 181, lat: 25 }
    });
    assert.equal(badLng.status, 400);

    const badLat = await api('POST', '/api/regions', {
        role: 'admin',
        body: { name: '越界2', lng: 111, lat: 'abc' }
    });
    assert.equal(badLat.status, 400);

    const inherited = await api('POST', '/api/regions', {
        role: 'admin',
        body: { name: '继承中心' }
    });
    assert.equal(inherited.status, 201);
    // 未提供坐标时继承父区域（根节点）中心点，根节点种子坐标为默认地图中心。
    assert.deepEqual(inherited.body.region.center, { lng: 111.9409, lat: 25.5859 });
});

test('administrators can update regions, but the root is immutable', async t => {
    const { api } = await setup(t);

    const created = await api('POST', '/api/regions', {
        role: 'admin',
        body: { name: '待改区', lng: 111.1, lat: 25.1 }
    });
    const id = created.body.region.id;

    const updated = await api('PUT', `/api/regions/${id}`, {
        role: 'admin',
        body: { name: '已改区', lng: 112.2, lat: 26.2 }
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.success, true);
    assert.equal(updated.body.region.name, '已改区');
    assert.deepEqual(updated.body.region.center, { lng: 112.2, lat: 26.2 });

    const rootUpdate = await api('PUT', `/api/regions/${regionAccess.ROOT_REGION_ID}`, {
        role: 'admin',
        body: { name: '新根' }
    });
    assert.equal(rootUpdate.status, 400);
    assert.match(rootUpdate.body.error, /根区域不可修改/);

    const missing = await api('PUT', '/api/regions/not-exist', {
        role: 'admin',
        body: { name: '任意' }
    });
    assert.equal(missing.status, 404);

    const noChanges = await api('PUT', `/api/regions/${id}`, { role: 'admin', body: {} });
    assert.equal(noChanges.status, 400);

    // :id 也接受区域名称（URL 编码）
    const byName = await api('PUT', `/api/regions/${encodeURIComponent('已改区')}`, {
        role: 'admin',
        body: { lng: 112.5, lat: 26.5 }
    });
    assert.equal(byName.status, 200);
    assert.deepEqual(byName.body.region.center, { lng: 112.5, lat: 26.5 });

    const normalUser = await api('PUT', `/api/regions/${id}`, {
        role: 'normal',
        body: { name: '无权改' }
    });
    assert.equal(normalUser.status, 403);
});

test('deletion rejects root, children and any user/point/recycle-bin references', async t => {
    const { api, deps } = await setup(t);

    const rootDelete = await api('DELETE', `/api/regions/${regionAccess.ROOT_REGION_ID}`, { role: 'admin' });
    assert.equal(rootDelete.status, 400);

    const rootDeleteByName = await api('DELETE', `/api/regions/${encodeURIComponent('永州市')}`, { role: 'admin' });
    assert.equal(rootDeleteByName.status, 400);

    const parent = await api('POST', '/api/regions', {
        role: 'admin',
        body: { name: '父区', level: 1, lng: 111, lat: 25 }
    });
    const child = await api('POST', '/api/regions', {
        role: 'admin',
        body: { name: '子区', parent_id: parent.body.region.id }
    });

    const withChild = await api('DELETE', `/api/regions/${parent.body.region.id}`, { role: 'admin' });
    assert.equal(withChild.status, 409);
    assert.equal(withChild.body.references.children, 1);

    const childDelete = await api('DELETE', `/api/regions/${child.body.region.id}`, { role: 'admin' });
    assert.equal(childDelete.status, 200);
    assert.equal(childDelete.body.deleted.name, '子区');

    const target = await api('POST', '/api/regions', {
        role: 'admin',
        body: { name: '引用区', lng: 111.2, lat: 25.2 }
    });
    const targetId = target.body.region.id;

    deps.users.items.push({ username: 'u2', regions: ['引用区'] });
    const usedByUser = await api('DELETE', `/api/regions/${targetId}`, { role: 'admin' });
    assert.equal(usedByUser.status, 409);
    assert.equal(usedByUser.body.references.users, 1);

    const renameInUse = await api('PUT', `/api/regions/${targetId}`, {
        role: 'admin',
        body: { name: '引用区改' }
    });
    assert.equal(renameInUse.status, 409);
    assert.equal(renameInUse.body.references.users, 1);

    // 被引用时仅调整坐标仍允许
    const moveInUse = await api('PUT', `/api/regions/${targetId}`, {
        role: 'admin',
        body: { lng: 111.3, lat: 25.3 }
    });
    assert.equal(moveInUse.status, 200);
    assert.deepEqual(moveInUse.body.region.center, { lng: 111.3, lat: 25.3 });

    deps.users.items.length = 0;
    deps.users.items.push({ username: 'u3', regions: [], default_region: '引用区' });
    const usedByDefaultRegion = await api('DELETE', `/api/regions/${targetId}`, { role: 'admin' });
    assert.equal(usedByDefaultRegion.status, 409);
    assert.equal(usedByDefaultRegion.body.references.users, 1);

    deps.users.items.length = 0;
    deps.points.items.push({ name: 'p1', region: '引用区' });
    const usedByPoint = await api('DELETE', `/api/regions/${targetId}`, { role: 'admin' });
    assert.equal(usedByPoint.status, 409);
    assert.equal(usedByPoint.body.references.points, 1);

    deps.points.items.length = 0;
    deps.recycleBin.items.push({ item_type: 'point', point: { region: '引用区' } });
    const usedByRecycle = await api('DELETE', `/api/regions/${targetId}`, { role: 'admin' });
    assert.equal(usedByRecycle.status, 409);
    assert.equal(usedByRecycle.body.references.recycle_bin, 1);

    deps.recycleBin.items.length = 0;
    const deleted = await api('DELETE', `/api/regions/${targetId}`, { role: 'admin' });
    assert.equal(deleted.status, 200);
    assert.equal(deleted.body.success, true);

    const list = await api('GET', '/api/regions', { role: 'normal' });
    assert.equal(list.body.regions.some(region => region.name === '引用区'), false);

    const missing = await api('DELETE', '/api/regions/not-exist', { role: 'admin' });
    assert.equal(missing.status, 404);
});

test('region changes are persisted and visible on subsequent GET requests', async t => {
    const { api } = await setup(t);

    const created = await api('POST', '/api/regions', {
        role: 'admin',
        body: { name: '持久区', lng: 113.3, lat: 27.3 }
    });
    assert.equal(created.status, 201);

    const first = await api('GET', '/api/regions', { role: 'advanced' });
    const found = first.body.regions.find(region => region.name === '持久区');
    assert.ok(found);
    assert.deepEqual(found.center, { lng: 113.3, lat: 27.3 });

    await api('DELETE', `/api/regions/${found.id}`, { role: 'admin' });
    const second = await api('GET', '/api/regions', { role: 'advanced' });
    assert.equal(second.body.regions.some(region => region.name === '持久区'), false);
    assert.equal(second.body.regions.length, 11);
});
