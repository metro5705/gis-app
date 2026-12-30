(() => {
    const fields = Object.freeze([
        ['pole_7m', '7米电杆(根)'],
        ['pole_8m', '8米电杆(根)'],
        ['pole_9m', '9米电杆(根)'],
        ['pole_10m', '10米电杆(根)'],
        ['cable_12', '12芯光缆(KM)', true],
        ['cable_24', '24芯光缆(KM)', true],
        ['cable_36', '36芯光缆(KM)', true],
        ['cable_48', '48芯光缆(KM)', true],
        ['cable_72', '72芯光缆(KM)', true],
        ['cable_96', '96芯光缆(KM)', true],
        ['cable_144', '144芯光缆(KM)', true],
        ['closure_48_le', '48芯及以下接头盒(个)'],
        ['closure_48_gt', '48芯以上接头盒(个)'],
        ['anchor_rod', '地锚铁柄（个）'],
        ['guy_clamp', '拉线抱箍(个)'],
        ['messenger_clamp', '吊线抱箍(个)'],
        ['single_groove_plate', '单槽夹板(个)'],
        ['double_groove_plate', '双槽夹板(个)'],
        ['strand_7_2_6', '7/2.6mm(KG)', true],
        ['strand_7_2_2', '7/2.2mm(KG)', true]
    ].map(([key, label, decimal = false]) => Object.freeze({ key, label, decimal })));
    const byKey = new Map(fields.map(field => [field.key, field]));

    function isValidQuantity(value, key) {
        if (value === '') return true;
        const field = byKey.get(key);
        if (!field) return false;
        const pattern = field.decimal ? /^\d+(\.\d{1,3})?$/ : /^\d+$/;
        return pattern.test(value) && (field.decimal || Number(value) > 0) && Number(value) <= 9999.999;
    }

    window.ConstructionMaterialConfig = Object.freeze({ fields, isValidQuantity });
})();
