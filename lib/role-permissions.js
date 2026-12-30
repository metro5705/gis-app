'use strict';

const { SUPER_ADMIN_ROLE, MANAGER_ROLE, effectiveRole } = require('./admin-access');

/**
 * Configurable role / field permission policy for GIS-App.
 *
 * Storage: a single document in the existing `settings` NeDB collection
 * (`_id = 'role_permissions'`).  The database module is required lazily so the
 * pure policy helpers can be unit-tested with an injected in-memory store and
 * without touching production data.
 *
 * Model (per role):
 *   permissions: {
 *     construction: {
 *       read: boolean,
 *       create: { enabled: boolean, fields: string[] },
 *       update: { enabled: boolean, fields: string[] },
 *       delete: boolean,
 *       upload_media: string[],   // media stages
 *       delete_media: string[]    // media stages
 *     },
 *     acceptance: { ...same shape... }
 *   }
 *
 * `tier` is the *route* tier used by requireRole() (normal < advanced < admin).
 * Only the immutable built-in `admin` role may use tier "admin"; custom roles
 * are limited to "normal" or "advanced", so a custom role can never inherit
 * admin-only endpoints.
 */

const ROLE_POLICY_DOC_ID = 'role_permissions';

const MODES = ['construction', 'acceptance'];
const MODE_LABELS = {
    construction: '施工模式',
    acceptance: '验收模式'
};

const MEDIA_STAGES = ['before', 'after', 'acceptance', 'rectification'];
const MEDIA_STAGE_LABELS = {
    before: '整改前图片/视频',
    after: '整改后图片/视频',
    acceptance: '验收图片/视频',
    rectification: '遗留问题整改'
};

const TIERS = ['normal', 'advanced', 'admin'];
const TIER_LABELS = {
    normal: '普通（新建/上传）',
    advanced: '高级（修改/删除）',
    admin: '超级管理员（内置，全部权限）'
};
const TIER_LEVELS = { normal: 1, advanced: 2, admin: 3 };

const PERMISSION_MODE_KEYS = ['read', 'create', 'update', 'delete', 'upload_media', 'delete_media'];
const QUICK_FILL_PERMISSION = 'acceptance_workload_quick_fill';

function defaultQuickFill(roleCode) {
    return roleCode === 'admin' || roleCode === 'manager';
}

const ROLE_CODE_PATTERN = /^[a-z][a-z0-9_-]{1,31}$/;

// Writable point attributes. `region` is excluded from built-in non-admin defaults,
// but may be explicitly granted; the write path additionally enforces actor scope.
const FIELD_DEFINITIONS = [
    { key: 'name', label: '点位名称', operations: ['create', 'update'], modes: MODES, required_on_create: true },
    { key: 'color', label: '进度状态', operations: ['create', 'update'], modes: MODES },
    { key: 'urgency', label: '派单状态', operations: ['create', 'update'], modes: MODES },
    { key: 'lng', label: '经度', operations: ['create', 'update'], modes: MODES, required_on_create: true },
    { key: 'lat', label: '纬度', operations: ['create', 'update'], modes: MODES, required_on_create: true },
    { key: 'reporter', label: '上报人', operations: ['create', 'update'], modes: MODES },
    { key: 'remark', label: '备注', operations: ['create', 'update'], modes: MODES },
    { key: 'batch', label: '批次', operations: ['create', 'update'], modes: MODES },
    { key: 'acceptance_status', label: '验收状态', operations: ['create', 'update'], modes: MODES },
    { key: 'acceptance_issue', label: '验收问题', operations: ['create', 'update'], modes: MODES },
    { key: 'acceptance_workload', label: '验收工作量', operations: ['create', 'update'], modes: MODES },
    { key: 'visible_in_acceptance', label: '验收模式可见', operations: ['update'], modes: MODES },
    { key: 'region', label: '地域', operations: ['create', 'update'], modes: MODES }
];
const POINT_FIELD_KEYS = FIELD_DEFINITIONS.map(def => def.key);
const FIELD_LABELS = FIELD_DEFINITIONS.reduce((acc, def) => {
    acc[def.key] = def.label;
    return acc;
}, {});

function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

function unique(values) {
    return [...new Set(values)];
}

function fieldsFor(operations, { includeRegion = false } = {}) {
    return FIELD_DEFINITIONS
        .filter(def => operations.some(op => def.operations.includes(op)))
        .filter(def => includeRegion || def.key !== 'region')
        .map(def => def.key);
}

const ALL_CREATE_FIELDS = fieldsFor(['create']);
const ALL_UPDATE_FIELDS = fieldsFor(['update']);
const ADMIN_CREATE_FIELDS = fieldsFor(['create'], { includeRegion: true });
const ADMIN_UPDATE_FIELDS = fieldsFor(['update'], { includeRegion: true });

