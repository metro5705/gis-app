const fs = require('fs');
const path = require('path');
const { settings } = require('../db/database');
const { readAmapConfig, updateAmapConfig } = require('./amap-config');

const SETTINGS_DOC_ID = 'system_settings';

// 图标标识 -> 文件名映射
const MARKER_FILES = {
    green: 'pin_green.svg',
    yellow: 'pin_yellow.svg',
    blue: 'pin_blue.svg',
    orange: 'pin_orange.svg',
    magenta: 'pin_magenta.svg',
    gray: 'pin_gray.svg'
};

// 图标标识 -> 显示名称
const MARKER_LABELS = {
    green: '已完工 / 验收通过',
    yellow: '待割接 / 待派单 / 待验收',
    blue: '待施工 / 临时处理',
    orange: '维护派单 / 验收需整改',
    magenta: '建设派单',
    gray: '无法完工'
};

// 默认图标颜色（与 SVG 文件初始内容一致）
const DEFAULT_MARKER_COLORS = {
    green: { outer: '#4CAF50', inner: '#7BC67E' },
    yellow: { outer: '#F0C830', inner: '#F5DC60' },
    blue: { outer: '#3B82F6', inner: '#93C5FD' },
    orange: { outer: '#F07830', inner: '#F5A060' },
    magenta: { outer: '#F40BDC', inner: '#FA8FEF' },
    gray: { outer: '#8E98A3', inner: '#B6BEC6' }
};

const MARKERS_DIR = path.join(__dirname, '..', 'public', 'assets', 'markers');
const STICK_COLOR = '#3D6B78';

// 匹配规则可用字段
const RULE_FIELDS = ['color', 'urgency', 'acceptance_status'];
const RULE_FIELD_LABELS = {
    color: '进度状态',
    urgency: '派单状态',
    acceptance_status: '验收状态'
};
const RULE_FIELD_OPTIONS = {
    color: [
        { value: 'green', label: '已完工' },
        { value: 'yellow', label: '待割接' },
        { value: 'blue', label: '待施工' },
        { value: 'temporary', label: '临时处理' },
        { value: 'red', label: '无法完工' }
    ],
    urgency: [
        { value: 'urgent', label: '建设派单' },
        { value: 'important', label: '维护派单' },
        { value: 'minor', label: '待派单' }
    ],
    acceptance_status: [
        { value: 'pending_acceptance', label: '待验收' },
        { value: 'rectification_required', label: '验收需整改' },
        { value: 'accepted', label: '验收通过' }
    ]
};
const RULE_LOGIC_OPTIONS = [
    { value: 'and', label: '且 (AND)' },
    { value: 'or', label: '或 (OR)' }
];

// 地图显示相关默认配置
const DEFAULT_MAP_DISPLAY = {
    // 缩放级别指示器是否显示
    zoom_indicator_visible: true,
    // 缩放级别低于此值时隐藏点位标签（仅在视口裁剪启用且未勾选"始终显示标签"时生效）
    label_hide_zoom_threshold: 11,
    // 视口裁剪启用的点位数量阈值（点位数超过此值才启用裁剪）
    viewport_culling_threshold: 150,
    // 始终显示点位标签（勾选后无视缩放级别与视口裁剪，永远显示标签）
    always_show_labels: false,
    // 地图启动时的默认缩放级别
    default_zoom: 12
};
const MAP_DISPLAY_LIMITS = {
    label_hide_zoom_threshold: { min: 3, max: 20 },
    viewport_culling_threshold: { min: 0, max: 5000 },
    default_zoom: { min: 3, max: 20 }
};

// 点位"批次"可选值（验收模式筛选与点位编辑下拉使用，管理员在设置界面自定义）
const DEFAULT_BATCHES = [];

// 默认匹配规则（全部不启用，回退到原有硬编码逻辑）
function buildDefaultMarkerRules() {
    return Object.keys(MARKER_FILES).map(markerKey => ({
        markerKey,
        label: MARKER_LABELS[markerKey],
        enabled: false,
        logic: 'and',
        conditions: []
    }));
}

function buildDefaultSettings() {
    const amap = readAmapConfig();
    return {
        _id: SETTINGS_DOC_ID,
        amap,
        marker_colors: JSON.parse(JSON.stringify(DEFAULT_MARKER_COLORS)),
        marker_rules: buildDefaultMarkerRules(),
        map_display: JSON.parse(JSON.stringify(DEFAULT_MAP_DISPLAY)),
        batches: JSON.parse(JSON.stringify(DEFAULT_BATCHES)),
        updated_at: null,
        updated_by: null
    };
}

