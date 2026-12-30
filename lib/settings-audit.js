'use strict';

const { isDeepStrictEqual } = require('node:util');
const { ACCEPTANCE_WORKLOAD_FIELDS } = require('./acceptance-workload');

const SECTION_LABELS = {
    amap: '高德地图 API 配置',
    marker_colors: '点位图标颜色',
    marker_rules: '点位图标匹配规则',
    map_display: '地图显示',
    batches: '点位批次',
    point_tags: '点位标签',
    mobile_login_versions: '移动端登录版本',
    acceptance_workload_prices: '验收工作量单价',
    users: '用户管理',
    roles: '角色权限',
    regions: '地域标签管理'
};

const AMAP_AUDIT_FIELDS = { key: 'Web Key', security_code: '安全密钥 (SecurityJsCode)', android_key: 'Android Key' };
const VERSION_AUDIT_FIELDS = { ios: 'iOS 最低版本', android: 'Android 最低版本' };
const PRICE_AUDIT_FIELDS = Object.fromEntries(ACCEPTANCE_WORKLOAD_FIELDS.map(({ key, label }) => [key, label]));

// `fields` is an explicit allowlist. Never pass request bodies or full account/config objects as log details.
function settingChanges(fields, before, after) {
    return Object.entries(fields).flatMap(([key, label]) => {
        const from = before?.[key] ?? null;
        const to = after?.[key] ?? null;
        return isDeepStrictEqual(from, to) ? [] : [{ label, from, to }];
    });
}

function formatValue(value) {
    if (value === null || value === undefined || value === '') return '未设置';
    if (typeof value === 'boolean') return value ? '是' : '否';
    if (Array.isArray(value)) return value.map(formatValue).join('、') || '无';
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

function formatSettingsAudit(details = {}) {
    const { section, target, action, settings_changes: changes } = details;
    const heading = SECTION_LABELS[section] || '系统设置';
    const header = [heading, { create: '新增', update: '修改', delete: '删除' }[action], target].filter(Boolean).join(' · ');
    if (Array.isArray(changes) && changes.length) {
        return [header, ...changes.map(({ label, from, to, redacted }) => {
            if (redacted) return `${label}：已更新（不记录敏感值）`;
            const value = action === 'create' ? formatValue(to) : action === 'delete' ? formatValue(from)
                : `${formatValue(from)} → ${formatValue(to)}`;
            return `${label}：${value}`;
        })].join('\n');
    }

    // Historical rows had only a section or some saved values. Do not infer the old values.
    let saved = [];
    if (section === 'mobile_login_versions' && details.mobile_login_versions) {
        saved = Object.entries(VERSION_AUDIT_FIELDS).map(([key, label]) => `${label}：${formatValue(details.mobile_login_versions[key])}`);
    } else if (section === 'acceptance_workload_prices' && details.prices) {
        saved = Object.entries(PRICE_AUDIT_FIELDS).filter(([key]) => Object.hasOwn(details.prices, key))
            .map(([key, label]) => `${label}：${formatValue(details.prices[key])}`);
    } else if (section === 'amap') {
        saved = Object.entries(AMAP_AUDIT_FIELDS).filter(([key]) => details[`updated_${key}`] === true)
            .map(([, label]) => `${label}：已更新（不记录敏感值）`);
    }
    return [header, ...saved, '旧记录未保存修改前后的差异。'].join('\n');
}

module.exports = { settingChanges, formatSettingsAudit, AMAP_AUDIT_FIELDS, VERSION_AUDIT_FIELDS, PRICE_AUDIT_FIELDS };