function buildModePermissions({
    read = true,
    createEnabled = false,
    createFields = ALL_CREATE_FIELDS,
    updateEnabled = false,
    updateFields = ALL_UPDATE_FIELDS,
    deleteAllowed = false,
    uploadStages = [],
    deleteStages = []
}) {
    return {
        read: !!read,
        create: { enabled: !!createEnabled, fields: createFields.slice() },
        update: { enabled: !!updateEnabled, fields: updateFields.slice() },
        delete: !!deleteAllowed,
        upload_media: uploadStages.slice(),
        delete_media: deleteStages.slice()
    };
}

function buildFullModePermissions(fields) {
    return buildModePermissions({
        read: true,
        createEnabled: true,
        createFields: fields.create,
        updateEnabled: true,
        updateFields: fields.update,
        deleteAllowed: true,
        uploadStages: MEDIA_STAGES,
        deleteStages: MEDIA_STAGES
    });
}

function buildBuiltinRoles() {
    const adminConstruction = buildFullModePermissions({ create: ADMIN_CREATE_FIELDS, update: ADMIN_UPDATE_FIELDS });
    const adminAcceptance = buildFullModePermissions({ create: ADMIN_CREATE_FIELDS, update: ADMIN_UPDATE_FIELDS });

    // 普通用户：可新建点位、可上传施工阶段媒体；不能修改/删除点位。
    const normalConstruction = buildModePermissions({
        read: true,
        createEnabled: true,
        createFields: ALL_CREATE_FIELDS,
        updateEnabled: false,
        updateFields: ALL_UPDATE_FIELDS,
        deleteAllowed: false,
        uploadStages: MEDIA_STAGES,
        deleteStages: []
    });
    const normalAcceptance = buildModePermissions({
        read: true,
        createEnabled: false,
        createFields: ALL_CREATE_FIELDS,
        updateEnabled: false,
        updateFields: ALL_UPDATE_FIELDS,
        deleteAllowed: false,
        uploadStages: ['rectification'],
        deleteStages: []
    });

    // 高级用户：施工模式可改可删；验收模式只读，仅可维护“遗留问题整改”。
    const advancedConstruction = buildModePermissions({
        read: true,
        createEnabled: true,
        createFields: ALL_CREATE_FIELDS,
        updateEnabled: true,
        updateFields: ALL_UPDATE_FIELDS,
        deleteAllowed: true,
        uploadStages: MEDIA_STAGES,
        deleteStages: MEDIA_STAGES
    });
    const advancedAcceptance = buildModePermissions({
        read: true,
        createEnabled: false,
        createFields: ALL_CREATE_FIELDS,
        updateEnabled: false,
        updateFields: ALL_UPDATE_FIELDS,
        deleteAllowed: false,
        uploadStages: ['rectification'],
        deleteStages: ['rectification']
    });

    return [
        {
            code: 'normal',
            name: '普通用户',
            tier: 'normal',
            builtin: true,
            immutable: false,
            permissions: { construction: normalConstruction, acceptance: normalAcceptance }
        },
        {
            code: 'advanced',
            name: '高级用户',
            tier: 'advanced',
            builtin: true,
            immutable: false,
            permissions: { construction: advancedConstruction, acceptance: advancedAcceptance }
        },
        {
            code: 'admin',
            name: '超级管理员',
            tier: 'admin',
            builtin: true,
            immutable: true,
            permissions: { construction: adminConstruction, acceptance: adminAcceptance }
        },
        {
            code: MANAGER_ROLE,
            name: '管理员',
            tier: 'advanced',
            builtin: true,
            immutable: false,
            permissions: { construction: clone(adminConstruction), acceptance: clone(adminAcceptance) }
        }
    ].map(role => ({
        ...role,
        permissions: {
            ...role.permissions,
            acceptance: { ...role.permissions.acceptance, [QUICK_FILL_PERMISSION]: defaultQuickFill(role.code) }
        }
    }));
}

function getPermissionCatalog() {
    return clone({
        modes: MODES.map(mode => ({ key: mode, label: MODE_LABELS[mode] })),
        operations: [
            { key: 'read', label: '查看', type: 'boolean' },
            { key: 'create', label: '新建点位', type: 'fields' },
            { key: 'update', label: '修改点位', type: 'fields' },
            { key: 'delete', label: '删除点位', type: 'boolean' },
            { key: 'upload_media', label: '上传媒体', type: 'media_stages' },
            { key: 'delete_media', label: '删除媒体', type: 'media_stages' },
            { key: QUICK_FILL_PERMISSION, label: '补填验收工作量和施工材料', type: 'boolean', modes: ['acceptance'] }
        ],
        fields: FIELD_DEFINITIONS.map(def => ({
            key: def.key,
            label: def.label,
            operations: def.operations.slice(),
            modes: def.modes.slice(),
            required_on_create: !!def.required_on_create,
            admin_only: !!def.admin_only
        })),
        media_stages: MEDIA_STAGES.map(stage => ({ key: stage, label: MEDIA_STAGE_LABELS[stage] })),
        tiers: TIERS.map(tier => ({ key: tier, label: TIER_LABELS[tier], admin_only: tier === 'admin' }))
    });
}