function migrateSettings(doc) {
    if (!doc) return buildDefaultSettings();
    const defaults = buildDefaultSettings();
    const merged = { ...defaults, ...doc };
    merged.amap = {
        key: defaults.amap.key,
        security_code: defaults.amap.security_code,
        android_key: defaults.amap.android_key
    };

    // 补齐缺失的图标颜色
    merged.marker_colors = merged.marker_colors || {};
    Object.keys(MARKER_FILES).forEach(key => {
        if (!merged.marker_colors[key] || !merged.marker_colors[key].outer || !merged.marker_colors[key].inner) {
            merged.marker_colors[key] = { ...DEFAULT_MARKER_COLORS[key] };
        } else {
            merged.marker_colors[key] = {
                outer: merged.marker_colors[key].outer,
                inner: merged.marker_colors[key].inner
            };
        }
    });

    // 补齐缺失的匹配规则
    const existingRules = Array.isArray(merged.marker_rules) ? merged.marker_rules : [];
    const rulesByKey = {};
    existingRules.forEach(rule => {
        if (rule && rule.markerKey && MARKER_FILES[rule.markerKey]) {
            rulesByKey[rule.markerKey] = rule;
        }
    });
    merged.marker_rules = Object.keys(MARKER_FILES).map(markerKey => {
        const rule = rulesByKey[markerKey];
        if (!rule) {
            return {
                markerKey,
                label: MARKER_LABELS[markerKey],
                enabled: false,
                logic: 'and',
                conditions: []
            };
        }
        return {
            markerKey,
            label: MARKER_LABELS[markerKey] || rule.label,
            enabled: !!rule.enabled,
            logic: rule.logic === 'or' ? 'or' : 'and',
            conditions: Array.isArray(rule.conditions)
                ? rule.conditions
                    .filter(c => c && RULE_FIELDS.includes(c.field))
                    .map(c => ({ field: c.field, value: String(c.value || '') }))
                    .filter(c => c.value)
                : []
        };
    });

    // 补齐 map_display 配置
    merged.map_display = sanitizeMapDisplay(doc.map_display);

    // 补齐批次列表
    merged.batches = sanitizeBatches(doc.batches);

    return merged;
}

async function loadSettingsDoc() {
    const doc = await settings.findOne({ _id: SETTINGS_DOC_ID });
    const storedAmap = doc && doc.amap;
    if (storedAmap && (storedAmap.key || storedAmap.security_code || storedAmap.android_key)) {
        await settings.update(
            { _id: SETTINGS_DOC_ID },
            { $set: { amap: { key: '', security_code: '', android_key: '' } } }
        );
        await settings.compactDatafile();
    }
    return migrateSettings(doc);
}

async function saveSettingsDoc(doc) {
    const persistedDoc = {
        ...doc,
        amap: { key: '', security_code: '', android_key: '' }
    };
    await settings.update(
        { _id: SETTINGS_DOC_ID },
        { $set: persistedDoc },
        { upsert: true }
    );
    return doc;
}

// 脱敏：只显示后4位，其余用 * 替换
function maskSecret(value) {
    const text = String(value || '');
    if (!text) return '';
    if (text.length <= 4) return '*'.repeat(text.length);
    return '*'.repeat(text.length - 4) + text.slice(-4);
}

// 返回管理员视角的设置（amap key/密钥脱敏）
async function getMaskedSettings() {
    const doc = await loadSettingsDoc();
    return {
        amap: {
            key_masked: maskSecret(doc.amap.key),
            key_length: doc.amap.key ? doc.amap.key.length : 0,
            security_code_masked: maskSecret(doc.amap.security_code),
            security_code_length: doc.amap.security_code ? doc.amap.security_code.length : 0,
            has_key: !!doc.amap.key,
            has_security_code: !!doc.amap.security_code,
            android_key_masked: maskSecret(doc.amap.android_key),
            android_key_length: doc.amap.android_key ? doc.amap.android_key.length : 0,
            has_android_key: !!doc.amap.android_key
        },
        marker_colors: doc.marker_colors,
        marker_rules: doc.marker_rules,
        map_display: doc.map_display,
        map_display_defaults: DEFAULT_MAP_DISPLAY,
        map_display_limits: MAP_DISPLAY_LIMITS,
        marker_labels: MARKER_LABELS,
        rule_field_labels: RULE_FIELD_LABELS,
        rule_field_options: RULE_FIELD_OPTIONS,
        rule_logic_options: RULE_LOGIC_OPTIONS,
        batches: doc.batches,
        batches_defaults: DEFAULT_BATCHES,
        updated_at: doc.updated_at,
        updated_by: doc.updated_by
    };
}

