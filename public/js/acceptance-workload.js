(function () {
    const fields = [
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
        { key: 'ductway_reorganization_km_hole', label: '管道整治（公里·孔）' },
        { key: 'new_or_rebuilt_handhole_count', label: '新增改造人手井（个）' },
        { key: 'handhole_repair_count', label: '修复手井（个）' },
        { key: 'pipe_jacking_3_conduit_m', label: '顶管（米）3硅管' },
        { key: 'pipe_jacking_4_conduit_m', label: '顶管（米）4硅管' },
        { key: 'pipe_jacking_5_conduit_m', label: '顶管（米）5硅管' },
        { key: 'pipe_jacking_8_conduit_m', label: '顶管（米）8硅管' },
        { key: 'cross_road_buried_steel_or_pe_pipe_m', label: '跨路埋设钢管或PE加强管（米）' },
        { key: 'duct_cable_removal_recovery_km_rope', label: '管道光缆拆除回收（公里·条）' },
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
        { key: 'relocate_cross_connect_box_count', label: '搬迁光交箱（座）' },
        { key: 'highway_cable_laying_km', label: '高速敷设光缆光缆(公里)' },
        { key: 'highway_duct_cable_removal_recovery_km', label: '高速管道光缆拆除回收(公里)' }
    ];
    const byKey = new Map(fields.map(field => [field.key, field]));

    function isIntegerUnit(field) {
        return field && (field.decimal === false || /[（(][根个处芯座][）)]/.test(field.label));
    }

    function isValidAcceptanceWorkloadValue(value, key) {
        if (value === '' || value === null || value === undefined) {
            return true;
        }

        const text = String(value).trim();
        if (isIntegerUnit(byKey.get(key))) {
            return /^\d+$/.test(text) && Number(text) > 0 && Number(text) <= 9999;
        }
        return /^\d+(\.\d{1,3})?$/.test(text) && Number(text) <= 9999.999;
    }

    // 地图填写、点位编辑和看板复核使用相同的输入提示和校验。
    function attributes(field, initial) {
        if (!isIntegerUnit(field)) {
            return 'type="number" inputmode="decimal" min="0" max="9999.999" step="0.001"';
        }
        // 旧数据可能有 0 或小数，不能让浏览器拦截未修改的原值。
        const legacy = initial != null && initial !== '' && !(Number.isInteger(Number(initial)) && Number(initial) > 0);
        const bounds = legacy ? 'min="0" step="any"' : 'min="1" step="1"';
        return `type="number" inputmode="numeric" ${bounds} max="9999" placeholder="正整数"`;
    }

    function check(input) {
        const key = input.dataset.key || input.name;
        const field = byKey.get(key);
        const validate = field ? isValidAcceptanceWorkloadValue : window.ConstructionMaterialConfig.isValidQuantity;
        const valid = !input.validity.badInput && (input.value === input.defaultValue || validate(input.value.trim(), key));
        const message = input.inputMode === 'decimal'
            ? '请输入 0 到 9999.999 之间的数，最多三位小数'
            : '请输入 1 到 9999 之间的正整数';
        input.setCustomValidity(valid ? '' : message);
        return valid;
    }

    window.QuantityInput = { attributes, check };
    window.AcceptanceWorkloadConfig = {
        fields,
        isValidAcceptanceWorkloadValue
    };
})();