function getFieldDefinition(key) {
    return FIELD_DEFINITIONS.find(def => def.key === key) || null;
}

/* ------------------------------------------------------------------ *
 * Validation
 * ------------------------------------------------------------------ */

function validatePermissionFields(fields, { mode, operation, roleCode }) {
    const errors = [];
    if (!Array.isArray(fields)) {
        errors.push({ path: `permissions.${mode}.${operation}.fields`, message: '必须是数组' });
        return { errors, fields: [] };
    }
    const normalized = [];
    fields.forEach((rawKey, index) => {
        const key = typeof rawKey === 'string' ? rawKey.trim() : '';
        const def = key ? getFieldDefinition(key) : null;
        const path = `permissions.${mode}.${operation}.fields[${index}]`;
        if (!def) {
            errors.push({ path, message: `未知字段：${String(rawKey)}` });
            return;
        }
        if (def.admin_only && roleCode !== 'admin') {
            errors.push({ path, message: `字段 ${key} 仅管理员可配置` });
            return;
        }
        if (!def.operations.includes(operation)) {
            errors.push({ path, message: `字段 ${key} 不支持${operation === 'create' ? '新建' : '修改'}操作` });
            return;
        }
        if (!def.modes.includes(mode)) {
            errors.push({ path, message: `字段 ${key} 不适用于${MODE_LABELS[mode]}` });
            return;
        }
        if (normalized.includes(key)) {
            errors.push({ path, message: `字段 ${key} 重复` });
            return;
        }
        normalized.push(key);
    });
    return { errors, fields: normalized };
}

function validateOperationConfig(input, { mode, operation, roleCode }) {
    const path = `permissions.${mode}.${operation}`;
    const errors = [];
    if (!isPlainObject(input)) {
        errors.push({ path, message: '必须是对象 { enabled, fields }' });
        return { errors, value: null };
    }
    Object.keys(input).forEach(key => {
        if (key !== 'enabled' && key !== 'fields') {
            errors.push({ path: `${path}.${key}`, message: '未知配置项' });
        }
    });
    if (typeof input.enabled !== 'boolean') {
        errors.push({ path: `${path}.enabled`, message: '必须是布尔值' });
    }
    const fieldResult = validatePermissionFields(input.fields, { mode, operation, roleCode });
    errors.push(...fieldResult.errors);
    return {
        errors,
        value: { enabled: input.enabled === true, fields: fieldResult.fields }
    };
}

function validateStageList(input, { mode, operation }) {
    const path = `permissions.${mode}.${operation}`;
    const errors = [];
    if (!Array.isArray(input)) {
        errors.push({ path, message: '必须是媒体阶段数组' });
        return { errors, value: [] };
    }
    const stages = [];
    input.forEach((rawStage, index) => {
        const stage = typeof rawStage === 'string' ? rawStage.trim() : '';
        if (!MEDIA_STAGES.includes(stage)) {
            errors.push({ path: `${path}[${index}]`, message: `未知媒体阶段：${String(rawStage)}` });
            return;
        }
        if (stages.includes(stage)) {
            errors.push({ path: `${path}[${index}]`, message: `媒体阶段 ${stage} 重复` });
            return;
        }
        stages.push(stage);
    });
    return { errors, value: stages };
}