// 返回 Web 与移动客户端公开使用的地图设置。
// 安全策略：Web Key 在前端本就公开可见（JS 中必须使用），可公开返回；
// security_code（SecurityJsCode）是前端安全校验码，高德官方设计为前端使用，可公开返回；
// android_key 是 Android 平台密钥，不应通过未授权接口暴露给任意 Web 访问者，
// 仅在已认证的移动端 bootstrap 接口中返回。
async function getPublicSettings() {
    const doc = await loadSettingsDoc();
    return {
        amap: {
            key: doc.amap.key || '',
            security_code: doc.amap.security_code || ''
        },
        marker_colors: doc.marker_colors,
        marker_rules: doc.marker_rules,
        map_display: doc.map_display,
        batches: doc.batches
    };
}

// 返回已认证移动端使用的设置（含 android_key）
async function getMobileSettings() {
    const doc = await loadSettingsDoc();
    return {
        amap: {
            key: doc.amap.key || '',
            security_code: doc.amap.security_code || '',
            android_key: doc.amap.android_key || ''
        },
        marker_colors: doc.marker_colors,
        marker_rules: doc.marker_rules,
        map_display: doc.map_display,
        batches: doc.batches
    };
}

function isValidHexColor(value) {
    return /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/.test(String(value || ''));
}

function sanitizeMarkerColors(input) {
    const result = {};
    Object.keys(MARKER_FILES).forEach(key => {
        const item = (input && input[key]) || {};
        const outer = isValidHexColor(item.outer) ? item.outer : DEFAULT_MARKER_COLORS[key].outer;
        const inner = isValidHexColor(item.inner) ? item.inner : DEFAULT_MARKER_COLORS[key].inner;
        result[key] = { outer, inner };
    });
    return result;
}

function sanitizeMarkerRules(input) {
    if (!Array.isArray(input)) return buildDefaultMarkerRules();
    const rulesByKey = {};
    input.forEach(rule => {
        if (!rule || !rule.markerKey || !MARKER_FILES[rule.markerKey]) return;
        const conditions = Array.isArray(rule.conditions) ? rule.conditions
            .filter(c => c && RULE_FIELDS.includes(c.field) && String(c.value || '').trim())
            .map(c => ({ field: c.field, value: String(c.value).trim() })) : [];
        rulesByKey[rule.markerKey] = {
            markerKey: rule.markerKey,
            label: MARKER_LABELS[rule.markerKey],
            enabled: !!rule.enabled,
            logic: rule.logic === 'or' ? 'or' : 'and',
            conditions
        };
    });
    return Object.keys(MARKER_FILES).map(markerKey => {
        return rulesByKey[markerKey] || {
            markerKey,
            label: MARKER_LABELS[markerKey],
            enabled: false,
            logic: 'and',
            conditions: []
        };
    });
}

function clampInt(value, fallback, limit) {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    const intVal = Math.floor(num);
    if (limit && Number.isFinite(limit.min) && intVal < limit.min) return limit.min;
    if (limit && Number.isFinite(limit.max) && intVal > limit.max) return limit.max;
    return intVal;
}

function sanitizeMapDisplay(input) {
    const src = (input && typeof input === 'object') ? input : {};
    return {
        zoom_indicator_visible: src.zoom_indicator_visible !== false,
        label_hide_zoom_threshold: clampInt(
            src.label_hide_zoom_threshold,
            DEFAULT_MAP_DISPLAY.label_hide_zoom_threshold,
            MAP_DISPLAY_LIMITS.label_hide_zoom_threshold
        ),
        viewport_culling_threshold: clampInt(
            src.viewport_culling_threshold,
            DEFAULT_MAP_DISPLAY.viewport_culling_threshold,
            MAP_DISPLAY_LIMITS.viewport_culling_threshold
        ),
        always_show_labels: !!src.always_show_labels,
        default_zoom: clampInt(
            src.default_zoom,
            DEFAULT_MAP_DISPLAY.default_zoom,
            MAP_DISPLAY_LIMITS.default_zoom
        )
    };
}

