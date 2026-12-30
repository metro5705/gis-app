const express = require('express');
const multer = require('multer');
const { requireAuth, requireStaticAuth } = require('../middleware/auth');
const { users } = require('../db/database');
const { isSuperAdmin } = require('../lib/admin-access');
const { MAX_PHOTO_BYTES, UUID, captureFields, isJpeg } = require('../lib/watermark-input');
const { createWatermarkStorage } = require('../lib/watermark-storage');
const { choosePoint, summarizePoints } = require('../lib/watermark-points');

const parsePhoto = multer({
    // Busboy signals its size limit at equality; exactly 10 MiB is allowed.
    limits: { fileSize: MAX_PHOTO_BYTES + 1, files: 1, fields: 5, fieldSize: 512, fieldNameSize: 32 }
}).single('photo');

function notFound(res) {
    return res.status(404).json({ error: '水印点位或照片不存在' });
}

function requireReadyAccount(req, res, next) {
    if (req.user.must_change_password) return res.status(403).json({ error: '请先修改密码' });
    next();
}

function requireNativeCapture(req, res, next) {
    // These headers block normal browser requests; they do not attest to a device or photo.
    if (req.get('X-GIS-Native-Capture') !== '1' || req.get('Origin') !== undefined ||
        Object.keys(req.headers).some(name => name.startsWith('sec-fetch-')) ||
        /^Mozilla\//i.test(req.get('User-Agent') || '')) {
        return res.status(403).json({ error: '仅支持原生 App 上传水印照片' });
    }
    if (!req.is('multipart/form-data')) return res.status(400).json({ error: '需要 multipart/form-data' });
    next();
}

function photoResponse(photo) {
    const { _id: id, point_id, note, lng, lat, time_ms } = photo;
    return { id, point_id, note, lng, lat, captured_at: new Date(time_ms).toISOString(), url: `/api/watermarks/photos/${id}/file` };
}

function visibleTo(user) {
    return isSuperAdmin(user) ? {} : { owner_id: user.id };
}

function livePhotos(user) {
    return { ...visibleTo(user), deleted: false };
}

async function ownerNames(ids) {
    if (!ids.length) return new Map();
    const accounts = await users.find({ _id: { $in: ids } }).project({ username: 1 });
    return new Map(accounts.map(user => [user._id, user.username]));
}

// A cursor uses the sort keys themselves, so deleting the preceding photo does
// not invalidate pagination. Bind it to its point, not an arbitrary offset.
function pageCursor(photo) {
    return Buffer.from(`${photo.point_id}:${photo.time_ms}:${photo._id}`).toString('base64url');
}

function readCursor(value, pointId) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) return null;
    const text = Buffer.from(value, 'base64url').toString('ascii');
    const [point, timestamp, id, trailing] = text.split(':');
    if (point !== pointId || !/^-?\d{1,15}$/.test(timestamp) || !UUID.test(id) || trailing !== undefined) return null;
    return { time_ms: Number(timestamp), _id: id };
}

function asyncRoute(handler) {
    return (req, res, next) => handler(req, res, next).catch(next);
}