function validatePermissionSet(input, { roleCode = '', quickFillDefault = defaultQuickFill(roleCode) } = {}) {
    const errors = [];
    if (!isPlainObject(input)) {
        return { ok: false, errors: [{ path: 'permissions', message: '必须是对象' }], permissions: null };
    }
    Object.keys(input).forEach(key => {
        if (!MODES.includes(key)) {
            errors.push({ path: `permissions.${key}`, message: '未知模式' });
        }
    });

    const permissions = {};
    MODES.forEach(mode => {
        const modeInput = input[mode];
        const modePath = `permissions.${mode}`;
        if (!isPlainObject(modeInput)) {
            errors.push({ path: modePath, message: '缺少模式配置或类型错误' });
            permissions[mode] = buildModePermissions({});
            return;
        }
        Object.keys(modeInput).forEach(key => {
            if (!PERMISSION_MODE_KEYS.includes(key) && !(mode === 'acceptance' && key === QUICK_FILL_PERMISSION)) {
                errors.push({ path: `${modePath}.${key}`, message: '未知权限项' });
            }
        });
        PERMISSION_MODE_KEYS.forEach(key => {
            if (!(key in modeInput)) {
                errors.push({ path: `${modePath}.${key}`, message: '缺少权限项' });
            }
        });

        const read = modeInput.read;
        if (typeof read !== 'boolean') {
            errors.push({ path: `${modePath}.read`, message: '必须是布尔值' });
        }
        const deleteAllowed = modeInput.delete;
        if (typeof deleteAllowed !== 'boolean') {
            errors.push({ path: `${modePath}.delete`, message: '必须是布尔值' });
        }

        const createResult = validateOperationConfig(modeInput.create, { mode, operation: 'create', roleCode });
        const updateResult = validateOperationConfig(modeInput.update, { mode, operation: 'update', roleCode });
        const uploadResult = validateStageList(modeInput.upload_media, { mode, operation: 'upload_media' });
        const deleteMediaResult = validateStageList(modeInput.delete_media, { mode, operation: 'delete_media' });
        errors.push(...createResult.errors, ...updateResult.errors, ...uploadResult.errors, ...deleteMediaResult.errors);

        permissions[mode] = {
            read: read === true,
            create: createResult.value || { enabled: false, fields: [] },
            update: updateResult.value || { enabled: false, fields: [] },
            delete: deleteAllowed === true,
            upload_media: uploadResult.value,
            delete_media: deleteMediaResult.value
        };
        if (mode === 'acceptance') {
            const quickFill = modeInput[QUICK_FILL_PERMISSION];
            if (quickFill !== undefined && typeof quickFill !== 'boolean') {
                errors.push({ path: `${modePath}.${QUICK_FILL_PERMISSION}`, message: '必须是布尔值' });
            }
            permissions[mode][QUICK_FILL_PERMISSION] = quickFill ?? quickFillDefault;
        }
    });

    return { ok: errors.length === 0, errors, permissions };
}

function validateRolePayload(input, { isUpdate = false, existing = null } = {}) {
    const errors = [];
    if (!isPlainObject(input)) {
        return { ok: false, errors: [{ path: '', message: '请求体必须是对象' }], value: null };
    }
    const allowedKeys = isUpdate ? ['name', 'tier', 'permissions'] : ['code', 'name', 'tier', 'permissions'];
    Object.keys(input).forEach(key => {
        if (!allowedKeys.includes(key)) {
            errors.push({ path: key, message: '未知字段' });
        }
    });

    let code = existing ? existing.code : '';
    if (!isUpdate) {
        code = typeof input.code === 'string' ? input.code.trim() : '';
        if (!ROLE_CODE_PATTERN.test(code)) {
            errors.push({ path: 'code', message: '角色代码需为 2-32 位小写字母/数字/_/-，且以字母开头' });
        }
        if ([SUPER_ADMIN_ROLE, MANAGER_ROLE].includes(code)) {
            errors.push({ path: 'code', message: `${code} 为保留角色代码` });
        }
    }

    let name = existing ? existing.name : '';
    if (!isUpdate || input.name !== undefined) {
        name = typeof input.name === 'string' ? input.name.trim() : '';
        if (!name || name.length > 40) {
            errors.push({ path: 'name', message: '角色名称需为 1-40 个字符' });
        }
    }

    let tier = existing ? existing.tier : 'normal';
    if (input.tier !== undefined) {
        tier = typeof input.tier === 'string' ? input.tier.trim().toLowerCase() : '';
    }
    if (!TIERS.includes(tier)) {
        errors.push({ path: 'tier', message: '未知角色级别' });
    } else if (tier === 'admin' && code !== 'admin') {
        errors.push({ path: 'tier', message: '仅内置 admin 角色可使用 admin 级别' });
    }
    if (existing && existing.builtin && existing.tier !== tier) {
        errors.push({ path: 'tier', message: '内置角色的级别不可修改' });
    }

    let permissions = existing ? clone(existing.permissions) : null;
    if (input.permissions !== undefined) {
        const permissionResult = validatePermissionSet(input.permissions, {
            roleCode: code,
            quickFillDefault: existing?.permissions?.acceptance?.[QUICK_FILL_PERMISSION] ?? defaultQuickFill(code)
        });
        errors.push(...permissionResult.errors);
        permissions = permissionResult.permissions;
    } else if (!isUpdate) {
        // 未提供权限配置时按级别复制同级别内置角色的权限，避免出现“空权限”角色。
        const template = buildBuiltinRoles().find(role => role.tier === tier) || buildBuiltinRoles()[0];
        permissions = clone(template.permissions);
    }

    if (errors.length > 0) {
        return { ok: false, errors, value: null };
    }
    return { ok: true, errors: [], value: { code, name, tier, permissions } };
}

/* ------------------------------------------------------------------ *
 * Permission evaluation (pure)
 * ------------------------------------------------------------------ */

function collectProvidedPointFields(body) {
    if (!isPlainObject(body)) return [];
    return [...POINT_FIELD_KEYS, 'construction_materials', 'tag_ids'].filter(key =>
        Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined
    );
}

