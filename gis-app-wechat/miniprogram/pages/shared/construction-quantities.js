'use strict';
const support = require('./point-support.js');

const MATERIALS = [
  ['pole_7m', '7米电杆(根)'], ['pole_8m', '8米电杆(根)'],
  ['pole_9m', '9米电杆(根)'], ['pole_10m', '10米电杆(根)'],
  ['cable_12', '12芯光缆(KM)', true], ['cable_24', '24芯光缆(KM)', true],
  ['cable_36', '36芯光缆(KM)', true], ['cable_48', '48芯光缆(KM)', true],
  ['cable_72', '72芯光缆(KM)', true], ['cable_96', '96芯光缆(KM)', true],
  ['cable_144', '144芯光缆(KM)', true],
  ['closure_48_le', '48芯及以下接头盒(个)'], ['closure_48_gt', '48芯以上接头盒(个)'],
  ['anchor_rod', '地锚铁柄（个）'], ['guy_clamp', '拉线抱箍(个)'], ['messenger_clamp', '吊线抱箍(个)'],
  ['single_groove_plate', '单槽夹板(个)'], ['double_groove_plate', '双槽夹板(个)'],
  ['strand_7_2_6', '7/2.6mm(KG)', true], ['strand_7_2_2', '7/2.2mm(KG)', true]
];
const MAX_ISSUE_LENGTH = 2000;
const MATERIAL_ERROR = '施工材料须为 0 到 9999.999；光缆和钢绞线最多三位小数，其他材料须为整数';
const materialKeys = new Set(MATERIALS.map(row => row[0]));

function materialFields(values = {}) {
  return MATERIALS.map(([key, label, decimal]) => ({ key, label, type: decimal ? 'digit' : 'number',
    value: values[key] === undefined ? '' : String(values[key]) }));
}

function parseMaterials(fields, existing = {}) {
  const values = {};
  for (const key of Object.keys(existing)) {
    if (!materialKeys.has(key)) values[key] = existing[key];
  }
  const entered = support.workloadTextFromFields(fields);
  for (const [key, , decimal] of MATERIALS) {
    const text = String(entered[key] == null ? '' : entered[key]).trim();
    if (!text) continue;
    const pattern = decimal ? /^\d+(?:\.\d{1,3})?$/ : /^\d+$/;
    if (!pattern.test(text) || Number(text) > (decimal ? 9999.999 : 9999)) return null;
    values[key] = Number(text);
  }
  return values;
}

const sameQuantities = (before, after) => Object.keys(before).length === Object.keys(after).length &&
  Object.keys(after).every(key => before[key] === after[key]);
const hasEntry = fields => fields.some(field => String(field.value).trim() !== '');
const canWriteQuantities = permissions => support.permissionCan(permissions, 'construction', 'update') &&
  support.permissionFields(permissions, 'construction', 'update').includes('acceptance_workload');

function completionActions(api, permissions, done) {
  return {
    offerCompletionQuantities(before, saved) {
      if (this.data.mode !== 'construction' || !canWriteQuantities(permissions) || !before ||
          !saved || saved.id !== this.data.pointId || saved.color === before.color || !['green', 'yellow'].includes(saved.color)) return false;
      this._completionPoint = support.normalizePoint(saved);
      const completionWorkload = support.workloadFieldsWithValues(this._completionPoint.acceptance_workload);
      const completionMaterials = materialFields(this._completionPoint.construction_materials);
      this.setData({ completionOpen: true, completionSaving: false, completionError: '',
        completionWorkload, completionMaterials, completionHasEntry: hasEntry(completionWorkload) || hasEntry(completionMaterials) });
      return true;
    },
    onCompletionInput(event) {
      if (!this.data.completionOpen || this.data.completionSaving) return;
      const { group, index } = event.currentTarget.dataset;
      const id = group === 'materials' ? 'completionMaterials' : 'completionWorkload';
      const rows = this.data[id];
      if (!rows[index]) return;
      this.setData({ [`${id}[${index}].value`]: event.detail.value, completionError: '' }, () => {
        this.setData({ completionHasEntry: hasEntry(this.data.completionMaterials) || hasEntry(this.data.completionWorkload) });
      });
    },
    skipCompletionQuantities() {
      if (!this.data.completionOpen || this.data.completionSaving) return;
      this._completionPoint = null;
      this.setData({ completionOpen: false });
      return done.call(this);
    },
    async saveCompletionQuantities() {
      const point = this._completionPoint;
      if (!this._alive || !point || !this.data.completionOpen || this.data.completionSaving ||
          this.data.mode !== 'construction' || point.id !== this.data.pointId || !canWriteQuantities(permissions) ||
          !(hasEntry(this.data.completionMaterials) || hasEntry(this.data.completionWorkload))) return;
      const workload = support.parseWorkloadText(support.workloadTextFromFields(this.data.completionWorkload));
      const materials = parseMaterials(this.data.completionMaterials, point.construction_materials);
      if (!workload || !materials) {
        this.setData({ completionError: !workload ? '工作量须为 0 到 9999.999，最多三位小数' : MATERIAL_ERROR });
        return;
      }
      const displayedWorkload = new Set(this.data.completionWorkload.map(field => field.key));
      for (const key of Object.keys(point.acceptance_workload)) {
        if (!displayedWorkload.has(key)) workload[key] = point.acceptance_workload[key];
      }
      const payload = {};
      if (!sameQuantities(workload, point.acceptance_workload)) payload.acceptance_workload = workload;
      if (!sameQuantities(materials, point.construction_materials)) payload.construction_materials = materials;
      if (!Object.keys(payload).length) return this.skipCompletionQuantities();
      this.setData({ completionSaving: true, completionError: '' });
      try {
        const saved = await api.request(`/api/points/${encodeURIComponent(point.id)}?view_mode=construction`, { method: 'PUT', data: payload });
        if (!this._alive || this._completionPoint !== point) return;
        this._completionPoint = null;
        this.setData({ completionOpen: false, completionSaving: false });
        wx.showToast({ title: '施工填报已保存', icon: 'success' });
        return done.call(this, saved);
      } catch (error) {
        if (this._alive && this._completionPoint === point) {
          this.setData({ completionSaving: false, completionError: support.normalizeError(error).message || '保存失败，请重试' });
        }
      }
    }
  };
}

module.exports = { materialFields, parseMaterials, sameQuantities, MATERIAL_ERROR, MAX_ISSUE_LENGTH, completionActions };
