const test = require('node:test');
const assert = require('node:assert/strict');

const {
    REGION_OPTIONS,
    DEFAULT_REGION,
    normalizeRegion,
    normalizeUserRegions,
    normalizeDefaultRegion,
    getDefaultUserRegionConfig,
    normalizeUserRegionConfig,
    normalizePointRegion,
    canUserAccessPointRegion,
    getPointRegionQueryForUser
} = require('../lib/region-access');

test('defines the fixed region options and fallback', () => {
    assert.deepEqual(REGION_OPTIONS, ['冷水滩', '祁阳', '零陵', '东安', '双牌', '道县', '宁远', '新田', '蓝山', '江永', '江华']);
    assert.equal(DEFAULT_REGION, '宁远');
    assert.equal(normalizeRegion('冷水滩'), '冷水滩');
    assert.equal(normalizeRegion('unknown'), '宁远');
    assert.equal(normalizeRegion(''), '宁远');
});

test('normalizes user regions and default region', () => {
    assert.deepEqual(normalizeUserRegions(['宁远', '冷水滩', '宁远', 'bad']), ['宁远', '冷水滩']);
    assert.deepEqual(normalizeUserRegions([]), ['宁远']);
    assert.equal(normalizeDefaultRegion('冷水滩', ['宁远', '冷水滩']), '冷水滩');
    assert.equal(normalizeDefaultRegion('蓝山', ['宁远', '冷水滩']), '宁远');
});

test('assigns existing user defaults by username', () => {
    assert.deepEqual(getDefaultUserRegionConfig({ username: 'admin' }), {
        regions: REGION_OPTIONS,
        default_region: '宁远'
    });
    assert.deepEqual(getDefaultUserRegionConfig({ username: 'lwg' }), {
        regions: ['冷水滩'],
        default_region: '冷水滩'
    });
    assert.deepEqual(getDefaultUserRegionConfig({ username: 'jeff' }), {
        regions: ['宁远'],
        default_region: '宁远'
    });
});

test('normalizes point region and checks access by user region membership', () => {
    assert.equal(normalizePointRegion(''), '宁远');
    assert.equal(normalizePointRegion('双牌'), '双牌');
    assert.equal(canUserAccessPointRegion({ regions: ['冷水滩'] }, '冷水滩'), true);
    assert.equal(canUserAccessPointRegion({ regions: ['冷水滩'] }, '宁远'), false);
    assert.equal(canUserAccessPointRegion({ regions: REGION_OPTIONS }, '江华'), true);
});

test('supports multi-region users and region query construction', () => {
    const user = {
        username: 'multi',
        regions: ['冷水滩', '宁远'],
        default_region: '宁远'
    };

    assert.deepEqual(normalizeUserRegionConfig(user), {
        regions: ['冷水滩', '宁远'],
        default_region: '宁远'
    });
    assert.equal(canUserAccessPointRegion(user, '冷水滩'), true);
    assert.equal(canUserAccessPointRegion(user, '宁远'), true);
    assert.equal(canUserAccessPointRegion(user, '江华'), false);
    assert.deepEqual(getPointRegionQueryForUser(user), {
        region: { $in: ['冷水滩', '宁远'] }
    });
});

test('anonymous users cannot access region-scoped points and do not throw', () => {
    assert.equal(canUserAccessPointRegion(null, '宁远'), false);
    assert.equal(canUserAccessPointRegion(undefined, '冷水滩'), false);
    assert.deepEqual(getPointRegionQueryForUser(null), {
        region: { $in: [] }
    });
});