function stableStringify(value) {
    if (value === null || value === undefined) return '';
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
    if (isPlainObject(value)) {
        return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
    }
    return JSON.stringify(value);
}

function canonicalValue(field, value) {
    if (value === undefined || value === null) return '';
    if (field === 'lng' || field === 'lat') {
        const num = Number(value);
        return Number.isFinite(num) ? String(num) : '';
    }
    if (field === 'visible_in_acceptance') {
        return value ? '1' : '0';
    }
    if (field === 'acceptance_workload' || field === 'construction_materials') {
        return stableStringify(value);
    }
    return String(value).trim();
}

function valuesEqual(field, left, right) {
    return canonicalValue(field, left) === canonicalValue(field, right);
}

function getModePermissions(permissions, mode) {
    if (!isPlainObject(permissions)) return null;
    return permissions[mode] || null;
}

/**
 * Evaluate a point create/update request against a role's permission set.
 * Returns { allowed, denied_fields, code, error }.
 */
function evaluatePointWrite({
    permissions,
    mode,
    operation,
    body,
    existingPoint = null,
    actorRole = '',
    defaultRegion = ''
} = {}) {
    const modePermissions = getModePermissions(permissions, mode);
    if (!modePermissions) {
        return {
            allowed: false,
            denied_fields: collectProvidedPointFields(body),
            code: 'ROLE_MODE_DENIED',
            error: `当前角色无权访问${MODE_LABELS[mode] || mode}`
        };
    }
    const opConfig = operation === 'create' ? modePermissions.create : modePermissions.update;
    if (!opConfig || opConfig.enabled !== true) {
        return {
            allowed: false,
            denied_fields: collectProvidedPointFields(body),
            code: 'ROLE_OPERATION_DENIED',
            error: `当前角色无「${MODE_LABELS[mode] || mode}」${operation === 'create' ? '新建' : '修改'}权限`
        };
    }

    const allowedFields = Array.isArray(opConfig.fields) ? opConfig.fields : [];
    const denied = collectProvidedPointFields(body).filter(field => {
        // Existing, customized policies already express who may classify a point.
        if (field === 'tag_ids') return !allowedFields.includes('batch');
        const grant = field === 'construction_materials' ? 'acceptance_workload' : field;
        if (allowedFields.includes(grant)) return false;

        // 未授权地域请求仅在与服务端默认地域/原值相同时兼容旧客户端。
        if (field === 'region' && actorRole !== 'admin') {
            if (operation === 'create') {
                return !valuesEqual('region', body.region, defaultRegion);
            }
            const targetRegion = (existingPoint && existingPoint.region) || defaultRegion;
            return !valuesEqual('region', body.region, targetRegion);
        }

        // 修改请求里重复提交未变更的值不视为越权（客户端常整包提交表单）。
        if (operation === 'update' && existingPoint && valuesEqual(field, body[field], existingPoint[field])) {
            return false;
        }
        return true;
    });

    if (denied.length === 0) {
        return { allowed: true, denied_fields: [], code: null, error: null };
    }
    const extraLabels = { construction_materials: '施工材料', tag_ids: '标签' };
    const labels = denied.map(field => extraLabels[field] || FIELD_LABELS[field] || field).join('、');
    return {
        allowed: false,
        denied_fields: denied,
        code: 'ROLE_FIELD_DENIED',
        error: `权限不足：当前角色无权修改${labels}`
    };
}

function evaluateMediaStage({ permissions, mode, action, stage } = {}) {
    const modePermissions = getModePermissions(permissions, mode);
    const stages = modePermissions && Array.isArray(modePermissions[action])
        ? modePermissions[action]
        : [];
    if (stages.includes(stage)) {
        return { allowed: true, error: null };
    }
    const actionLabel = action === 'upload_media' ? '上传' : '删除';
    return {
        allowed: false,
        error: `权限不足：当前角色无权${actionLabel}「${MEDIA_STAGE_LABELS[stage] || stage}」`
    };
}

function evaluatePointDelete({ permissions, mode } = {}) {
    const modePermissions = getModePermissions(permissions, mode);
    if (modePermissions && modePermissions.delete === true) {
        return { allowed: true, error: null };
    }
    return {
        allowed: false,
        error: `权限不足：当前角色无权删除${MODE_LABELS[mode] || mode}点位`
    };
}

function evaluateModeRead({ permissions, mode } = {}) {
    const modePermissions = getModePermissions(permissions, mode);
    if (modePermissions && modePermissions.read === true) {
        return { allowed: true, error: null };
    }
    return {
        allowed: false,
        error: `权限不足：当前角色无权查看${MODE_LABELS[mode] || mode}点位`
    };
}

function evaluateModeWrite({ permissions, mode } = {}) {
    const modePermissions = getModePermissions(permissions, mode);
    if (!modePermissions) return false;
    return modePermissions.create.enabled === true
        || modePermissions.update.enabled === true
        || modePermissions.delete === true;
}

