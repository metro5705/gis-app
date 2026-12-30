const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Datastore = require('nedb-promises');

const regionAccess = require('../lib/region-access');

const LEGACY = ['冷水滩', '祁阳', '零陵', '东安', '双牌', '道县', '宁远', '新田', '蓝山', '江永', '江华'];

function useFreshStore(t, seedDocs = null) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gis-region-tree-'));
    const dbPath = path.join(dir, 'regions.db');
    regionAccess.configureRegionStore({ dbPath, resetCache: true });
    t.after(() => {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (err) { /* ignore */ }
    });
    return { dir, dbPath, seedDocs };
}

test('seeds root 永州市 and the existing 11 regions with web map centers', async t => {
    useFreshStore(t);
    await regionAccess.initializeRegions();

    const config = regionAccess.getRegionConfig();
    assert.equal(config.root.name, '永州市');
    assert.equal(typeof config.root.center.lng, 'number');
    assert.equal(typeof config.root.center.lat, 'number');
    assert.ok(config.root.center.lng >= -180 && config.root.center.lng <= 180);
    assert.ok(config.root.center.lat >= -90 && config.root.center.lat <= 90);

    assert.deepEqual(config.regions.map(region => region.name), LEGACY);
    config.regions.forEach(region => {
        assert.equal(region.parent_id, regionAccess.ROOT_REGION_ID);
        assert.ok(region.id);
        assert.ok(Number.isFinite(region.center.lng));
        assert.ok(Number.isFinite(region.center.lat));
    });

    const ningyuan = config.regions.find(region => region.name === '宁远');
    assert.deepEqual(ningyuan.center, { lng: 111.9409, lat: 25.5859 });
    const lengshuitan = config.regions.find(region => region.name === '冷水滩');
    assert.deepEqual(lengshuitan.center, { lng: 111.592270, lat: 26.461295 });

    // 兼容数组仍是 11 个历史标签，默认区域不变
    assert.deepEqual(regionAccess.REGION_OPTIONS, LEGACY);
    assert.equal(regionAccess.DEFAULT_REGION, '宁远');

    // 嵌套树也包含同样的层级
    const tree = regionAccess.getRegionTree();
    assert.equal(tree.root.name, '永州市');
    assert.equal(tree.root.children.length, 11);
    assert.deepEqual(tree.options, LEGACY);
});

test('legacy synchronous helpers follow the dynamic region cache and hierarchy', async t => {
    useFreshStore(t);
    await regionAccess.initializeRegions();

    const created = await regionAccess.createRegion({ name: '测试区', level: 1, lng: 111.5, lat: 25.5 });
    assert.equal(regionAccess.normalizeRegion('测试区'), '测试区');
    assert.equal(regionAccess.normalizePointRegion('测试区'), '测试区');
    assert.equal(regionAccess.normalizeRegion('不存在'), '宁远');
    // 启动阶段自定义区域尚未加载时，非空未知名称不能被改写成默认区域（保护存量点位）。
    assert.equal(regionAccess.normalizePointRegion('尚未加载的自定义区'), '尚未加载的自定义区');
    assert.equal(regionAccess.canUserAccessPointRegion({ regions: ['测试区'] }, '测试区'), true);
    assert.equal(regionAccess.canUserAccessPointRegion({ regions: ['宁远'] }, '测试区'), false);
    assert.deepEqual(regionAccess.getPointRegionQueryForUser({ regions: ['测试区'] }), {
        region: { $in: ['测试区'] }
    });

    // 授权根区域 = 全部区域
    assert.equal(regionAccess.canUserAccessPointRegion({ regions: ['永州市'] }, '江华'), true);
    assert.deepEqual(
        regionAccess.getPointRegionQueryForUser({ regions: ['永州市'] }).region.$in.sort(),
        [...LEGACY, '测试区'].sort()
    );

    // 层级授权：父区域自动覆盖子区域
    const child = await regionAccess.createRegion({ name: '测试子区', parent_id: created.id });
    assert.equal(regionAccess.canUserAccessPointRegion({ regions: ['测试区'] }, '测试子区'), true);
    assert.deepEqual(
        regionAccess.getPointRegionQueryForUser({ regions: ['测试区'] }).region.$in,
        ['测试区', '测试子区']
    );
    assert.equal(regionAccess.canUserAccessPointRegion({ regions: ['测试子区'] }, '测试区'), false);
});

