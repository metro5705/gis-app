'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');

const rolesRoute = read('routes', 'roles.js');
const authMiddleware = read('middleware', 'auth.js');
const pointsRoute = read('routes', 'points.js');
const usersRoute = read('routes', 'users.js');
const policyLib = read('lib', 'role-permissions.js');

test('角色管理 API：GET 登录可读，POST/PUT/DELETE 仅管理员', () => {
    assert.match(rolesRoute, /router\.get\('\/', requireAuth,/);
    assert.match(rolesRoute, /router\.post\('\/', requireRole\('admin'\),/);
    assert.match(rolesRoute, /router\.put\('\/:code', requireRole\('admin'\),/);
    assert.match(rolesRoute, /router\.delete\('\/:code', requireRole\('admin'\),/);
    assert.match(rolesRoute, /listRolesWithCounts\(\)/);
    assert.match(rolesRoute, /permission_catalog: getPermissionCatalog\(\)/);
    // 创建/修改/删除均以统一结果对象返回状态码，避免绕过保护规则
    assert.match(rolesRoute, /const result = await createRole\(req\.body, req\.user\);/);
    assert.match(rolesRoute, /const result = await updateRole\(req\.params\.code, req\.body, req\.user\);/);
    assert.match(rolesRoute, /const result = await deleteRole\(req\.params\.code, req\.user\);/);
});

test('鉴权中间件把角色权限挂到 req.user，供 /api/auth/me 与前端使用', () => {
    assert.match(authMiddleware, /resolveUserRole/);
    assert.match(authMiddleware, /tier: rolePolicy\.tier/);
    assert.match(authMiddleware, /permissions: rolePolicy\.permissions/);
    assert.match(authMiddleware, /role_name: rolePolicy\.name/);
    assert.match(authMiddleware, /is_admin: user\.role === 'admin'/);
    // requireRole 使用角色级别（tier），不再按硬编码角色名放行
    assert.match(authMiddleware, /tierSatisfies\(roles, userTier\)/);
    assert.match(authMiddleware, /await resolveUserRole\(req\.user\)/);
    assert.doesNotMatch(authMiddleware, /roles\.includes\('normal'\)/);
});

test('点位写接口全部接入角色权限校验（单条/批量/媒体/删除）', () => {
    // 单条新建
    assert.match(
        pointsRoute,
        /router\.post\('\/', requireRole\('normal', 'advanced', 'admin'\), handlePointCreateMedia, requireMutableViewMode,[\s\S]{0,900}operation: 'create'/
    );
    // 批量导入
    assert.match(
        pointsRoute,
        /router\.post\('\/batch', requireRole\('normal', 'advanced', 'admin'\), requireMutableViewMode,[\s\S]{0,1200}operation: 'create'/
    );
    // 单条修改
    assert.match(
        pointsRoute,
        /router\.put\('\/:id', requireRole\('normal', 'advanced', 'admin'\), requireMutableViewMode,[\s\S]{0,2600}operation: 'update'/
    );
    // 单条删除 / 批量删除
    assert.match(
        pointsRoute,
        /router\.delete\('\/:id', requireRole\('normal', 'advanced', 'admin'\), requireMutableViewMode,[\s\S]{0,1600}checkPointDelete/
    );
    assert.match(
        pointsRoute,
        /router\.delete\('\/batch', requireRole\('normal', 'advanced', 'admin'\), requireMutableViewMode,[\s\S]{0,900}checkPointDelete/
    );
    // 批量状态与批次迁移
    assert.match(
        pointsRoute,
        /router\.put\('\/batch\/status', requireRole\('admin'\)[\s\S]{0,2600}const statusPolicy = await checkPointWrite/
    );
    assert.match(
        pointsRoute,
        /router\.put\('\/batch\/migrate', requireRole\('admin'\)[\s\S]{0,900}const migratePolicy = await checkPointWrite/
    );
});

test('媒体上传/删除按阶段校验，且拒绝时清理 multer 已落盘文件', () => {
    assert.match(pointsRoute, /async function requireMediaMutationPermission/);
    assert.match(pointsRoute, /action: 'upload_media'/);
    assert.match(pointsRoute, /action: 'delete_media'/);
    assert.match(pointsRoute, /cleanupUploadedFile\(req\)/);
    // 拒绝路径必须清理已落盘的临时文件
    assert.match(
        pointsRoute,
        /function cleanupUploadedFile\(req\) \{[\s\S]{0,220}fs\.unlinkSync\(req\.file\.path\);/
    );
    // 上传路由仍然在 multer 之后做权限判断（读取真实 stage）
    assert.match(
        pointsRoute,
        /router\.post\('\/:id\/images', requireRole\('normal', 'advanced', 'admin'\), handleSingleMediaUpload, requireMediaMutationPermission,/
    );
    // 内置和自定义角色均以当前矩阵为准，默认矩阵保留历史行为。
    assert.doesNotMatch(pointsRoute, /BUILTIN_ROLE_CODES\.has\(req\.user && req\.user\.role\)/);
});

test('验收模式写入门槛由可配置权限决定，同时保留管理员直通', () => {
    assert.match(pointsRoute, /async function requireMutableViewMode\(req, res, next\)/);
    assert.match(
        pointsRoute,
        /if \(await checkModeWrite\(\{ user: req\.user, mode: viewMode \}\)\)/
    );
    assert.match(pointsRoute, /if \(canMutateViewMode\(req\.user, viewMode\)\)/);
});

test('读取接口也遵循 read 权限，且未知角色 fail closed', () => {
    const readChecks = (pointsRoute.match(/checkModeRead\(/g) || []).length;
    assert.ok(readChecks >= 3, `expected read checks on list/detail/export, got ${readChecks}`);
    assert.match(pointsRoute, /router\.get\('\/', requireAuth, listPoints\)/);
    assert.match(pointsRoute, /async function listPoints\(req, res\)[\s\S]{0,300}checkModeRead/);
    assert.match(pointsRoute, /router\.get\('\/:id', requireAuth,[\s\S]{0,400}checkModeRead/);
    assert.match(pointsRoute, /router\.get\('\/export', requireRole\('advanced', 'admin'\),[\s\S]{0,300}checkModeRead/);
    assert.match(policyLib, /未知角色一律按无权限处理（fail closed）/);
});

test('用户管理使用动态角色代码，不再硬编码三元组', () => {
    assert.match(usersRoute, /getRoleDefinition/);
    assert.doesNotMatch(usersRoute, /\['normal', 'advanced', 'admin'\]/);
    assert.match(usersRoute, /const roleDefinition = await getRoleDefinition\(role\);/);
    // 修改用户时也校验角色合法性，而不是静默忽略
    assert.match(usersRoute, /if \(role !== undefined && role !== null && role !== ''\) \{[\s\S]{0,240}getRoleDefinition\(role\)/);
});

test('角色策略模块导入时不加载生产数据库（测试不会写 db/*.db）', () => {
    const output = execFileSync(
        process.execPath,
        ['-e', [
            "const p = require('./lib/role-permissions');",
            "const loaded = Object.keys(require.cache).some(file => file.endsWith('/db/database.js'));",
            "console.log(loaded ? 'loaded' : 'not-loaded');",
            "console.log(typeof p.evaluatePointWrite);"
        ].join('')],
        { cwd: root }
    ).toString().trim().split('\n');
    assert.equal(output[0], 'not-loaded');
    assert.equal(output[1], 'function');
});