/* ------------------------------------------------------------------ *
 * Route tier helpers (used by requireRole)
 * ------------------------------------------------------------------ */

function tierLevel(tier) {
    return TIER_LEVELS[tier] || 0;
}

function getRequiredTierLevel(requiredCodes) {
    const levels = (requiredCodes || [])
        .map(code => TIER_LEVELS[code])
        .filter(level => Number.isFinite(level));
    if (levels.length === 0) return null;
    // requireRole('normal') 表示“普通及以上”，requireRole('advanced','admin') 表示“高级及以上”，
    // 因此取列表中的最低级别。
    return Math.min(...levels);
}

function tierSatisfies(requiredCodes, userTier) {
    const requiredLevel = getRequiredTierLevel(requiredCodes);
    if (!requiredLevel) return false;
    return tierLevel(userTier) >= requiredLevel;
}

/* ------------------------------------------------------------------ *
 * Store-backed policy
 * ------------------------------------------------------------------ */

function defaultSettingsStore() {
    // Lazy require: keeps this module importable in tests/scripts without opening NeDB.
    return require('../db/database').settings;
}

function defaultUsersStore() {
    return require('../db/database').users;
}

function sanitizeStoredRole(role, builtinDefinition) {
    if (!isPlainObject(role)) return null;
    const code = String(role.code || '').trim();
    if (!ROLE_CODE_PATTERN.test(code)) return null;

    const tier = role.tier === 'advanced' ? 'advanced' : (role.tier === 'normal' ? 'normal' : null);
    const permissionResult = validatePermissionSet(role.permissions, { roleCode: code });

    if (builtinDefinition) {
        // 内置角色：admin 永远使用内置定义，其余内置角色允许读取已保存的权限。
        if (builtinDefinition.immutable) {
            return clone(builtinDefinition);
        }
        const name = typeof role.name === 'string' && role.name.trim()
            ? role.name.trim().slice(0, 40)
            : builtinDefinition.name;
        return {
            code,
            name,
            tier: builtinDefinition.tier,
            builtin: true,
            immutable: false,
            permissions: permissionResult.ok
                ? permissionResult.permissions
                : clone(builtinDefinition.permissions),
            created_at: role.created_at || null,
            updated_at: role.updated_at || null,
            updated_by: role.updated_by || null
        };
    }

    if (!tier || !permissionResult.ok) return null;
    const name = typeof role.name === 'string' ? role.name.trim().slice(0, 40) : '';
    if (!name) return null;
    return {
        code,
        name,
        tier,
        builtin: false,
        immutable: false,
        permissions: permissionResult.permissions,
        created_at: role.created_at || null,
        updated_at: role.updated_at || null,
        updated_by: role.updated_by || null
    };
}