test('creates, updates and deletes regions with validation and persistence', async t => {
    const { dbPath } = useFreshStore(t);
    await regionAccess.initializeRegions();

    const created = await regionAccess.createRegion({ name: '新区域', lng: 110.1, lat: 24.2 });
    assert.equal(created.name, '新区域');
    assert.deepEqual(created.center, { lng: 110.1, lat: 24.2 });

    await assert.rejects(
        regionAccess.createRegion({ name: '新区域', lng: 111, lat: 25 }),
        err => err.code === 'DUPLICATE_REGION_NAME' && err.status === 409
    );
    await assert.rejects(
        regionAccess.createRegion({ name: '   ', lng: 111, lat: 25 }),
        err => err.code === 'INVALID_REGION_NAME' && err.status === 400
    );
    await assert.rejects(
        regionAccess.createRegion({ name: '越界', lng: 200, lat: 25 }),
        err => err.code === 'INVALID_REGION_COORDINATE' && err.status === 400
    );
    await assert.rejects(
        regionAccess.createRegion({ name: '越界纬', lng: 111, lat: -91 }),
        err => err.code === 'INVALID_REGION_COORDINATE' && err.status === 400
    );
    await assert.rejects(
        regionAccess.createRegion({ name: '半个坐标', lng: 111 }),
        err => err.code === 'INVALID_REGION_COORDINATE' && err.status === 400
    );

    const updated = await regionAccess.updateRegion(created.id, {
        name: '新区域二',
        lng: 110.2,
        lat: 24.3
    });
    assert.equal(updated.name, '新区域二');
    assert.deepEqual(updated.center, { lng: 110.2, lat: 24.3 });

    // 模拟重启：同一文件重新初始化后自定义区域仍在
    regionAccess.configureRegionStore({ dbPath });
    await regionAccess.initializeRegions();
    const reloaded = regionAccess.getRegionByName('新区域二');
    assert.ok(reloaded);
    assert.deepEqual(reloaded.center, { lng: 110.2, lat: 24.3 });

    await regionAccess.deleteRegion(reloaded.id);
    assert.equal(regionAccess.getRegionByName('新区域二'), null);
    regionAccess.configureRegionStore({ dbPath });
    await regionAccess.initializeRegions();
    assert.equal(regionAccess.getRegionByName('新区域二'), null);
});

test('protects the immutable root and validates parent hierarchy / cycles', async t => {
    useFreshStore(t);
    await regionAccess.initializeRegions();

    await assert.rejects(
        regionAccess.updateRegion(regionAccess.ROOT_REGION_ID, { name: '新根' }),
        err => err.code === 'ROOT_REGION_IMMUTABLE' && err.status === 400
    );
    const root = await regionAccess.updateRegion(regionAccess.ROOT_REGION_ID, { lng: 111.6, lat: 26.2 });
    assert.deepEqual(root.center, { lng: 111.6, lat: 26.2 });
    assert.deepEqual(regionAccess.getRegionConfig().root.center, root.center);
    await assert.rejects(
        regionAccess.deleteRegion(regionAccess.ROOT_REGION_ID),
        err => err.code === 'ROOT_REGION_IMMUTABLE' && err.status === 400
    );

    const parent = await regionAccess.createRegion({ name: '父区', level: 1, lng: 111.1, lat: 25.1 });
    const child = await regionAccess.createRegion({ name: '子区', parent_id: parent.id });
    assert.deepEqual(child.center, parent.center, '未提供坐标时继承父区域中心点');

    await assert.rejects(
        regionAccess.deleteRegion(parent.id),
        err => err.code === 'REGION_HAS_CHILDREN' && err.status === 409
    );
    await assert.rejects(
        regionAccess.updateRegion(parent.id, { parent_id: child.id }),
        err => err.code === 'INVALID_REGION_PARENT' && err.status === 400
    );
    await assert.rejects(
        regionAccess.updateRegion(parent.id, { parent_id: parent.id }),
        err => err.code === 'INVALID_REGION_PARENT' && err.status === 400
    );
    await assert.rejects(
        regionAccess.createRegion({ name: '孤儿', parent_id: 'not-exist' }),
        err => err.code === 'INVALID_REGION_PARENT' && err.status === 400
    );

    const moved = await regionAccess.updateRegion(child.id, { parent_id: regionAccess.ROOT_REGION_ID });
    assert.equal(moved.parent_id, regionAccess.ROOT_REGION_ID);
    await regionAccess.deleteRegion(child.id);
    await regionAccess.deleteRegion(parent.id);
});

