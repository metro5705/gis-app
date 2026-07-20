const test = require('node:test');
const assert = require('node:assert/strict');

const {
    ACCEPTANCE_WORKLOAD_FIELDS,
    normalizeAcceptanceWorkload,
    buildAcceptanceWorkloadExportColumns
} = require('../lib/acceptance-workload');

test('defines the exact ordered acceptance workload field metadata', () => {
    assert.deepEqual(ACCEPTANCE_WORKLOAD_FIELDS, [
        { key: 'new_overhead_km', label: '新建架空（公里）' },
        { key: 'new_strand_without_pole_km', label: '新架钢绞线不立杆（公里）' },
        { key: 'no_strand_without_pole_km', label: '不架钢绞线不立杆（公里）' },
        { key: 'pole_replacement_8m_or_less_count', label: '电杆更换（根）8米及以下' },
        { key: 'pole_replacement_9m_or_more_count', label: '电杆更换（根）9米及以上' },
        { key: 'pole_raise_count', label: '电杆升高（处）' },
        { key: 'replace_suspension_wire_km', label: '更换吊线（公里）' },
        { key: 'overhead_cable_removal_1_2_roots_km', label: '架空光缆拆除（公里）1-2根' },
        { key: 'overhead_cable_removal_3plus_roots_km', label: '架空光缆拆除（公里）3根及以上' },
        { key: 'pole_route_removal_km', label: '杆路拆除（公里）' },
        { key: 'pole_numbering_count', label: '电杆编号（根）' },
        { key: 'guy_wire_installation_count', label: '更换安装拉线（根）' },
        { key: 'protective_dam_reinforcement_count', label: '护墩加固（处）' },
        { key: 'pole_straightening_count', label: '电杆扶正（根）' },
        { key: 'ductway_reorganization_km_hole', label: '管道整治（公里.孔）' },
        { key: 'new_or_rebuilt_handhole_count', label: '新增改造人手井（个）' },
        { key: 'handhole_repair_count', label: '修复手井（个）' },
        { key: 'pipe_jacking_3_conduit_m', label: '顶管（米）3硅管' },
        { key: 'pipe_jacking_4_conduit_m', label: '顶管（米）4硅管' },
        { key: 'pipe_jacking_5_conduit_m', label: '顶管（米）5硅管' },
        { key: 'pipe_jacking_8_conduit_m', label: '顶管（米）8硅管' },
        { key: 'cross_road_buried_steel_or_pe_pipe_m', label: '跨路埋设钢管或PE加强管（米）' },
        { key: 'duct_cable_removal_recovery_km_rope', label: '管道光缆拆除回收（公里.条）' },
        { key: 'urban_duct_route_warning_sign_count', label: '城区管道路由警示牌（处）' },
        { key: 'handhole_numbering_stainless_count', label: '人手井编号（个）不锈钢' },
        { key: 'handhole_numbering_cement_count', label: '人手井编号（个）水泥模块' },
        { key: 'reinforced_concrete_encasement_m3', label: '钢筋混凝土包封（立方米）' },
        { key: 'concrete_road_break_restore_m2', label: '破复混凝土路面（平方米）' },
        { key: 'asphalt_road_break_restore_m2', label: '破复沥青路面（平方米）' },
        { key: 'duct_cable_laying_below_96core_km', label: '管道放缆（公里）96芯以下' },
        { key: 'duct_cable_laying_96core_or_more_km', label: '管道放缆（公里）96芯及以上' },
        { key: 'direct_buried_reorganization_km', label: '直埋整治（公里）' },
        { key: 'add_marker_stone_count', label: '增加标石（个）' },
        { key: 'fiber_splicing_core_count', label: '光缆熔纤（芯）' },
        { key: 'cement_encasement_m3', label: '水泥包封（立方米）' },
        { key: 'steel_pipe_protection_m', label: '钢管保护（米）' },
        { key: 'slope_repair_m3', label: '护坡修整（立方米）' },
        { key: 'relocate_cross_connect_box_count', label: '搬迁光交箱（座）' }
    ]);
});

test('keeps acceptance workload metadata immutable', () => {
    assert.equal(Object.isFrozen(ACCEPTANCE_WORKLOAD_FIELDS), true);
    assert.equal(Object.isFrozen(ACCEPTANCE_WORKLOAD_FIELDS[0]), true);

    const originalLabel = ACCEPTANCE_WORKLOAD_FIELDS[0].label;
    ACCEPTANCE_WORKLOAD_FIELDS[0].label = 'mutated';
    assert.throws(() => {
        ACCEPTANCE_WORKLOAD_FIELDS.push({ key: 'unexpected', label: 'unexpected' });
    });

    assert.equal(ACCEPTANCE_WORKLOAD_FIELDS[0].label, originalLabel);
    assert.equal(ACCEPTANCE_WORKLOAD_FIELDS.length, 38);
});

test('normalizes empty acceptance workload input to an empty object', () => {
    assert.deepEqual(normalizeAcceptanceWorkload(), {});
    assert.deepEqual(normalizeAcceptanceWorkload(null), {});
    assert.deepEqual(normalizeAcceptanceWorkload({}), {});
});

test('rejects non-plain workload containers', () => {
    assert.throws(() => normalizeAcceptanceWorkload([]));
    assert.throws(() => normalizeAcceptanceWorkload(new Date()));
    assert.throws(() => normalizeAcceptanceWorkload(new Map()));
});

