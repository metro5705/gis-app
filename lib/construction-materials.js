'use strict';

const CONSTRUCTION_MATERIAL_FIELDS = Object.freeze([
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

const materialKeys = new Set(CONSTRUCTION_MATERIAL_FIELDS.map(({ key }) => key));

function normalizeConstructionMaterials(input = {}) {
    if (!input || Object.getPrototypeOf(input) !== Object.prototype) {
        throw new Error('Construction materials must be an object');
    }
    if (Object.keys(input).some(key => !materialKeys.has(key))) {
        throw new Error('Unknown construction material');
    }
    const result = {};
    for (const { key, decimal } of CONSTRUCTION_MATERIAL_FIELDS) {
        if (!Object.hasOwn(input, key)) continue;
        const value = input[key];
        if (typeof value !== 'number' && typeof value !== 'string') {
            throw new Error('Invalid construction material quantity');
        }
        const text = String(value).trim();
        if (!text) continue;
        const pattern = decimal ? /^\d+(?:\.\d{1,3})?$/ : /^\d+$/;
        if (!pattern.test(text) || Number(text) > 9999.999) {
            throw new Error('Invalid construction material quantity');
        }
        result[key] = Number(text);
    }
    return result;
}

function buildConstructionMaterialsExportColumns(materials) {
    return Object.fromEntries(CONSTRUCTION_MATERIAL_FIELDS.map(({ key }) => [`material_${key}`, materials[key] ?? 0]));
}

module.exports = {
    CONSTRUCTION_MATERIAL_FIELDS, normalizeConstructionMaterials, buildConstructionMaterialsExportColumns
};