test('does not attach a new child to a first-level tag being deleted', async t => {
    useFreshStore(t);
    const parent = await regionAccess.createRegion({ name: '待删除一级', level: 1 });
    const checked = Promise.withResolvers();
    const release = Promise.withResolvers();
    const deleting = regionAccess.deleteRegion(parent.id, {
        async checkReferences() {
            checked.resolve();
            await release.promise;
            return {};
        }
    });
    await checked.promise;
    const creating = assert.rejects(
        regionAccess.createRegion({ name: '并发新增二级', level: 2, parent_id: parent.id }),
        err => err.code === 'INVALID_REGION_PARENT'
    );
    await new Promise(resolve => setImmediate(resolve));
    release.resolve();
    await Promise.all([deleting, creating]);
    assert.equal(regionAccess.getRegionByName('并发新增二级'), null);
});

test('rejects rename/delete when users, points or recycle bin still reference the region', async t => {
    useFreshStore(t);
    await regionAccess.initializeRegions();

    const region = await regionAccess.createRegion({ name: '引用区', lng: 111.3, lat: 25.3 });

    await assert.rejects(
        regionAccess.updateRegion(region.id, { name: '引用区改' }, {
            checkReferences: async () => ({ users: 1, points: 0, recycle_bin: 0 })
        }),
        err => err.code === 'REGION_IN_USE' && err.status === 409 && err.details.users === 1
    );
    assert.equal(regionAccess.getRegionByName('引用区').name, '引用区');

    // 仅改坐标不受引用影响
    const moved = await regionAccess.updateRegion(region.id, { lng: 111.4, lat: 25.4 }, {
        checkReferences: async () => ({ users: 1, points: 0, recycle_bin: 0 })
    });
    assert.deepEqual(moved.center, { lng: 111.4, lat: 25.4 });

    await assert.rejects(
        regionAccess.deleteRegion(region.id, {
            checkReferences: async () => ({ users: 0, points: 2, recycle_bin: 1 })
        }),
        err => err.code === 'REGION_IN_USE' && err.status === 409
            && err.details.points === 2 && err.details.recycle_bin === 1
    );
    assert.ok(regionAccess.getRegionByName('引用区'));

    const renamed = await regionAccess.updateRegion(region.id, { name: '引用区改' }, {
        checkReferences: async () => ({ users: 0, points: 0, recycle_bin: 0 })
    });
    assert.equal(renamed.name, '引用区改');

    await regionAccess.deleteRegion(region.id, {
        checkReferences: async () => ({ users: 0, points: 0, recycle_bin: 0 })
    });
    assert.equal(regionAccess.getRegionByName('引用区改'), null);
});

test('migrates pre-existing labels once without overwriting or resurrecting deleted regions', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gis-region-migrate-'));
    const dbPath = path.join(dir, 'regions.db');
    t.after(() => {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (err) { /* ignore */ }
    });

    // 模拟已存在部分区域数据（无 meta 标记）
    const seedStore = Datastore.create({ filename: dbPath, autoload: true });
    await seedStore.insert([
        { _id: 'legacy-lst', name: '冷水滩', parent_id: null, center_lng: 100, center_lat: 20, sort_order: 1 },
        { _id: 'legacy-custom', name: '历史自定义区', parent_id: 'legacy-lst', center_lng: 101, center_lat: 21, sort_order: 2 }
    ]);

    regionAccess.configureRegionStore({ dbPath, resetCache: true });
    await regionAccess.initializeRegions();

    const names = regionAccess.getRegionConfig().regions.map(region => region.name);
    LEGACY.forEach(name => assert.ok(names.includes(name), `迁移后应包含 ${name}`));
    assert.ok(names.includes('历史自定义区'));
    assert.equal(regionAccess.getRegionCenter('冷水滩').lng, 100, '已有区域坐标不能被覆盖');
    assert.equal(regionAccess.getRegionByName('历史自定义区').parent_id, 'legacy-lst');

    // 迁移后删除未被引用的历史标签，重启不应被重新补回
    const qiyang = regionAccess.getRegionByName('祁阳');
    await regionAccess.deleteRegion(qiyang.id);
    regionAccess.configureRegionStore({ dbPath });
    await regionAccess.initializeRegions();
    assert.equal(regionAccess.getRegionByName('祁阳'), null);
});