// 规范化批次列表：仅保留非空字符串，去空白、去重
function sanitizeBatches(input) {
    if (!Array.isArray(input)) return JSON.parse(JSON.stringify(DEFAULT_BATCHES));
    const seen = new Set();
    const result = [];
    input.forEach(item => {
        const text = String(item || '').trim();
        if (!text || seen.has(text)) return;
        seen.add(text);
        result.push(text);
    });
    return result;
}

// 生成 SVG 内容
function buildMarkerSvg(markerKey, colors) {
    const colorPair = colors[markerKey] || DEFAULT_MARKER_COLORS[markerKey];
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 240" width="200" height="240">
  <!-- stick -->
  <rect x="93" y="118" width="14" height="100" rx="7" fill="${STICK_COLOR}"/>
  <!-- main circle (outer) -->
  <circle cx="100" cy="80" r="49" fill="${colorPair.outer}"/>
  <!-- highlight (inner) -->
  <circle cx="83" cy="62" r="14" fill="${colorPair.inner}" opacity="0.55"/>
</svg>
`;
}

// 将颜色配置写入 SVG 文件
function applyMarkerColorsToFiles(colors) {
    Object.keys(MARKER_FILES).forEach(markerKey => {
        const fileName = MARKER_FILES[markerKey];
        const filePath = path.join(MARKERS_DIR, fileName);
        const svgContent = buildMarkerSvg(markerKey, colors);
        fs.writeFileSync(filePath, svgContent, 'utf8');
    });
}

// 更新高德配置，只写入服务器本地 .env/config.env。
async function updateAmapSettings(input, updatedBy = null) {
    const amap = await updateAmapConfig(input);
    const doc = await loadSettingsDoc();
    doc.amap = amap;
    doc.updated_at = new Date();
    doc.updated_by = updatedBy;
    await saveSettingsDoc(doc);
    return doc;
}

// 更新图标颜色（同时重写 SVG 文件）
async function updateMarkerColors(colorsInput, updatedBy = null) {
    const doc = await loadSettingsDoc();
    doc.marker_colors = sanitizeMarkerColors(colorsInput);
    doc.updated_at = new Date();
    doc.updated_by = updatedBy;
    await saveSettingsDoc(doc);
    applyMarkerColorsToFiles(doc.marker_colors);
    return doc;
}

// 更新匹配规则
async function updateMarkerRules(rulesInput, updatedBy = null) {
    const doc = await loadSettingsDoc();
    doc.marker_rules = sanitizeMarkerRules(rulesInput);
    doc.updated_at = new Date();
    doc.updated_by = updatedBy;
    await saveSettingsDoc(doc);
    return doc;
}

// 更新地图显示配置
async function updateMapDisplaySettings(input, updatedBy = null) {
    const doc = await loadSettingsDoc();
    doc.map_display = sanitizeMapDisplay(input);
    doc.updated_at = new Date();
    doc.updated_by = updatedBy;
    await saveSettingsDoc(doc);
    return doc;
}

// 更新点位批次列表
async function updateBatches(batchesInput, updatedBy = null) {
    const doc = await loadSettingsDoc();
    doc.batches = sanitizeBatches(batchesInput);
    doc.updated_at = new Date();
    doc.updated_by = updatedBy;
    await saveSettingsDoc(doc);
    return doc;
}

// 启动时确保 SVG 文件与设置一致
async function syncMarkerFilesOnStartup() {
    try {
        const doc = await loadSettingsDoc();
        applyMarkerColorsToFiles(doc.marker_colors);
    } catch (err) {
        console.error('Failed to sync marker files on startup:', err);
    }
}

syncMarkerFilesOnStartup();

module.exports = {
    SETTINGS_DOC_ID,
    MARKER_FILES,
    MARKER_LABELS,
    DEFAULT_MARKER_COLORS,
    RULE_FIELDS,
    RULE_FIELD_LABELS,
    RULE_FIELD_OPTIONS,
    RULE_LOGIC_OPTIONS,
    DEFAULT_MAP_DISPLAY,
    MAP_DISPLAY_LIMITS,
    DEFAULT_BATCHES,
    getMaskedSettings,
    getPublicSettings,
    getMobileSettings,
    updateAmapSettings,
    updateMarkerColors,
    updateMarkerRules,
    updateMapDisplaySettings,
    updateBatches,
    sanitizeBatches,
    applyMarkerColorsToFiles,
    buildMarkerSvg,
    maskSecret
};