function createRolePolicy(options = {}) {
    const settingsStore = options.store || null;
    const usersStore = options.usersStore || null;
    let cache = null;

    function getSettingsStore() {
        return settingsStore || defaultSettingsStore();
    }

    function getUsersStore() {
        return usersStore || defaultUsersStore();
    }

    function invalidate() {
        cache = null;
    }

    async function loadRoleMap({ force = false } = {}) {
        if (cache && !force) return cache;
        const defaults = buildBuiltinRoles();
        const defaultByCode = new Map(defaults.map(role => [role.code, role]));

        let storedRoles = [];
        try {
            const doc = await getSettingsStore().findOne({ _id: ROLE_POLICY_DOC_ID });
            storedRoles = doc && Array.isArray(doc.roles) ? doc.roles : [];
        } catch (err) {
            storedRoles = [];
        }

        const map = new Map();
        storedRoles.forEach(stored => {
            const code = stored && typeof stored.code === 'string' ? stored.code.trim() : '';
            if (!code || map.has(code)) return;
            const sanitized = sanitizeStoredRole(stored, defaultByCode.get(code));
            if (sanitized) map.set(code, sanitized);
        });
        // 内置角色必须始终存在（未落库时使用默认定义）。
        defaults.forEach(role => {
            if (!map.has(role.code)) map.set(role.code, clone(role));
        });

        cache = map;
        return cache;
    }

    async function listRoleDefinitions() {
        const map = await loadRoleMap();
        return [...map.values()].map(role => ({
            created_at: null,
            updated_at: null,
            updated_by: null,
            ...clone(role)
        }));
    }

    async function getRoleDefinition(code) {
        const normalized = String(code || '').trim();
        if (!normalized) return null;
        const map = await loadRoleMap();
        const role = map.get(normalized);
        if (!role) return null;
        return { created_at: null, updated_at: null, updated_by: null, ...clone(role) };
    }

    async function countUsersWithRole(code) {
        const normalized = String(code || '').trim();
        if (!normalized) return 0;
        try {
            return await getUsersStore().count({ role: normalized });
        } catch (err) {
            return 0;
        }
    }

    async function listRolesWithCounts() {
        const roles = await listRoleDefinitions();
        const builtinOrder = ['normal', 'advanced', 'admin', MANAGER_ROLE];
        roles.sort((left, right) => {
            const leftIndex = builtinOrder.indexOf(left.code);
            const rightIndex = builtinOrder.indexOf(right.code);
            if (leftIndex !== -1 || rightIndex !== -1) {
                return (leftIndex === -1 ? 99 : leftIndex) - (rightIndex === -1 ? 99 : rightIndex);
            }
            return String(left.created_at || '').localeCompare(String(right.created_at || ''));
        });
        return Promise.all(roles.map(async role => ({
            ...role,
            user_count: await countUsersWithRole(role.code)
        })));
    }

    async function persistRoleDefinitions(roles, actor) {
        const now = new Date();
        const persisted = roles.map(role => ({
            code: role.code,
            name: role.name,
            tier: role.tier,
            builtin: !!role.builtin,
            immutable: !!role.immutable,
            permissions: role.permissions,
            created_at: role.created_at || now,
            updated_at: role.updated_at || now,
            updated_by: role.updated_by || null
        }));
        await getSettingsStore().update(
            { _id: ROLE_POLICY_DOC_ID },
            {
                $set: {
                    _id: ROLE_POLICY_DOC_ID,
                    roles: persisted,
                    updated_at: now,
                    updated_by: (actor && actor.username) || null
                }
            },
            { upsert: true }
        );
        invalidate();
    }

    async function createRole(payload, actor) {
        const validation = validateRolePayload(payload, { isUpdate: false });
        if (!validation.ok) {
            return { ok: false, status: 400, error: '角色配置无效', details: validation.errors };
        }
        const roles = await listRoleDefinitions();
        if (roles.some(role => role.code === validation.value.code)) {
            return { ok: false, status: 409, error: '角色代码已存在' };
        }
        const now = new Date();
        const newRole = {
            ...validation.value,
            builtin: false,
            immutable: false,
            created_at: now,
            updated_at: now,
            updated_by: (actor && actor.username) || null
        };
        roles.push(newRole);
        await persistRoleDefinitions(roles, actor);
        return { ok: true, status: 201, role: { ...clone(newRole), user_count: 0 } };
    }

    async function updateRole(code, payload, actor) {
        const normalized = String(code || '').trim();
        const roles = await listRoleDefinitions();
        const index = roles.findIndex(role => role.code === normalized);
        if (index === -1) {
            return { ok: false, status: 404, error: '角色不存在' };
        }
        const existing = roles[index];
        if (existing.immutable) {
            return { ok: false, status: 403, error: '内置管理员角色不可修改' };
        }
        const validation = validateRolePayload(payload, { isUpdate: true, existing });
        if (!validation.ok) {
            return { ok: false, status: 400, error: '角色配置无效', details: validation.errors };
        }
        const updated = {
            ...existing,
            name: validation.value.name,
            tier: validation.value.tier,
            permissions: validation.value.permissions,
            updated_at: new Date(),
            updated_by: (actor && actor.username) || null
        };
        roles[index] = updated;
        await persistRoleDefinitions(roles, actor);
        return {
            ok: true,
            status: 200,
            role: { ...clone(updated), user_count: await countUsersWithRole(updated.code) },
            previous: existing
        };
    }

    async function deleteRole(code, actor) {
        const normalized = String(code || '').trim();
        const roles = await listRoleDefinitions();
        const index = roles.findIndex(role => role.code === normalized);
        if (index === -1) {
            return { ok: false, status: 404, error: '角色不存在' };
        }
        const existing = roles[index];
        if (existing.immutable || existing.builtin) {
            return { ok: false, status: 403, error: '内置角色不可删除' };
        }
        const userCount = await countUsersWithRole(existing.code);
        if (userCount > 0) {
            return {
                ok: false,
                status: 409,
                error: `该角色仍有 ${userCount} 个用户，无法删除`,
                user_count: userCount
            };
        }
        roles.splice(index, 1);
        await persistRoleDefinitions(roles, actor);
        return { ok: true, status: 200, deleted: existing };
    }

    async function resolveUserRole(user) {
        const roleCode = effectiveRole(user);
        if (!roleCode) {
            return { code: '', name: '', tier: null, builtin: false, immutable: false, permissions: null };
        }
        // 直接返回缓存中的只读定义，避免每个请求（含 /uploads 静态鉴权）做一次深拷贝。
        // 调用方只读取，不得修改该对象。
        const map = await loadRoleMap();
        const cachedRole = map.get(roleCode);
        if (cachedRole) return cachedRole;
        // 未知角色一律按无权限处理（fail closed），避免残留角色代码提权。
        return {
            code: roleCode,
            name: roleCode,
            tier: null,
            builtin: false,
            immutable: false,
            permissions: null
        };
    }

    async function resolveUserPermissions(user) {
        if (user && isPlainObject(user.permissions)) {
            return user.permissions;
        }
        const role = await resolveUserRole(user);
        return role.permissions;
    }

    async function checkPointWrite({ user, mode, operation, body, existingPoint, defaultRegion }) {
        const permissions = await resolveUserPermissions(user);
        const actorRole = (user && user.role) || '';
        const result = evaluatePointWrite({
            permissions,
            mode,
            operation,
            body,
            existingPoint,
            actorRole,
            defaultRegion
        });
        if (!result.allowed || !body || body.region === undefined || actorRole === 'admin') {
            return result;
        }
        // Even when explicitly delegated, a regional user cannot create or move
        // a point outside their assigned region (or into a non-existent label).
        const { REGION_OPTIONS, canUserAccessPointRegion } = require('./region-access');
        const requested = typeof body.region === 'string' ? body.region.trim() : '';
        if (!REGION_OPTIONS.includes(requested) || !canUserAccessPointRegion(user, requested)) {
            return {
                allowed: false, denied_fields: ['region'], code: 'ROLE_REGION_DENIED',
                error: '权限不足：地域不在当前用户授权范围内'
            };
        }
        return result;
    }

    async function checkMediaStage({ user, mode, action, stage }) {
        const permissions = await resolveUserPermissions(user);
        return evaluateMediaStage({ permissions, mode, action, stage });
    }

    async function checkPointDelete({ user, mode }) {
        const permissions = await resolveUserPermissions(user);
        return evaluatePointDelete({ permissions, mode });
    }

    async function checkModeRead({ user, mode }) {
        const permissions = await resolveUserPermissions(user);
        return evaluateModeRead({ permissions, mode });
    }

    async function checkModeWrite({ user, mode }) {
        const permissions = await resolveUserPermissions(user);
        return evaluateModeWrite({ permissions, mode });
    }

    return {
        ROLE_POLICY_DOC_ID,
        invalidate,
        loadRoleMap,
        listRoleDefinitions,
        listRolesWithCounts,
        getRoleDefinition,
        countUsersWithRole,
        createRole,
        updateRole,
        deleteRole,
        resolveUserRole,
        resolveUserPermissions,
        checkPointWrite,
        checkMediaStage,
        checkPointDelete,
        checkModeRead,
        checkModeWrite
    };
}

