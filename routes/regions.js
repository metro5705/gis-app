/**
 * 区域管理 API。
 *
 * 挂载方式（父工程 server.js）：
 *   const regionRoutes = require('./routes/regions');
 *   app.use('/api/regions', regionRoutes);
 *
 * 鉴权：
 *   - GET    任意已登录用户
 *   - POST/PUT/DELETE 仅管理员
 *
 * 约定：
 *   - GET 响应：{ root: { id, name, center }, regions: [{ id, name, level, parent_id, center }] }
 *   - POST 请求体：{ name, lng, lat, level?, parent_id? }。一级无父级，显式二级必须选择一级父级。
 *   - PUT 请求体：{ name?, lng?, lat?, parent_id? }。仅二级可修改父级；不能更改层级。
 *   - 坐标也兼容 center: { lng, lat }。
 *   - 区域名称即业务引用键：users.regions / points.region / recycle-bin 中仍保存名称字符串。
 */

const express = require('express');
const regionAccess = require('../lib/region-access');
const { settingChanges } = require('../lib/settings-audit');

// 延迟加载鉴权与数据库模块：
// 1) 本路由被测试直接 require 时不会触发 db/database.js 的启动迁移写操作；
// 2) 避免与 db/database.js -> lib/region-access.js 形成加载环路。
function lazyRequireAuth(req, res, next) {
    return require('../middleware/auth').requireAuth(req, res, next);
}

function lazyRequireSuperAdmin(req, res, next) {
    return require('../middleware/auth').requireSuperAdmin(req, res, next);
}

function defaultGetDependencies() {
    return require('../db/database');
}

function describeRegion(region) {
    if (!region) return null;
    return {
        name: region.name,
        level: region.level === 1 ? '一级' : '二级',
        parent: regionAccess.getRegionById(region.parent_id)?.name || region.parent_id,
        lng: region.center.lng,
        lat: region.center.lat
    };
}

function sendRegionError(res, err) {
    if (err instanceof regionAccess.RegionError) {
        const payload = { error: err.message };
        if (err.details) payload.references = err.details;
        return res.status(err.status).json(payload);
    }
    console.error('Region API error:', err);
    return res.status(500).json({ error: '服务器错误' });
}

/**
 * 创建区域路由。
 * options:
 *   - deps: { users, points, recycleBin }（测试注入；生产延迟 require db/database）
 *   - requireAuth / requireSuperAdmin: 测试注入的鉴权中间件
 */
function createRegionsRouter(options = {}) {
    const router = express.Router();
    const requireAuth = options.requireAuth || lazyRequireAuth;
    const requireSuperAdmin = options.requireSuperAdmin || lazyRequireSuperAdmin;
    const writeAudit = options.addSettingsLog || ((...args) => require('./logs').addSettingsLog(...args));

    function auditRegion(actor, action, before, after) {
        const changes = settingChanges({ name: '地域名称', level: '层级', parent: '归属一级标签', lng: '中心经度', lat: '中心纬度' }, before, after);
        return writeAudit(actor, 'regions', changes, { action, target: (after || before).name });
    }

    function getDependencies() {
        return options.deps || defaultGetDependencies();
    }

    async function collectRegionReferences(name) {
        const db = getDependencies();
        const queries = [
            db.users && typeof db.users.count === 'function'
                ? db.users.count({ $or: [{ regions: name }, { default_region: name }] })
                : 0,
            db.points && typeof db.points.count === 'function' ? db.points.count({ region: name }) : 0,
            db.recycleBin && typeof db.recycleBin.count === 'function'
                ? db.recycleBin.count({ 'point.region': name })
                : 0,
            db.settings?.count ? db.settings.count({ _id: 'point_tags', 'tags.region': name }) : 0
        ];
        const [userCount, pointCount, recycleCount, tagCount] = await Promise.all(queries);
        return {
            users: Number(userCount || 0),
            points: Number(pointCount || 0),
            recycle_bin: Number(recycleCount || 0),
            ...(tagCount && { point_tags: tagCount })
        };
    }

    // PUT/DELETE 的 :id 既接受区域 id，也接受区域名称（便于只拿到 name 的客户端）。
    async function resolveRegionId(rawIdentifier) {
        await regionAccess.initializeRegions();
        const text = String(rawIdentifier || '').trim();
        const byId = regionAccess.getRegionById(text);
        if (byId) return byId.id;
        const byName = regionAccess.getRegionByName(text);
        return byName ? byName.id : null;
    }

    // 已登录用户读取区域树（用于 Web / 移动端筛选与地图中心点）
    router.get('/', requireAuth, async (req, res) => {
        try {
            await regionAccess.initializeRegions();
            res.json(regionAccess.getRegionConfig());
        } catch (err) {
            sendRegionError(res, err);
        }
    });

    // 管理员新增区域
    router.post('/', requireSuperAdmin, async (req, res) => {
        try {
            const region = await regionAccess.createRegion(req.body || {});
            await auditRegion(req.user, 'create', null, describeRegion(region));
            res.status(201).json({ success: true, region });
        } catch (err) {
            sendRegionError(res, err);
        }
    });

    // 管理员修改区域（名称 / 坐标 / 父区域）
    router.put('/:id', requireSuperAdmin, async (req, res) => {
        try {
            const regionId = await resolveRegionId(req.params.id);
            if (!regionId) {
                return res.status(404).json({ error: '区域不存在' });
            }
            const before = describeRegion(regionAccess.getRegionById(regionId));
            const region = await regionAccess.updateRegion(regionId, req.body || {}, {
                checkReferences: collectRegionReferences
            });
            await auditRegion(req.user, 'update', before, describeRegion(region));
            res.json({ success: true, region });
        } catch (err) {
            sendRegionError(res, err);
        }
    });

    // 管理员删除区域（根节点、带子节点、被用户/点位/回收站引用时拒绝）
    router.delete('/:id', requireSuperAdmin, async (req, res) => {
        try {
            const regionId = await resolveRegionId(req.params.id);
            if (!regionId) {
                return res.status(404).json({ error: '区域不存在' });
            }
            const deleted = await regionAccess.deleteRegion(regionId, {
                checkReferences: collectRegionReferences
            });
            await auditRegion(req.user, 'delete', describeRegion(deleted), null);
            res.json({ success: true, deleted });
        } catch (err) {
            sendRegionError(res, err);
        }
    });

    return router;
}

const router = createRegionsRouter();

module.exports = router;
module.exports.createRegionsRouter = createRegionsRouter;
module.exports.initializeRegions = regionAccess.initializeRegions;