function createWatermarkRouter(options) {
    const router = express.Router();
    const storage = createWatermarkStorage(options);
    let activeUploads = 0;
    router.use((req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        next();
    });

    router.get('/photos/:id/file', (req, res, next) => req.user ? next() : requireStaticAuth(req, res, next),
        requireReadyAccount, asyncRoute(async (req, res, next) => {
            if (!UUID.test(req.params.id)) return notFound(res);
            const db = await storage.database();
            const photo = await db.findOne({ ...livePhotos(req.user), _id: req.params.id });
            if (!photo) return notFound(res);
            res.type('image/jpeg').set('X-Content-Type-Options', 'nosniff');
            res.sendFile(storage.filePath(photo._id), { cacheControl: false, lastModified: false, etag: false, acceptRanges: false }, err => {
                if (!err) return;
                if (err.code === 'ENOENT' && !res.headersSent) {
                    res.removeHeader('Content-Type');
                    return notFound(res);
                }
                next(err);
            });
        }));

    router.use(requireAuth, requireReadyAccount);

    router.get('/points', asyncRoute(async (req, res) => {
        const ownerId = req.query.owner_id;
        const scope = livePhotos(req.user);
        if (ownerId !== undefined) {
            if (typeof ownerId !== 'string' || !ownerId || ownerId.length > 128) {
                return res.status(400).json({ error: '拍摄者筛选无效' });
            }
            if (isSuperAdmin(req.user)) {
                scope.owner_id = ownerId;
            } else if (ownerId !== scope.owner_id) {
                // Preserve the empty result for a foreign owner without consulting their records.
                return res.json({ points: [] });
            }
        }
        const db = await storage.database();
        const points = summarizePoints(await db.find(scope));
        const names = await ownerNames([...new Set(points.map(point => point.owner_id))]);
        points.sort((a, b) => b.latest - a.latest || a.id.localeCompare(b.id));
        res.json({ points: points.map(({ first, latest, ...point }) => ({
            ...point, username: names.get(point.owner_id) || point.username, latest_at: new Date(latest).toISOString()
        })) });
    }));

    router.get('/owners', asyncRoute(async (req, res) => {
        // Older clients load the directory before loading their own points.
        if (!isSuperAdmin(req.user)) return res.json({ owners: [] });
        const db = await storage.database();
        const photos = await db.find(livePhotos(req.user)).project({ owner_id: 1, username: 1, _id: 0 });
        const owners = new Map(photos.map(photo => [photo.owner_id, photo.username]));
        const names = await ownerNames([...owners.keys()]);
        const result = [...owners].map(([id, username]) => ({ id, username: names.get(id) || username }));
        result.sort((a, b) => a.username.localeCompare(b.username) || a.id.localeCompare(b.id));
        res.json({ owners: result });
    }));

    router.get('/points/:id/photos', asyncRoute(async (req, res) => {
        const pointId = req.params.id;
        if (!UUID.test(pointId)) return notFound(res);
        const { limit: requestedLimit = '50', before } = req.query;
        if (typeof requestedLimit !== 'string' || !/^[1-9]\d{0,2}$/.test(requestedLimit) || Number(requestedLimit) > 100) {
            return res.status(400).json({ error: 'limit 必须为 1–100 的整数' });
        }
        const limit = Number(requestedLimit);
        const scope = { ...livePhotos(req.user), point_id: pointId };
        const query = { ...scope };
        if (before !== undefined) {
            const cursor = readCursor(before, pointId);
            if (!cursor) return res.status(400).json({ error: '照片分页游标无效' });
            query.$or = [{ time_ms: { $lt: cursor.time_ms } }, { time_ms: cursor.time_ms, _id: { $lt: cursor._id } }];
        }
        const db = await storage.database();
        const photos = await db.find(query).sort({ time_ms: -1, _id: -1 }).limit(limit + 1);
        if (!photos.length && (!query.$or || !await db.findOne(scope))) return notFound(res);
        const next_cursor = photos.length > limit ? pageCursor(photos[limit - 1]) : null;
        res.json({ photos: photos.slice(0, limit).map(photoResponse), next_cursor });
    }));

    router.post('/photos', requireNativeCapture, (req, res, next) => {
        // Multer buffers only these admitted requests, not arbitrary concurrent uploads.
        if (activeUploads >= 4) return res.status(429).json({ error: '水印上传繁忙，请重试' });
        activeUploads++;
        const release = () => { activeUploads--; res.off('finish', release); res.off('close', release); };
        res.once('finish', release);
        res.once('close', release);
        parsePhoto(req, res, err => {
            if (err) return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: '需要一张不超过 10 MiB 的 JPEG 照片' });
            next();
        });
    }, asyncRoute(async (req, res) => {
        const fields = captureFields(req.body);
        if (!fields || !req.file) return res.status(400).json({ error: '水印照片或拍摄信息无效' });
        const capture_key = JSON.stringify([req.user.id, fields.capture_id]);
        const result = await storage.mutate(async db => {
            const previous = await db.findOne({ capture_key });
            if (previous) return previous.deleted ? { status: 404 } : { status: 200, photo: previous };
            if (!isJpeg(req.file)) return { status: 400 };
            const group_key = JSON.stringify([req.user.id, fields.note]);
            const candidates = await db.find({ group_key, deleted: false });
            const { capture_id, ...metadata } = fields;
            const photo = await storage.insert(db, {
                ...metadata, ...choosePoint(candidates, fields), capture_key, group_key,
                owner_id: req.user.id, username: req.user.username, deleted: false
            }, req.file.buffer);
            return { status: 201, photo };
        });
        if (result.status === 400) return res.status(400).json({ error: '照片不是有效的 JPEG' });
        if (result.status === 404) return notFound(res);
        res.status(result.status).json({ photo: photoResponse(result.photo) });
    }));

    router.delete('/photos/:id', asyncRoute(async (req, res) => {
        if (!UUID.test(req.params.id)) return notFound(res);
        const removed = await storage.mutate(async db => {
            const photo = await db.findOne({ ...visibleTo(req.user), _id: req.params.id });
            if (!photo) return false;
            await storage.remove(db, photo);
            return true;
        });
        if (!removed) return notFound(res);
        res.json({ success: true });
    }));

    router.use((err, req, res, next) => {
        if (res.headersSent) return next(err);
        console.error('Watermark API request failed:', err.code || err.name);
        res.status(500).json({ error: '水印服务暂不可用' });
    });
    return router;
}

module.exports = createWatermarkRouter;
