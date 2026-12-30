const express = require('express');
const fs = require('fs');
const path = require('path');
const {
    points: defaultPoints,
    images: defaultImages,
    recycleBin: defaultRecycleBin
} = require('../db/database');
const { requireOperationsAdmin } = require('../middleware/auth');
const { isSuperAdmin } = require('../lib/admin-access');
const { scopeConsoleRegions, matchesConsoleRegion } = require('../lib/console-region-scope');
const { canUserAccessPointRegion } = require('../lib/region-access');
const { FIELD_DEFINITIONS, checkPointWrite, checkMediaStage } = require('../lib/role-permissions');
const {
    RECYCLE_ITEM_TYPES,
    getRecycleItemFilenames,
    getRecycleItemMedia,
    serializeRecycleItem,
    recycleItemReferencesFilename
} = require('../lib/recycle-bin');

const DEFAULT_UPLOADS_DIR = path.join(__dirname, '../public/uploads');

function safeUploadPath(uploadsDir, filename) {
    const safeName = path.basename(String(filename || ''));
    if (!safeName || safeName !== filename) return null;
    return path.join(uploadsDir, safeName);
}

function createRecycleBinRouter(options = {}) {
    const points = options.points || defaultPoints;
    const images = options.images || defaultImages;
    const recycleBin = options.recycleBin || defaultRecycleBin;
    const uploadsDir = options.uploadsDir || DEFAULT_UPLOADS_DIR;
    const fileSystem = options.fileSystem || fs;
    const router = express.Router();

    function legacyMediaPointId(item) {
        if (item.point?.region || item.item_type !== RECYCLE_ITEM_TYPES.MEDIA) return null;
        return item.media?.point_id || item.point?._id;
    }

    async function resolveItemRegions(items) {
        const ids = [...new Set(items.map(legacyMediaPointId).filter(Boolean))];
        const regions = new Map();
        if (ids.length) {
            for (const point of await points.find({ _id: { $in: ids } })) {
                if (point.region) regions.set(point._id, point.region);
            }
            // The parent may also be in the recycle bin. Keep unresolvable
            // media unassigned rather than classifying by deleter or name.
            const missingIds = ids.filter(id => !regions.has(id));
            if (missingIds.length) {
                const snapshots = await recycleBin.find({
                    item_type: RECYCLE_ITEM_TYPES.POINT, 'point._id': { $in: missingIds }
                }).sort({ deleted_at: -1 });
                for (const { point } of snapshots) {
                    if (point.region && !regions.has(point._id)) regions.set(point._id, point.region);
                }
            }
        }
        return items.map(item => item.point?.region || regions.get(legacyMediaPointId(item)) || '');
    }

    async function canManageItems(req, items) {
        return req.consoleRegions === null || (await resolveItemRegions(items))
            .every(region => matchesConsoleRegion(req.consoleRegions, region));
    }

    function missingMediaFiles(item) {
        return getRecycleItemFilenames(item).filter(filename => {
            const filePath = safeUploadPath(uploadsDir, filename);
            return !filePath || !fileSystem.existsSync(filePath);
        });
    }

    async function removeRecycleEntry(id) {
        const removed = await recycleBin.remove({ _id: id });
        if (!removed) {
            throw new Error('Recycle item disappeared during the operation');
        }
    }

    async function canRestore(user, item) {
        if (isSuperAdmin(user)) return true;
        const restoresPoint = item.item_type === RECYCLE_ITEM_TYPES.POINT;
        const point = restoresPoint ? item.point : await points.findOne({ _id: item.media?.point_id });
        if (!point || point.region !== user.default_region || !canUserAccessPointRegion(user, point.region)) return false;
        const mode = point.visible_in_construction === false ? 'acceptance' : 'construction';
        if (restoresPoint) {
            const body = Object.fromEntries(FIELD_DEFINITIONS.filter(field => field.operations.includes('create'))
                .map(({ key }) => [key, point[key]]));
            const policy = await checkPointWrite({ user, mode, operation: 'create', body, defaultRegion: user.default_region });
            if (!policy.allowed) return false;
        }
        for (const media of getRecycleItemMedia(item)) {
            const policy = await checkMediaStage({ user, mode, action: 'upload_media', stage: media.stage || 'before' });
            if (!policy.allowed) return false;
        }
        return true;
    }

    async function restorePoint(item) {
        const pointSnapshot = item.point;
        if (!pointSnapshot || !pointSnapshot._id) {
            const error = new Error('回收站中的点位数据不完整');
            error.status = 409;
            throw error;
        }
        if (await points.findOne({ _id: pointSnapshot._id })) {
            const error = new Error('同一 ID 的点位已经存在，无法还原');
            error.status = 409;
            throw error;
        }

        const mediaSnapshots = getRecycleItemMedia(item);
        for (const media of mediaSnapshots) {
            if (media && media._id && await images.findOne({ _id: media._id })) {
                const error = new Error('点位中的媒体 ID 已经存在，无法还原');
                error.status = 409;
                throw error;
            }
        }

        const missing = missingMediaFiles(item);
        if (missing.length > 0) {
            const error = new Error(`媒体文件不存在，无法还原：${missing.join(', ')}`);
            error.status = 409;
            throw error;
        }

        const insertedMediaIds = [];
        let pointInserted = false;
        try {
            await points.insert({ ...pointSnapshot });
            pointInserted = true;
            for (const media of mediaSnapshots) {
                const restoredMedia = await images.insert({ ...media });
                insertedMediaIds.push(restoredMedia._id);
            }
            await removeRecycleEntry(item._id);
        } catch (error) {
            for (const mediaId of insertedMediaIds) {
                await images.remove({ _id: mediaId });
            }
            if (pointInserted) {
                await points.remove({ _id: pointSnapshot._id });
            }
            throw error;
        }
    }

    async function restoreMedia(item) {
        const mediaSnapshot = item.media;
        if (!mediaSnapshot || !mediaSnapshot._id || !mediaSnapshot.point_id) {
            const error = new Error('回收站中的媒体数据不完整');
            error.status = 409;
            throw error;
        }
        if (!await points.findOne({ _id: mediaSnapshot.point_id })) {
            const error = new Error('所属点位不存在，请先还原点位');
            error.status = 409;
            throw error;
        }
        if (await images.findOne({ _id: mediaSnapshot._id })) {
            const error = new Error('同一 ID 的媒体已经存在，无法还原');
            error.status = 409;
            throw error;
        }

        const missing = missingMediaFiles(item);
        if (missing.length > 0) {
            const error = new Error(`媒体文件不存在，无法还原：${missing.join(', ')}`);
            error.status = 409;
            throw error;
        }

        let inserted = false;
        try {
            await images.insert({ ...mediaSnapshot });
            inserted = true;
            await removeRecycleEntry(item._id);
        } catch (error) {
            if (inserted) {
                await images.remove({ _id: mediaSnapshot._id });
            }
            throw error;
        }
    }

    async function deleteUnreferencedFiles(item) {
        const remainingRecycleItems = await recycleBin.find({});
        for (const filename of getRecycleItemFilenames(item)) {
            if (await images.count({ filename }) > 0) continue;
            if (remainingRecycleItems.some(entry => recycleItemReferencesFilename(entry, filename))) continue;

            const filePath = safeUploadPath(uploadsDir, filename);
            if (!filePath || !fileSystem.existsSync(filePath)) continue;
            try {
                fileSystem.unlinkSync(filePath);
            } catch (error) {
                console.error(`Failed to permanently delete media file ${filename}:`, error);
            }
        }
    }

    async function permanentlyDeleteItems(items) {
        for (const item of items) {
            await removeRecycleEntry(item._id);
        }
        for (const item of items) {
            await deleteUnreferencedFiles(item);
        }
    }

    router.get('/', requireOperationsAdmin, scopeConsoleRegions, async (req, res) => {
        try {
            const requestedType = String(req.query.type || '').trim().toLowerCase();
            const search = String(req.query.q || '').trim().toLowerCase();
            const query = Object.values(RECYCLE_ITEM_TYPES).includes(requestedType)
                ? { item_type: requestedType }
                : {};
            const entries = await recycleBin.find(query).sort({ deleted_at: -1 });
            const regions = await resolveItemRegions(entries);
            let items = entries.flatMap((entry, i) => {
                const region = regions[i];
                if (!matchesConsoleRegion(req.consoleRegions, region)) return [];
                return [{ ...serializeRecycleItem(entry), ...(region && { region }) }];
            });

            // 关键字搜索：匹配点位名称 / 删除人 / 文件名
            if (search) {
                items = items.filter(item => [item.point_name, item.deleted_by_username, item.filename]
                    .some(value => String(value || '').toLowerCase().includes(search)));
            }

            res.json({ items });
        } catch (error) {
            res.status(500).json({ error: '加载回收站失败' });
        }
    });

    router.post('/:id/restore', requireOperationsAdmin, scopeConsoleRegions, async (req, res) => {
        try {
            const item = await recycleBin.findOne({ _id: req.params.id });
            if (!item) {
                return res.status(404).json({ error: '回收站项目不存在' });
            }

            if (!await canManageItems(req, [item]) || !await canRestore(req.user, item)) {
                return res.status(403).json({ error: '当前角色无权还原此项目' });
            }
            if (item.item_type === RECYCLE_ITEM_TYPES.POINT) {
                await restorePoint(item);
            } else if (item.item_type === RECYCLE_ITEM_TYPES.MEDIA) {
                await restoreMedia(item);
            } else {
                return res.status(409).json({ error: '不支持的回收站项目类型' });
            }

            res.json({ success: true });
        } catch (error) {
            res.status(error.status || 500).json({ error: error.message || '还原失败' });
        }
    });

    router.delete('/batch', requireOperationsAdmin, scopeConsoleRegions, async (req, res) => {
        const ids = Array.isArray(req.body && req.body.ids)
            ? [...new Set(req.body.ids.map(id => String(id || '').trim()).filter(Boolean))]
            : [];
        if (ids.length === 0) {
            return res.status(400).json({ error: '请选择要永久删除的回收站项目' });
        }
        if (ids.length > 200) {
            return res.status(400).json({ error: '一次最多永久删除 200 个回收站项目' });
        }

        try {
            const items = [];
            for (const id of ids) {
                const item = await recycleBin.findOne({ _id: id });
                if (!item) {
                    return res.status(404).json({ error: `回收站项目不存在：${id}` });
                }
                items.push(item);
            }

            if (!await canManageItems(req, items)) {
                return res.status(403).json({ error: '无权永久删除其他地域的项目' });
            }
            await permanentlyDeleteItems(items);
            res.json({ success: true, deleted_count: items.length });
        } catch (error) {
            res.status(500).json({ error: '批量永久删除失败' });
        }
    });

    router.delete('/:id', requireOperationsAdmin, scopeConsoleRegions, async (req, res) => {
        try {
            const item = await recycleBin.findOne({ _id: req.params.id });
            if (!item) {
                return res.status(404).json({ error: '回收站项目不存在' });
            }

            if (!await canManageItems(req, [item])) {
                return res.status(403).json({ error: '无权永久删除其他地域的项目' });
            }
            await permanentlyDeleteItems([item]);
            res.json({ success: true });
        } catch (error) {
            res.status(500).json({ error: '永久删除失败' });
        }
    });

    return router;
}

module.exports = createRecycleBinRouter();
module.exports.createRecycleBinRouter = createRecycleBinRouter;
