const path = require('path');

const RECYCLE_ITEM_TYPES = Object.freeze({
    POINT: 'point',
    MEDIA: 'media'
});

const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'avi', 'mkv']);

function normalizeDeletedBy(user = {}) {
    return {
        id: String(user.id || user._id || ''),
        username: String(user.username || '')
    };
}

function buildPointRecycleEntry(point, pointMedia, deletedBy, deletedAt = new Date()) {
    if (!point || !point._id) {
        throw new Error('Point snapshot is required');
    }

    return {
        item_type: RECYCLE_ITEM_TYPES.POINT,
        point: { ...point },
        point_media: (pointMedia || []).map(media => ({ ...media })),
        deleted_by: normalizeDeletedBy(deletedBy),
        deleted_at: deletedAt
    };
}

function buildMediaRecycleEntry(media, point, deletedBy, deletedAt = new Date()) {
    if (!media || !media._id) {
        throw new Error('Media snapshot is required');
    }

    return {
        item_type: RECYCLE_ITEM_TYPES.MEDIA,
        media: { ...media },
        point: point ? {
            _id: point._id,
            name: point.name || '',
            ...(point.region && { region: point.region })
        } : null,
        deleted_by: normalizeDeletedBy(deletedBy),
        deleted_at: deletedAt
    };
}

function getRecycleItemMedia(item) {
    if (!item) return [];
    if (item.item_type === RECYCLE_ITEM_TYPES.POINT) {
        return Array.isArray(item.point_media) ? item.point_media : [];
    }
    return item.item_type === RECYCLE_ITEM_TYPES.MEDIA && item.media ? [item.media] : [];
}

function getRecycleItemFilenames(item) {
    return Array.from(new Set(
        getRecycleItemMedia(item)
            .map(media => String((media && media.filename) || '').trim())
            .filter(Boolean)
    ));
}

function isVideoFilename(filename) {
    return VIDEO_EXTENSIONS.has(path.extname(String(filename || '')).slice(1).toLowerCase());
}

function serializeRecycleItem(item) {
    const point = item && item.point ? item.point : {};
    const mediaItems = getRecycleItemMedia(item);
    const media = item && item.item_type === RECYCLE_ITEM_TYPES.MEDIA
        ? item.media || {}
        : mediaItems[0] || {};
    const filename = String(media.filename || '');

    return {
        id: item._id,
        item_type: item.item_type,
        point_id: point._id || media.point_id || '',
        point_name: point.name || '',
        filename,
        media_stage: media.stage || '',
        media_type: filename ? (isVideoFilename(filename) ? 'video' : 'image') : '',
        media_url: filename ? `/uploads/${encodeURIComponent(filename)}` : '',
        media_count: mediaItems.length,
        deleted_by_id: item.deleted_by && item.deleted_by.id ? item.deleted_by.id : '',
        deleted_by_username: item.deleted_by && item.deleted_by.username
            ? item.deleted_by.username
            : '未知用户',
        deleted_at: item.deleted_at
    };
}

function recycleItemReferencesFilename(item, filename) {
    return getRecycleItemFilenames(item).includes(filename);
}

module.exports = {
    RECYCLE_ITEM_TYPES,
    buildPointRecycleEntry,
    buildMediaRecycleEntry,
    getRecycleItemMedia,
    getRecycleItemFilenames,
    isVideoFilename,
    serializeRecycleItem,
    recycleItemReferencesFilename
};