// Default singleton backed by the live NeDB settings collection.
const defaultPolicy = createRolePolicy();

module.exports = {
    ROLE_POLICY_DOC_ID,
    MODES,
    MODE_LABELS,
    MEDIA_STAGES,
    MEDIA_STAGE_LABELS,
    TIERS,
    TIER_LEVELS,
    PERMISSION_MODE_KEYS,
    FIELD_DEFINITIONS,
    POINT_FIELD_KEYS,
    ALL_CREATE_FIELDS,
    ALL_UPDATE_FIELDS,
    ROLE_CODE_PATTERN,
    buildBuiltinRoles,
    getPermissionCatalog,
    getFieldDefinition,
    validatePermissionSet,
    validateRolePayload,
    collectProvidedPointFields,
    canonicalValue,
    valuesEqual,
    evaluatePointWrite,
    evaluateMediaStage,
    evaluatePointDelete,
    evaluateModeRead,
    evaluateModeWrite,
    tierLevel,
    getRequiredTierLevel,
    tierSatisfies,
    createRolePolicy,
    // singleton API
    invalidate: (...args) => defaultPolicy.invalidate(...args),
    listRoleDefinitions: (...args) => defaultPolicy.listRoleDefinitions(...args),
    listRolesWithCounts: (...args) => defaultPolicy.listRolesWithCounts(...args),
    getRoleDefinition: (...args) => defaultPolicy.getRoleDefinition(...args),
    countUsersWithRole: (...args) => defaultPolicy.countUsersWithRole(...args),
    createRole: (...args) => defaultPolicy.createRole(...args),
    updateRole: (...args) => defaultPolicy.updateRole(...args),
    deleteRole: (...args) => defaultPolicy.deleteRole(...args),
    resolveUserRole: (...args) => defaultPolicy.resolveUserRole(...args),
    resolveUserPermissions: (...args) => defaultPolicy.resolveUserPermissions(...args),
    checkPointWrite: (...args) => defaultPolicy.checkPointWrite(...args),
    checkMediaStage: (...args) => defaultPolicy.checkMediaStage(...args),
    checkPointDelete: (...args) => defaultPolicy.checkPointDelete(...args),
    checkModeRead: (...args) => defaultPolicy.checkModeRead(...args),
    checkModeWrite: (...args) => defaultPolicy.checkModeWrite(...args)
};