test('omits empty per-field values from a populated acceptance workload', () => {
    const result = normalizeAcceptanceWorkload({
        new_overhead_km: '1',
        new_strand_without_pole_km: '',
        no_strand_without_pole_km: null,
        pole_replacement_8m_or_less_count: undefined,
        relocate_cross_connect_box_count: '0001.25'
    });

    assert.deepEqual(result, {
        new_overhead_km: 1,
        relocate_cross_connect_box_count: 1.25
    });
});

test('normalizes machine-keyed workload input and preserves export label order', () => {
    const result = buildAcceptanceWorkloadExportColumns({
        new_overhead_km: '1.5',
        relocate_cross_connect_box_count: 2
    });

    assert.deepEqual(Object.keys(result), [
        '新建架空（公里）',
        '新架钢绞线不立杆（公里）',
        '不架钢绞线不立杆（公里）',
        '电杆更换（根）8米及以下',
        '电杆更换（根）9米及以上',
        '电杆升高（处）',
        '更换吊线（公里）',
        '架空光缆拆除（公里）1-2根',
        '架空光缆拆除（公里）3根及以上',
        '杆路拆除（公里）',
        '电杆编号（根）',
        '更换安装拉线（根）',
        '护墩加固（处）',
        '电杆扶正（根）',
        '管道整治（公里.孔）',
        '新增改造人手井（个）',
        '修复手井（个）',
        '顶管（米）3硅管',
        '顶管（米）4硅管',
        '顶管（米）5硅管',
        '顶管（米）8硅管',
        '跨路埋设钢管或PE加强管（米）',
        '管道光缆拆除回收（公里.条）',
        '城区管道路由警示牌（处）',
        '人手井编号（个）不锈钢',
        '人手井编号（个）水泥模块',
        '钢筋混凝土包封（立方米）',
        '破复混凝土路面（平方米）',
        '破复沥青路面（平方米）',
        '管道放缆（公里）96芯以下',
        '管道放缆（公里）96芯及以上',
        '直埋整治（公里）',
        '增加标石（个）',
        '光缆熔纤（芯）',
        '水泥包封（立方米）',
        '钢管保护（米）',
        '护坡修整（立方米）',
        '搬迁光交箱（座）'
    ]);

    assert.deepEqual(result, {
        '新建架空（公里）': 1.5,
        '新架钢绞线不立杆（公里）': 0,
        '不架钢绞线不立杆（公里）': 0,
        '电杆更换（根）8米及以下': 0,
        '电杆更换（根）9米及以上': 0,
        '电杆升高（处）': 0,
        '更换吊线（公里）': 0,
        '架空光缆拆除（公里）1-2根': 0,
        '架空光缆拆除（公里）3根及以上': 0,
        '杆路拆除（公里）': 0,
        '电杆编号（根）': 0,
        '更换安装拉线（根）': 0,
        '护墩加固（处）': 0,
        '电杆扶正（根）': 0,
        '管道整治（公里.孔）': 0,
        '新增改造人手井（个）': 0,
        '修复手井（个）': 0,
        '顶管（米）3硅管': 0,
        '顶管（米）4硅管': 0,
        '顶管（米）5硅管': 0,
        '顶管（米）8硅管': 0,
        '跨路埋设钢管或PE加强管（米）': 0,
        '管道光缆拆除回收（公里.条）': 0,
        '城区管道路由警示牌（处）': 0,
        '人手井编号（个）不锈钢': 0,
        '人手井编号（个）水泥模块': 0,
        '钢筋混凝土包封（立方米）': 0,
        '破复混凝土路面（平方米）': 0,
        '破复沥青路面（平方米）': 0,
        '管道放缆（公里）96芯以下': 0,
        '管道放缆（公里）96芯及以上': 0,
        '直埋整治（公里）': 0,
        '增加标石（个）': 0,
        '光缆熔纤（芯）': 0,
        '水泥包封（立方米）': 0,
        '钢管保护（米）': 0,
        '护坡修整（立方米）': 0,
        '搬迁光交箱（座）': 2
    });
});

test('accepts numeric workload values with up to three decimals and max 9999.999', () => {
    const result = normalizeAcceptanceWorkload({
        new_overhead_km: '0',
        new_strand_without_pole_km: 9999.999,
        no_strand_without_pole_km: '12.345'
    });

    assert.deepEqual(result, {
        new_overhead_km: 0,
        new_strand_without_pole_km: 9999.999,
        no_strand_without_pole_km: 12.345
    });
});

test('accepts in-range numeric strings with leading zeros', () => {
    const result = normalizeAcceptanceWorkload({
        new_overhead_km: '01',
        new_strand_without_pole_km: '0001.25'
    });

    assert.deepEqual(result, {
        new_overhead_km: 1,
        new_strand_without_pole_km: 1.25
    });
});

test('throws for malformed workload containers', () => {
    assert.throws(() => normalizeAcceptanceWorkload(['not', 'an', 'object']));
    assert.throws(() => normalizeAcceptanceWorkload('bad shape'));
    assert.throws(() => normalizeAcceptanceWorkload(123));
});

test('rejects invalid acceptance workload values', () => {
    assert.throws(() => normalizeAcceptanceWorkload({
        new_overhead_km: -1
    }));

    assert.throws(() => normalizeAcceptanceWorkload({
        new_overhead_km: 10000
    }));

    assert.throws(() => normalizeAcceptanceWorkload({
        new_overhead_km: '1.2345'
    }));

    assert.throws(() => normalizeAcceptanceWorkload({
        new_overhead_km: 'abc'
    }));
});

test('rejects unknown acceptance workload keys', () => {
    assert.throws(() => normalizeAcceptanceWorkload({
        new_overhead_km: 1,
        unexpected_key: 2
    }));
});
