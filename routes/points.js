const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const Jimp = require('jimp');
const jsQR = require('jsqr');
const { points, images, users, logs, recycleBin } = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');
const { addLog, LOG_TYPES } = require('./logs');
const { normalizeViewMode } = require('../lib/acceptance-mode');
const {
    ACCEPTANCE_STATUS_ORDER,
    ACCEPTANCE_STATUS_LABELS,
    VALID_COLORS,
    VALID_URGENCY,
    normalizeAcceptanceStatus,
    getAcceptanceStatusLabel,
    normalizeColorValue,
    normalizeUrgencyValue,
    resolveUrgencyForColor,
    isCompletedColor
} = require('../lib/point-status');
const { buildPointMediaExportColumns } = require('../lib/point-export-media');
const {
    normalizeAcceptanceWorkload,
    buildAcceptanceWorkloadExportColumns
} = require('../lib/acceptance-workload');
const {
    buildPointCreateModeFields,
    buildPointUpdateModeFields,
    getPointVisibilityQuery,
    getPointConstructionFallbackFields
} = require('../lib/point-mode-record');
const { buildAcceptanceImportFields } = require('../lib/point-import');
const {
    normalizeUserRegionConfig,
    normalizePointRegion,
    canUserAccessPointRegion
} = require('../lib/region-access');
const {
    ADVANCED_DELETE_LIMITS,
    validateAdvancedDeleteOperation
} = require('../lib/advanced-delete-limits');
const {
    MAX_IMAGE_SIZE_MB,
    MAX_VIDEO_SIZE_MB,
    MEDIA_STAGE_LIMITS
} = require('../lib/mobile-config');
const { canMutateViewMode } = require('../lib/view-mode-permissions');
const {
    buildPointRecycleEntry,
    buildMediaRecycleEntry
} = require('../lib/recycle-bin');

const router = express.Router();

const MAX_IMAGE_SIZE_BYTES = MAX_IMAGE_SIZE_MB * 1024 * 1024;
const MAX_VIDEO_SIZE_BYTES = MAX_VIDEO_SIZE_MB * 1024 * 1024;
const MEDIA_STAGES = new Set(['before', 'after', 'acceptance']);
const MEDIA_STAGE_DISPLAY_LABELS = {
    before: '整改前图片/视频',
    after: '整改后图片/视频',
    acceptance: '验收图片/视频'
};
const MEDIA_STAGE_LABELS = {
    before: '整改前图片/视频',
    after: '整改后图片/视频',
    acceptance: '验收图片/视频'
};

function normalizeMediaStage(value, fallback = 'before') {
    const text = String(value || '').trim().toLowerCase();
    return MEDIA_STAGES.has(text) ? text : fallback;
}


function getRequestedViewMode(req) {
    return normalizeViewMode(
        (req.query && req.query.view_mode) || (req.body && req.body.view_mode)
    );
}

function requireMutableViewMode(req, res, next) {
    if (!canMutateViewMode(req.user, getRequestedViewMode(req))) {
        return res.status(403).json({ error: '验收模式仅管理员可以修改' });
    }
    next();
}

function normalizeAcceptanceStatusFilter(value) {
    const text = String(value || '').trim();
    if (!text) {
        return '';
    }

    const lower = text.toLowerCase();
    if (ACCEPTANCE_STATUS_ORDER.includes(lower)) {
        return lower;
    }

    const match = Object.entries(ACCEPTANCE_STATUS_LABELS).find(([, label]) => label === text);
    return match ? normalizeAcceptanceStatus(match[0]) : '';
}

function normalizePointRecord(point) {
    if (!point) {
        return null;
    }

    const modeDefaults = buildPointCreateModeFields({
        viewMode: point.visible_in_construction === false ? 'acceptance' : 'construction',
        color: point.color
    });

    return {
        ...point,
        acceptance_status: normalizeAcceptanceStatus(
            point.acceptance_status,
            modeDefaults.acceptance_status
        ),
        visible_in_acceptance: point.visible_in_acceptance ?? modeDefaults.visible_in_acceptance,
        visible_in_construction: point.visible_in_construction ?? modeDefaults.visible_in_construction,
        region: normalizePointRegion(point.region),
        acceptance_workload: normalizeAcceptanceWorkload(point.acceptance_workload || {})
    };
}

function isPointVisibleInMode(point, viewMode) {
    const visibilityQuery = getPointVisibilityQuery(viewMode);
    return Object.entries(visibilityQuery).every(([key, value]) => point[key] === value);
}

function getRequestRegionConfig(user) {
    return normalizeUserRegionConfig(user);
}

function isPointAccessibleToUser(point, user) {
    return canUserAccessPointRegion(user, point && point.region);
}

function filterPointsByUserRegion(pointList, user) {
    return (pointList || []).filter(point => isPointAccessibleToUser(point, user));
}

function resolvePointRegionForRequest(req, requestedRegion) {
    if (req.user && req.user.role === 'admin' && requestedRegion !== undefined) {
        return normalizePointRegion(requestedRegion);
    }
    return getRequestRegionConfig(req.user).default_region;
}

function getRegionFromImportedPoint(point) {
    if (!point) return undefined;
    return point.region !== undefined ? point.region : point['地域'];
}

function normalizeQueryList(value) {
    const values = Array.isArray(value) ? value : [value];
    return values
        .flatMap(item => String(item || '').split(','))
        .map(item => item.trim().toLowerCase())
        .filter(Boolean);
}

function normalizeRawQueryList(value) {
    const values = Array.isArray(value) ? value : [value];
    return values
        .flatMap(item => String(item || '').split(','))
        .map(item => item.trim())
        .filter(Boolean);
}

function hasValidDate(value) {
    if (!value) return false;
    const date = value instanceof Date ? value : new Date(value);
    return !Number.isNaN(date.getTime());
}

function normalizeCompletedAtValue(value) {
    if (!hasValidDate(value)) return null;
    return value instanceof Date ? value : new Date(value);
}

async function hydratePointCompletionDates(pointList) {
    const list = Array.isArray(pointList) ? pointList : [];
    const pendingPoints = list.filter(point => {
        const color = String((point && point.color) || '').trim().toLowerCase();
        return color === 'green' && !hasValidDate(point && point.completed_at);
    });

    if (!pendingPoints.length) {
        return list;
    }

    const pendingIds = new Set(pendingPoints.map(point => String(point._id)));
    const completionLogMap = new Map();
    const pointUpdateLogs = await logs.find({ type: LOG_TYPES.POINT_UPDATE }).sort({ created_at: -1 });

    pointUpdateLogs.forEach(log => {
        const details = log && log.details ? log.details : {};
        const pointId = String(details.point_id || '');
        if (!pendingIds.has(pointId) || completionLogMap.has(pointId)) {
            return;
        }

        const colorChange = details && details.changes && details.changes.color;
        if (!colorChange) {
            return;
        }

        const nextColor = String(colorChange.to || '').trim().toLowerCase();
        if (nextColor === 'green' && hasValidDate(log.created_at)) {
            completionLogMap.set(pointId, new Date(log.created_at));
        }
    });

    for (const point of pendingPoints) {
        const inferredCompletedAt = completionLogMap.get(String(point._id))
            || normalizeCompletedAtValue(point.created_at);
        if (!inferredCompletedAt) {
            continue;
        }
        await points.update({ _id: point._id }, { $set: { completed_at: inferredCompletedAt } });
        point.completed_at = inferredCompletedAt;
    }

    return list;
}

async function getRecentDeleteLogsForUser(userId, now = new Date()) {
    const rollingWindowStart = new Date(now.getTime() - ADVANCED_DELETE_LIMITS.rollingWindowMs);
    return logs.find({
        user_id: userId,
        type: {
            $in: [
                LOG_TYPES.POINT_DELETE,
                LOG_TYPES.POINT_BATCH_DELETE
            ]
        },
        created_at: { $gte: rollingWindowStart }
    }).sort({ created_at: -1 });
}

async function validateDeletePermissionForRequest(user, requestedDeleteCount) {
    if (!user || user.role !== 'advanced') {
        return { allowed: true };
    }

    const now = new Date();
    const recentLogs = await getRecentDeleteLogsForUser(user.id, now);
    return validateAdvancedDeleteOperation({
        role: user.role,
        requestedDeleteCount,
        recentLogs,
        now
    });
}

function hasBatchStatusValue(value) {
    return value !== undefined && value !== null && String(value).trim() !== '';
}

function buildBatchStatusUpdates(point, statusInput = {}, viewMode, now = new Date()) {
    const normalizedViewMode = normalizeViewMode(viewMode);
    const updates = {};

    if (normalizedViewMode === 'acceptance') {
        updates.acceptance_status = normalizeAcceptanceStatus(statusInput.acceptance_status, point.acceptance_status);
        Object.assign(updates, buildPointUpdateModeFields(point, updates, normalizedViewMode));
        return updates;
    }

    if (statusInput.color !== undefined) {
        updates.color = normalizeColorValue(statusInput.color, point.color);
    }

    const nextColor = updates.color !== undefined ? updates.color : point.color;
    if (statusInput.color !== undefined || statusInput.urgency !== undefined) {
        const urgencyInput = statusInput.urgency !== undefined ? statusInput.urgency : point.urgency;
        updates.urgency = resolveUrgencyForColor(nextColor, urgencyInput);
    }

    Object.assign(updates, buildPointUpdateModeFields(point, updates, normalizedViewMode));

    const previousColor = normalizeColorValue(point.color, '');
    const normalizedNextColor = normalizeColorValue(nextColor, '');
    if (!isCompletedColor(previousColor) && isCompletedColor(normalizedNextColor)) {
        updates.completed_at = now;
    } else if (isCompletedColor(previousColor) && !isCompletedColor(normalizedNextColor)) {
        updates.completed_at = null;
    }

    return updates;
}

function groupPointMediaByStage(pointImages) {
    const beforeImages = [];
    const afterImages = [];
    const acceptanceImages = [];

    (pointImages || []).forEach(image => {
        const mapped = {
            id: image._id,
            filename: image.filename,
            stage: normalizeMediaStage(image.stage)
        };

        if (mapped.stage === 'after') {
            afterImages.push(mapped);
            return;
        }

        if (mapped.stage === 'acceptance') {
            acceptanceImages.push(mapped);
            return;
        }

        beforeImages.push(mapped);
    });

    return { beforeImages, afterImages, acceptanceImages };
}

function countPointMediaByStage(pointImages, stage) {
    const normalizedStage = normalizeMediaStage(stage);
    return (pointImages || []).filter(image => normalizeMediaStage(image.stage) === normalizedStage).length;
}

function getMediaStageLimit(stage) {
    return MEDIA_STAGE_LIMITS[normalizeMediaStage(stage)] || 3;
}

// Configure multer for media upload (images and videos)
const ALLOWED_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp']);
const ALLOWED_VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'avi', 'mkv']);
const ALLOWED_MEDIA_EXTENSIONS = new Set([...ALLOWED_IMAGE_EXTENSIONS, ...ALLOWED_VIDEO_EXTENSIONS]);
// Fixed mimetype -> canonical safe extension map. Anything not listed (e.g. image/svg+xml, text/html)
// falls back to the whitelisted original extension, and is otherwise rejected.
const MEDIA_MIME_EXTENSION_MAP = {
    'image/jpeg': 'jpg',
    'image/pjpeg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'video/x-msvideo': 'avi',
    'video/avi': 'avi',
    'video/x-matroska': 'mkv'
};

function getUploadExtension(file) {
    return path.extname(String((file && file.originalname) || '').toLowerCase()).slice(1);
}

// Resolve a canonical, safe extension for a validated upload. Returns null when the type
// cannot be trusted (unknown mimetype + non-whitelisted extension, or SVG), so callers reject it.
function resolveSafeMediaExtension(file) {
    const mimetype = String((file && file.mimetype) || '').toLowerCase();
    if (mimetype === 'image/svg+xml') {
        return null;
    }
    const mappedExt = MEDIA_MIME_EXTENSION_MAP[mimetype];
    if (mappedExt) {
        return mappedExt;
    }
    const originalExt = getUploadExtension(file);
    if (ALLOWED_MEDIA_EXTENSIONS.has(originalExt)) {
        return originalExt;
    }
    return null;
}

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const uploadDir = path.join(__dirname, '../public/uploads');
        if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
        }
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        const safeExt = resolveSafeMediaExtension(file);
        if (!safeExt) {
            cb(new Error('Only image or video files are allowed'));
            return;
        }
        const uniqueName = `${Date.now()}-${Math.round(Math.random() * 1E9)}.${safeExt}`;
        cb(null, uniqueName);
    }
});

const upload = multer({
    storage,
    limits: { fileSize: MAX_VIDEO_SIZE_BYTES },
    fileFilter: (req, file, cb) => {
        const ext = getUploadExtension(file);
        const mimetype = String((file && file.mimetype) || '').toLowerCase();

        // Extension must be in the whitelist AND the mimetype prefix must match that category.
        // Both conditions are required, and image/svg+xml is rejected explicitly.
        const isImage = ALLOWED_IMAGE_EXTENSIONS.has(ext) && mimetype.startsWith('image/');
        const isVideo = ALLOWED_VIDEO_EXTENSIONS.has(ext) && mimetype.startsWith('video/');

        if (mimetype === 'image/svg+xml' || !resolveSafeMediaExtension(file) || (!isImage && !isVideo)) {
            cb(new Error('Only image or video files are allowed'));
            return;
        }

        if (isImage) {
            if (file.size && file.size > MAX_IMAGE_SIZE_BYTES) {
                cb(new Error(`Image size must be <= ${MAX_IMAGE_SIZE_MB}MB`));
            } else {
                cb(null, true);
            }
            return;
        }

        cb(null, true);
    }
});
function isVideoUploadFile(file) {
    const fileName = String((file && file.originalname) || (file && file.filename) || '').toLowerCase();
    const mimetype = String((file && file.mimetype) || '').toLowerCase();
    return /\.(mp4|webm|mov|avi|mkv)$/i.test(fileName) || mimetype.startsWith('video/');
}

function getUploadMiddlewareErrorMessage(err) {
    if (!err) return 'Upload failed';
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return `Image size must be <= ${MAX_IMAGE_SIZE_MB}MB and video size must be <= ${MAX_VIDEO_SIZE_MB}MB`;
    }
    return err && err.message ? err.message : 'Upload failed';
}
function handleSingleMediaUpload(req, res, next) {
    upload.single('image')(req, res, (err) => {
        if (!err) {
            next();
            return;
        }

        if (req.file && req.file.path && fs.existsSync(req.file.path)) {
            fs.unlinkSync(req.file.path);
        }

        res.status(400).json({ error: getUploadMiddlewareErrorMessage(err) });
    });
}

const watermarkUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_IMAGE_SIZE_BYTES },
    fileFilter: (req, file, cb) => {
        if (file && file.mimetype && file.mimetype.startsWith('image/')) {
            cb(null, true);
            return;
        }
        cb(new Error('Only image files are allowed'));
    }
});

const WATERMARK_HOSTS = ['xhey.top', 'net-cloud.xhey.top', 'static.xhey.top'];
const WATERMARK_SOURCE_ALLOWED_HOSTS = [...WATERMARK_HOSTS, 'qr61.cn'];

function isAllowedWatermarkHost(hostname, allowlist = WATERMARK_SOURCE_ALLOWED_HOSTS) {
    return allowlist.some(host => hostname === host || hostname.endsWith(`.${host}`));
}

const WATERMARK_FETCH_TIMEOUT_MS = 5000;
const WATERMARK_MAX_REDIRECTS = 5;
const WATERMARK_MAX_RESPONSE_BYTES = 1024 * 1024; // 1MB

function isPrivateIpv4(ip) {
    const parts = String(ip).split('.').map(part => Number.parseInt(part, 10));
    if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) {
        return true; // Malformed literal -> treat as unsafe.
    }
    const [a, b] = parts;
    if (a === 0) return true;                          // 0.0.0.0/8
    if (a === 10) return true;                         // 10.0.0.0/8
    if (a === 127) return true;                        // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true;           // 169.254.0.0/16 link-local
    if (a === 172 && b >= 16 && b <= 31) return true;  // 172.16.0.0/12
    if (a === 192 && b === 168) return true;           // 192.168.0.0/16
    if (a >= 224) return true;                         // 224.0.0.0/4 multicast + reserved
    return false;
}

// Reject hostnames that are literal private/reserved IPs or localhost. Non-IP hostnames
// are allowed here (their trust is enforced separately by the watermark host allowlist).
function isPrivateOrReservedHost(hostname) {
    let host = String(hostname || '').trim().toLowerCase();
    if (!host) return true;
    if (host === 'localhost' || host.endsWith('.localhost')) return true;
    if (host.startsWith('[') && host.endsWith(']')) {
        host = host.slice(1, -1);
    }
    if (host.includes(':')) {
        // IPv6 literal
        if (host === '::1' || host === '::') return true;
        const mapped = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
        if (mapped) return isPrivateIpv4(mapped[1]);
        const firstHextet = host.split(':')[0];
        if (/^f[cd][0-9a-f]{0,2}$/.test(firstHextet)) return true; // fc00::/7 unique-local
        if (/^fe[89ab][0-9a-f]?$/.test(firstHextet)) return true;  // fe80::/10 link-local
        return false;
    }
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
        return isPrivateIpv4(host);
    }
    return false;
}

// Validate a target URL for the watermark fetchers: parseable, http(s), on the allowlist,
// and not pointing at a private/reserved IP literal. Throws on failure.
function assertSafeWatermarkTarget(targetUrl, allowlist = WATERMARK_SOURCE_ALLOWED_HOSTS) {
    let parsed;
    try {
        parsed = new URL(targetUrl);
    } catch (err) {
        throw new Error('Invalid watermark URL');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Unsupported watermark protocol');
    }
    if (!isAllowedWatermarkHost(parsed.hostname, allowlist) || isPrivateOrReservedHost(parsed.hostname)) {
        throw new Error('Unsupported watermark host');
    }
    return parsed;
}

function fetchJson(jsonUrl) {
    return new Promise((resolve) => {
        let parsed;
        try {
            parsed = assertSafeWatermarkTarget(jsonUrl);
        } catch (err) {
            resolve(null);
            return;
        }
        const protocol = parsed.protocol === 'https:' ? https : http;
        const request = protocol.get(jsonUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (response) => {
            let data = '';
            let size = 0;
            let aborted = false;
            response.on('data', chunk => {
                size += chunk.length;
                if (size > WATERMARK_MAX_RESPONSE_BYTES) {
                    aborted = true;
                    request.destroy();
                    resolve(null);
                    return;
                }
                data += chunk;
            });
            response.on('end', () => {
                if (aborted) return;
                try {
                    resolve(JSON.parse(data));
                } catch (err) {
                    resolve(null);
                }
            });
        });
        request.setTimeout(WATERMARK_FETCH_TIMEOUT_MS, () => {
            request.destroy(new Error('Watermark request timed out'));
        });
        request.on('error', () => resolve(null));
    });
}

function getRedirectedUrl(inputUrl, maxRedirects = WATERMARK_MAX_REDIRECTS) {
    return new Promise((resolve, reject) => {
        // Validate every hop: allowlisted host, http(s), and not a private/reserved IP.
        let parsed;
        try {
            parsed = assertSafeWatermarkTarget(inputUrl);
        } catch (err) {
            reject(err);
            return;
        }
        const protocol = parsed.protocol === 'https:' ? https : http;

        const request = protocol.get(inputUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0' }
        }, (response) => {
            if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
                response.resume();
                if (maxRedirects <= 0) {
                    reject(new Error('Too many redirects'));
                    return;
                }

                let redirectUrl = response.headers.location;
                if (!redirectUrl.startsWith('http')) {
                    redirectUrl = `${parsed.protocol}//${parsed.host}${redirectUrl}`;
                }

                getRedirectedUrl(redirectUrl, maxRedirects - 1).then(resolve).catch(reject);
            } else {
                response.resume();
                resolve(inputUrl);
            }
        });

        request.setTimeout(WATERMARK_FETCH_TIMEOUT_MS, () => {
            request.destroy(new Error('Watermark request timed out'));
        });
        request.on('error', reject);
    });
}

function extractCoordinatePairFromText(value) {
    const numbers = String(value || '')
        .match(/-?\d+(?:\.\d+)?/g);

    if (!numbers || numbers.length < 2) {
        return null;
    }

    for (let index = 0; index < numbers.length - 1; index += 1) {
        const first = Number.parseFloat(numbers[index]);
        const second = Number.parseFloat(numbers[index + 1]);
        if (Number.isNaN(first) || Number.isNaN(second)) {
            continue;
        }

        if (Math.abs(first) <= 90 && Math.abs(second) <= 180) {
            return { lat: String(first), lon: String(second) };
        }

        if (Math.abs(first) <= 180 && Math.abs(second) <= 90) {
            return { lon: String(first), lat: String(second) };
        }
    }

    return null;
}

function pickPointNameFromWatermark(data, fallback = 'Unknown point') {
    if (!data || typeof data !== 'object') {
        return fallback;
    }

    const watermarkItems = Array.isArray(data.watermarkContent) ? data.watermarkContent : [];
    for (const item of watermarkItems) {
        const content = String(item && item.content || '').trim();
        if (!content) {
            continue;
        }

        if (!extractCoordinatePairFromText(content) && content.length <= 80) {
            return content;
        }
    }

    const baseInfo = data.baseInfo && typeof data.baseInfo === 'object' ? data.baseInfo : {};
    return String(baseInfo.location || baseInfo.address || fallback).trim() || fallback;
}

async function resolveWatermarkPayloadFromUrl(url) {
    if (!url) {
        const error = new Error('Missing watermark URL');
        error.status = 400;
        throw error;
    }

    let urlObj;
    try {
        urlObj = new URL(url);
    } catch (err) {
        const error = new Error('Invalid watermark URL');
        error.status = 400;
        throw error;
    }

    if (!isAllowedWatermarkHost(urlObj.hostname)) {
        const error = new Error('Unsupported watermark host');
        error.status = 400;
        throw error;
    }

    let lon = urlObj.searchParams.get('lon');
    let lat = urlObj.searchParams.get('lat');
    let jsonFileName = urlObj.searchParams.get('name');
    let pointName = 'Unknown point';

    const sourceNeedsResolve = !isAllowedWatermarkHost(urlObj.hostname, WATERMARK_HOSTS);
    if (sourceNeedsResolve || !lon || !lat) {
        try {
            const finalUrl = await getRedirectedUrl(url);
            const finalUrlObj = new URL(finalUrl);
            if (!isAllowedWatermarkHost(finalUrlObj.hostname, WATERMARK_HOSTS)) {
                const error = new Error('Unsupported redirected watermark host');
                error.status = 400;
                throw error;
            }

            lon = lon || finalUrlObj.searchParams.get('lon');
            lat = lat || finalUrlObj.searchParams.get('lat');
            jsonFileName = jsonFileName || finalUrlObj.searchParams.get('name');
        } catch (err) {
            if (err && err.status) {
                throw err;
            }
        }
    }

    if (jsonFileName) {
        const jsonUrl = `https://net-cloud.xhey.top/shareQRcode/photos/${jsonFileName}`;
        const jsonData = await fetchJson(jsonUrl);
        if (jsonData && jsonData.data) {
            const data = jsonData.data;
            const watermarkItems = Array.isArray(data.watermarkContent) ? data.watermarkContent : [];

            for (const item of watermarkItems) {
                if (lon && lat) {
                    break;
                }

                const pair = extractCoordinatePairFromText(item && item.content);
                if (pair) {
                    lat = lat || pair.lat;
                    lon = lon || pair.lon;
                }
            }

            pointName = pickPointNameFromWatermark(data, pointName);
        }
    }

    if (!lon || !lat) {
        const error = new Error('Failed to resolve coordinates from watermark URL');
        error.status = 400;
        throw error;
    }

    return {
        success: true,
        lng: Number.parseFloat(lon),
        lat: Number.parseFloat(lat),
        name: pointName
    };
}
function getImageDataFromJimp(image) {
    return {
        data: new Uint8ClampedArray(image.bitmap.data),
        width: image.bitmap.width,
        height: image.bitmap.height
    };
}

function tryDecodeQr(image) {
    const { data, width, height } = getImageDataFromJimp(image);
    const result = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' });
    return result && result.data ? result.data : '';
}

function preprocessQrVariant(image, variant) {
    const working = image.clone();

    if (variant.normalize) {
        working.normalize();
    }
    if (variant.greyscale) {
        working.greyscale();
    }
    if (typeof variant.contrast === 'number') {
        working.contrast(variant.contrast);
    }
    if (typeof variant.brightness === 'number') {
        working.brightness(variant.brightness);
    }
    if (typeof variant.posterize === 'number') {
        working.posterize(variant.posterize);
    }
    if (typeof variant.blur === 'number') {
        working.blur(variant.blur);
    }
    if (typeof variant.threshold === 'number') {
        working.threshold({ max: variant.threshold });
    }
    if (variant.invert) {
        working.invert();
    }
    if (variant.rotate) {
        working.rotate(variant.rotate, false);
    }

    return working;
}

function cropQrRegion(image, region) {
    const width = image.bitmap.width;
    const height = image.bitmap.height;
    const cropX = Math.max(0, Math.floor(width * region.x));
    const cropY = Math.max(0, Math.floor(height * region.y));
    const cropWidth = Math.max(1, Math.min(width - cropX, Math.floor(width * region.width)));
    const cropHeight = Math.max(1, Math.min(height - cropY, Math.floor(height * region.height)));
    return image.clone().crop(cropX, cropY, cropWidth, cropHeight);
}

function resizeQrImage(image, targetLongEdge) {
    if (!targetLongEdge) {
        return image.clone();
    }

    const width = image.bitmap.width;
    const height = image.bitmap.height;
    const longEdge = Math.max(width, height);
    if (longEdge <= targetLongEdge) {
        return image.clone();
    }

    if (width >= height) {
        return image.clone().resize(targetLongEdge, Jimp.AUTO, Jimp.RESIZE_BICUBIC);
    }

    return image.clone().resize(Jimp.AUTO, targetLongEdge, Jimp.RESIZE_BICUBIC);
}

const WATERMARK_DECODE_MAX_SOURCE_LONG_EDGE = 2000;
const WATERMARK_DECODE_MAX_ATTEMPTS = 120;

async function decodeWatermarkUrlFromImageBuffer(buffer) {
    let baseImage = await Jimp.read(buffer);

    // Bound the working resolution first so a huge upload cannot inflate every
    // downstream crop/resize/decode into an expensive operation.
    const sourceLongEdge = Math.max(baseImage.bitmap.width, baseImage.bitmap.height);
    if (sourceLongEdge > WATERMARK_DECODE_MAX_SOURCE_LONG_EDGE) {
        baseImage = resizeQrImage(baseImage, WATERMARK_DECODE_MAX_SOURCE_LONG_EDGE);
    }

    const scaleTargets = [null, 1400, 1000];
    const regions = [
        { x: 0, y: 0, width: 1, height: 1 },
        { x: 0.52, y: 0, width: 0.48, height: 0.48 },
        { x: 0.60, y: 0.04, width: 0.34, height: 0.34 },
        { x: 0.66, y: 0.06, width: 0.26, height: 0.26 }
    ];
    const variants = [
        {},
        { normalize: true, greyscale: true, contrast: 0.4 },
        { normalize: true, greyscale: true, contrast: 0.8, posterize: 2 },
        { normalize: true, greyscale: true, threshold: 200 },
        { normalize: true, greyscale: true, threshold: 160 },
        { normalize: true, greyscale: true, brightness: 0.1, contrast: 0.7 },
        { normalize: true, greyscale: true, contrast: 0.5, invert: true },
        { normalize: true, greyscale: true, blur: 1, contrast: 0.7 }
    ];

    let attempts = 0;
    for (const region of regions) {
        const cropped = cropQrRegion(baseImage, region);
        for (const targetLongEdge of scaleTargets) {
            const resized = resizeQrImage(cropped, targetLongEdge);
            for (const variant of variants) {
                if (attempts >= WATERMARK_DECODE_MAX_ATTEMPTS) {
                    return '';
                }
                attempts += 1;
                const decoded = tryDecodeQr(preprocessQrVariant(resized, variant));
                if (decoded) {
                    return decoded;
                }
            }
        }
    }

    return '';
}

// Get all points for the authenticated user's regions
router.get('/', requireAuth, async (req, res) => {
    try {
        const viewMode = getRequestedViewMode(req);
        const colorFilters = viewMode === 'acceptance'
            ? normalizeRawQueryList(req.query.color)
                .map(value => normalizeAcceptanceStatusFilter(value))
                .filter(Boolean)
            : normalizeQueryList(req.query.color)
                .map(value => normalizeColorValue(value, ''))
                .filter(Boolean);
        const urgencyFilters = viewMode === 'construction'
            ? normalizeQueryList(req.query.urgency)
                .map(value => normalizeUrgencyValue(value, ''))
                .filter(Boolean)
            : [];

        let allPoints = await points.find({}).sort({ created_at: -1 });
        await hydratePointCompletionDates(allPoints);
        allPoints = allPoints
            .map(point => normalizePointRecord(point))
            .filter(point => isPointAccessibleToUser(point, req.user))
            .filter(point => isPointVisibleInMode(point, viewMode));
        if (colorFilters.length > 0) {
            allPoints = allPoints.filter(point => (
                viewMode === 'acceptance'
                    ? colorFilters.includes(point.acceptance_status)
                    : colorFilters.includes(normalizeColorValue(point.color, ''))
            ));
        }
        if (urgencyFilters.length > 0) {
            allPoints = allPoints.filter(point => urgencyFilters.includes(resolveUrgencyForColor(point.color, point.urgency, '')));
        }

        // Get image counts and creator names
        const result = await Promise.all(allPoints.map(async (p) => {
            const imageCount = await images.count({ point_id: p._id });
            const creator = await users.findOne({ _id: p.creator_id });
            return {
                id: p._id,
                name: p.name,
                color: p.color,
                urgency: resolveUrgencyForColor(p.color, p.urgency),
                lng: p.lng,
                lat: p.lat,
                reporter: p.reporter || '',
                remark: p.remark || '',
                acceptance_status: p.acceptance_status,
                visible_in_acceptance: p.visible_in_acceptance,
                visible_in_construction: p.visible_in_construction,
                region: p.region,
                creator_id: p.creator_id,
                creator_name: creator ? creator.username : 'Unknown user',
                created_at: p.created_at,
                completed_at: normalizeCompletedAtValue(p.completed_at),
                image_count: imageCount
            };
        }));

        res.json(result);
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Parse watermark photo URL to extract coordinates and name
router.post('/parse-watermark-url', requireAuth, async (req, res) => {
    try {
        const result = await resolveWatermarkPayloadFromUrl(req.body && req.body.url);
        res.json(result);
    } catch (err) {
        console.error('Parse watermark URL error:', err);
        const status = err.status || 500;
        // 仅对客户端输入校验类错误（4xx）返回具体信息，服务端错误（5xx）不泄露详情
        const message = status < 500
            ? (err.message || '水印 URL 解析失败')
            : '水印 URL 解析失败';
        res.status(status).json({ error: message });
    }
});

// Parse watermark photo file and extract coordinates and name
router.post('/parse-watermark-image', requireAuth, watermarkUpload.single('image'), async (req, res) => {
    try {
        if (!req.file || !req.file.buffer) {
            return res.status(400).json({ error: 'Missing watermark image file' });
        }

        const url = await decodeWatermarkUrlFromImageBuffer(req.file.buffer);
        if (!url) {
            return res.status(400).json({ error: 'Unable to decode a watermark QR code from the image' });
        }

        const result = await resolveWatermarkPayloadFromUrl(url);
        res.json(result);
    } catch (err) {
        console.error('Parse watermark image error:', err);
        const status = err.status || 500;
        const message = status < 500
            ? (err.message || '水印图片解析失败')
            : '水印图片解析失败';
        res.status(status).json({ error: message });
    }
});

// Export points (advanced user and above)
router.get('/export', requireRole('advanced', 'admin'), async (req, res) => {
    try {
        const viewMode = getRequestedViewMode(req);
        const selectedIds = normalizeRawQueryList(req.query.id);
        const query = selectedIds.length > 0 ? { _id: { $in: selectedIds } } : {};
        let exportPoints = await points.find(query).sort({ created_at: -1 });
        await hydratePointCompletionDates(exportPoints);
        exportPoints = exportPoints
            .map(point => normalizePointRecord(point))
            .filter(point => isPointAccessibleToUser(point, req.user))
            .filter(point => isPointVisibleInMode(point, viewMode));
        const pointIds = exportPoints.map(point => point._id);
        const pointMedia = pointIds.length > 0
            ? await images.find({ point_id: { $in: pointIds } }).sort({ created_at: 1 })
            : [];
        const mediaByPointId = pointMedia.reduce((acc, media) => {
            const pointId = String(media.point_id || '');
            if (!pointId) return acc;
            if (!acc[pointId]) acc[pointId] = [];
            acc[pointId].push(media);
            return acc;
        }, {});
        const exportData = exportPoints.map(point => {
            const mediaColumns = buildPointMediaExportColumns(
                mediaByPointId[String(point._id)] || [],
                { includeAcceptance: viewMode === 'acceptance' }
            );

            if (viewMode === 'acceptance') {
                return {
                    name: point.name,
                    progress: getAcceptanceStatusLabel(point.acceptance_status),
                    lng: point.lng,
                    lat: point.lat,
                    reporter: point.reporter || '',
                    remark: point.remark || '',
                    completed_at: normalizeCompletedAtValue(point.completed_at),
                    ...mediaColumns,
                    ...buildAcceptanceWorkloadExportColumns(point.acceptance_workload || {})
                };
            }

            return {
                name: point.name,
                color: point.color,
                urgency: resolveUrgencyForColor(point.color, point.urgency),
                lng: point.lng,
                lat: point.lat,
                reporter: point.reporter || '',
                remark: point.remark || '',
                created_at: point.created_at || null,
                completed_at: normalizeCompletedAtValue(point.completed_at),
                ...mediaColumns
            };
        });

        // Set headers for file download
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Content-Disposition', `attachment; filename=points_export_${Date.now()}.json`);
        res.json(exportData);
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Get point by ID with images
router.get('/:id', requireAuth, async (req, res) => {
    try {
        const { id } = req.params;

        const storedPoint = await points.findOne({ _id: id });
        if (!storedPoint) {
            return res.status(404).json({ error: 'Point not found' });
        }

        await hydratePointCompletionDates([storedPoint]);
        const point = normalizePointRecord(storedPoint);
        if (!isPointAccessibleToUser(point, req.user)) {
            return res.status(404).json({ error: 'Point not found' });
        }

        const creator = await users.findOne({ _id: point.creator_id });
        const pointImages = await images.find({ point_id: id }).sort({ created_at: 1 });
        const { beforeImages, afterImages, acceptanceImages } = groupPointMediaByStage(pointImages);

        res.json({
            id: point._id,
            name: point.name,
            color: point.color,
            urgency: resolveUrgencyForColor(point.color, point.urgency),
            lng: point.lng,
            lat: point.lat,
            reporter: point.reporter || '',
            remark: point.remark || '',
            acceptance_status: point.acceptance_status,
            visible_in_acceptance: point.visible_in_acceptance,
            visible_in_construction: point.visible_in_construction,
            region: point.region,
            acceptance_workload: point.acceptance_workload,
            creator_id: point.creator_id,
            creator_name: creator ? creator.username : 'Unknown user',
            created_at: point.created_at,
            completed_at: normalizeCompletedAtValue(point.completed_at),
            images: beforeImages,
            before_images: beforeImages,
            after_images: afterImages,
            acceptance_images: acceptanceImages
        });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

function parseCoordinateWithinAllowedRange(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (typeof value === 'string' && value.trim() === '') return null;
    const parsedValue = Number(value);
    return Number.isFinite(parsedValue) && parsedValue >= -180 && parsedValue <= 180
        ? parsedValue
        : null;
}

// Create point (normal user and above)
router.post('/', requireRole('normal', 'advanced', 'admin'), requireMutableViewMode, async (req, res) => {
    try {
        const viewMode = getRequestedViewMode(req);
        const { name, color, lng, lat, urgency } = req.body;
        const constructionFields = getPointConstructionFallbackFields({
            viewMode,
            color,
            urgency
        });

        if (!name || lng === undefined || lat === undefined || (viewMode === 'construction' && !color)) {
            return res.status(400).json({ error: 'Missing required point fields' });
        }

        const parsedLng = parseCoordinateWithinAllowedRange(lng);
        const parsedLat = parseCoordinateWithinAllowedRange(lat);
        if (parsedLng === null || parsedLat === null) {
            return res.status(400).json({ error: 'Longitude and latitude must be between -180 and 180' });
        }

        if (viewMode === 'construction' && !VALID_COLORS.includes(constructionFields.color)) {
            return res.status(400).json({ error: 'Invalid point progress color' });
        }

        const createdAt = new Date();
        const modeFields = buildPointCreateModeFields({ viewMode, color: constructionFields.color });
        const acceptanceWorkload = normalizeAcceptanceWorkload(req.body.acceptance_workload || {});

        const newPoint = await points.insert({
            name,
            color: constructionFields.color,
            urgency: constructionFields.urgency,
            lng: parsedLng,
            lat: parsedLat,
            reporter: req.body.reporter || '',
            remark: req.body.remark || '',
            region: resolvePointRegionForRequest(req, req.body.region),
            creator_id: req.user.id,
            created_at: createdAt,
            completed_at: constructionFields.completed_at,
            ...modeFields,
            acceptance_workload: acceptanceWorkload
        });

        // Log with detailed info
        await addLog(LOG_TYPES.POINT_CREATE, req.user.id, req.user.username, {
            ip: req.ip,
            point_name: name,
            lng: parsedLng,
            lat: parsedLat,
            color: constructionFields.color,
            urgency: constructionFields.urgency,
            reporter: req.body.reporter,
            remark: req.body.remark,
            view_mode: viewMode
        });

        res.status(201).json({
            id: newPoint._id,
            name: newPoint.name,
            color: newPoint.color,
            urgency: newPoint.urgency,
            lng: newPoint.lng,
            lat: newPoint.lat,
            acceptance_status: newPoint.acceptance_status,
            visible_in_acceptance: newPoint.visible_in_acceptance,
            visible_in_construction: newPoint.visible_in_construction,
            region: newPoint.region,
            acceptance_workload: newPoint.acceptance_workload,
            creator_id: newPoint.creator_id,
            created_at: newPoint.created_at,
            completed_at: normalizeCompletedAtValue(newPoint.completed_at)
        });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});


// Batch import points (advanced user and above)
router.post('/batch', requireRole('advanced', 'admin'), requireMutableViewMode, async (req, res) => {
    try {
        const viewMode = getRequestedViewMode(req);
        const { points: pointsData } = req.body;

        if (!Array.isArray(pointsData) || pointsData.length === 0) {
            return res.status(400).json({ error: 'points must be a non-empty array' });
        }

        // Get existing points for duplicate check
        const existingPoints = await points.find({});
        const existingCoords = new Set(
            existingPoints
                .filter(p => Number.isFinite(p.lng) && Number.isFinite(p.lat))
                .map(p => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`)
        );

        const imported = [];
        const errors = [];
        const skipped = [];

        for (let i = 0; i < pointsData.length; i++) {
            const p = pointsData[i];
            const importUrgencyInput = p.urgency;
            if (!p.name || p.lng === undefined || p.lat === undefined || (viewMode === 'construction' && !p.color)) {
                errors.push({ index: i, error: 'Missing required point fields' });
                continue;
            }
            const constructionFields = getPointConstructionFallbackFields({
                viewMode,
                color: p.color,
                urgency: importUrgencyInput
            });
            if (viewMode === 'construction' && !VALID_COLORS.includes(constructionFields.color)) {
                errors.push({ index: i, error: 'Invalid point progress color' });
                continue;
            }

            // Check for duplicate coordinates
            const coordKey = `${parseFloat(p.lng).toFixed(6)},${parseFloat(p.lat).toFixed(6)}`;
            if (existingCoords.has(coordKey)) {
                skipped.push({ index: i, name: p.name, reason: 'Duplicate coordinates' });
                continue;
            }

            const createdAt = new Date();

            const modeFields = buildPointCreateModeFields({ viewMode, color: constructionFields.color });
            let acceptanceImportFields = { acceptance_workload: {} };
            try {
                acceptanceImportFields = viewMode === 'acceptance'
                    ? buildAcceptanceImportFields(p)
                    : acceptanceImportFields;
            } catch (err) {
                errors.push({ index: i, error: err.message || 'Invalid acceptance import fields' });
                continue;
            }
            if (viewMode === 'acceptance') {
                modeFields.acceptance_status = acceptanceImportFields.acceptance_status;
            }

            const newPoint = await points.insert({
                name: p.name,
                color: constructionFields.color,
                urgency: constructionFields.urgency,
                lng: parseFloat(p.lng),
                lat: parseFloat(p.lat),
                reporter: p.reporter || '',
                remark: p.remark || '',
                region: resolvePointRegionForRequest(req, getRegionFromImportedPoint(p)),
                creator_id: req.user.id,
                created_at: createdAt,
                completed_at: constructionFields.completed_at,
                ...modeFields,
                acceptance_workload: acceptanceImportFields.acceptance_workload
            });
            imported.push(newPoint._id);

            // Add to existing coords to prevent duplicates within same import
            existingCoords.add(coordKey);
        }

        // Log
        await addLog(LOG_TYPES.POINT_BATCH_IMPORT, req.user.id, req.user.username, {
            ip: req.ip,
            imported_count: imported.length,
            skipped_count: skipped.length,
            error_count: errors.length
        });

        res.json({
            success: true,
            imported_count: imported.length,
            skipped_count: skipped.length,
            skipped,
            errors
        });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Batch delete points (advanced user and above)
router.delete('/batch', requireRole('advanced', 'admin'), requireMutableViewMode, async (req, res) => {
    try {
        const { ids } = req.body;

        if (!Array.isArray(ids) || ids.length === 0) {
            return res.status(400).json({ error: 'ids must be a non-empty array' });
        }

        const targetIds = [...new Set(ids.filter(Boolean))];
        const pointsToDelete = [];
        const recycleEntries = [];
        const deletedAt = new Date();

        for (const id of targetIds) {
            const point = normalizePointRecord(await points.findOne({ _id: id }));
            if (point) {
                if (!isPointAccessibleToUser(point, req.user)) {
                    continue;
                }
                pointsToDelete.push(point);
                const currentPointImages = await images.find({ point_id: id });
                recycleEntries.push(buildPointRecycleEntry(
                    point,
                    currentPointImages,
                    req.user,
                    deletedAt
                ));
            }
        }

        if (pointsToDelete.length === 0) {
            return res.json({ success: true, deleted_count: 0 });
        }

        const deletePermission = await validateDeletePermissionForRequest(req.user, pointsToDelete.length);
        if (!deletePermission.allowed) {
            return res.status(400).json({ error: deletePermission.error });
        }

        const deletedIds = pointsToDelete.map(point => point._id);
        for (const recycleEntry of recycleEntries) {
            await recycleBin.insert(recycleEntry);
        }

        for (const id of deletedIds) {
            await images.remove({ point_id: id }, { multi: true });
            await points.remove({ _id: id });
        }

        const deletedCount = deletedIds.length;

        // Log
        await addLog(LOG_TYPES.POINT_BATCH_DELETE, req.user.id, req.user.username, {
            ip: req.ip,
            deleted_count: deletedCount,
            requested_count: targetIds.length
        });

        res.json({ success: true, deleted_count: deletedCount });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Batch update point progress and dispatch status (admin only)
router.put('/batch/status', requireRole('admin'), async (req, res) => {
    try {
        const viewMode = getRequestedViewMode(req);
        const { ids, color, urgency, acceptance_status } = req.body;

        if (!Array.isArray(ids) || ids.length === 0) {
            return res.status(400).json({ error: 'ids must be a non-empty array' });
        }

        const statusInput = {};
        if (viewMode === 'acceptance') {
            const normalizedAcceptanceStatus = normalizeAcceptanceStatusFilter(acceptance_status);
            if (!normalizedAcceptanceStatus) {
                return res.status(400).json({ error: 'Invalid acceptance status' });
            }
            statusInput.acceptance_status = normalizedAcceptanceStatus;
        } else {
            if (hasBatchStatusValue(color)) {
                const normalizedColor = normalizeColorValue(color, '');
                if (!VALID_COLORS.includes(normalizedColor)) {
                    return res.status(400).json({ error: 'Invalid point progress color' });
                }
                statusInput.color = normalizedColor;
            }

            if (hasBatchStatusValue(urgency)) {
                const normalizedUrgency = normalizeUrgencyValue(urgency, '');
                if (!VALID_URGENCY.includes(normalizedUrgency)) {
                    return res.status(400).json({ error: 'Invalid dispatch status' });
                }
                statusInput.urgency = normalizedUrgency;
            }

            if (statusInput.color === undefined && statusInput.urgency === undefined) {
                return res.status(400).json({ error: 'No status updates provided' });
            }
        }

        const targetIds = [...new Set(ids.filter(Boolean).map(id => String(id)))];
        if (targetIds.length === 0) {
            return res.status(400).json({ error: 'ids must be a non-empty array' });
        }

        const now = new Date();
        const updatedIds = [];

        for (const id of targetIds) {
            const point = normalizePointRecord(await points.findOne({ _id: id }));
            if (!point || !isPointAccessibleToUser(point, req.user)) {
                continue;
            }

            const updates = buildBatchStatusUpdates(point, statusInput, viewMode, now);
            if (Object.keys(updates).length === 0) {
                continue;
            }

            await points.update({ _id: point._id }, { $set: updates });
            updatedIds.push(point._id);
        }

        await addLog(LOG_TYPES.POINT_BATCH_STATUS_UPDATE, req.user.id, req.user.username, {
            ip: req.ip,
            updated_count: updatedIds.length,
            requested_count: targetIds.length,
            view_mode: viewMode,
            color: statusInput.color,
            urgency: statusInput.urgency,
            acceptance_status: statusInput.acceptance_status
        });

        res.json({
            success: true,
            updated_count: updatedIds.length,
            requested_count: targetIds.length,
            ids: updatedIds
        });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Update point (advanced user and above)
router.put('/:id', requireRole('advanced', 'admin'), requireMutableViewMode, async (req, res) => {
    try {
        const viewMode = getRequestedViewMode(req);
        const { id } = req.params;
        const { name, color, urgency, lng, lat, reporter, remark } = req.body;

        const storedPoint = await points.findOne({ _id: id });
        if (!storedPoint) {
            return res.status(404).json({ error: 'Point not found' });
        }

        const point = normalizePointRecord(storedPoint);
        if (!isPointAccessibleToUser(point, req.user)) {
            return res.status(404).json({ error: 'Point not found' });
        }
        const updates = {};
        if (name !== undefined) updates.name = name;
        if (color !== undefined) {
            const normalizedColor = normalizeColorValue(color, '');
            if (VALID_COLORS.includes(normalizedColor)) {
                updates.color = normalizedColor;
            }
        }
        if (lng !== undefined) updates.lng = parseFloat(lng);
        if (lat !== undefined) updates.lat = parseFloat(lat);
        if (reporter !== undefined) updates.reporter = reporter;
        if (remark !== undefined) updates.remark = remark;
        if (req.body.acceptance_workload !== undefined) {
            updates.acceptance_workload = normalizeAcceptanceWorkload(req.body.acceptance_workload);
        }
        if (req.body.region !== undefined && req.user && req.user.role === 'admin') {
            updates.region = normalizePointRegion(req.body.region);
        }

        const nextColor = updates.color !== undefined ? updates.color : point.color;
        if (color !== undefined || urgency !== undefined) {
            const urgencyInput = urgency !== undefined ? urgency : point.urgency;
            updates.urgency = resolveUrgencyForColor(nextColor, urgencyInput);
        }

        Object.assign(
            updates,
            buildPointUpdateModeFields(point, { ...req.body, ...updates }, viewMode)
        );

        const previousColor = String(point.color || '').trim().toLowerCase();
        const normalizedNextColor = normalizeColorValue(nextColor, '');
        if (!isCompletedColor(previousColor) && isCompletedColor(normalizedNextColor)) {
            updates.completed_at = new Date();
        } else if (isCompletedColor(previousColor) && !isCompletedColor(normalizedNextColor)) {
            updates.completed_at = null;
        }

        if (Object.keys(updates).length > 0) {
            await points.update({ _id: id }, { $set: updates });
        }

        // Track changes for logger
        const previousUrgency = resolveUrgencyForColor(point.color, point.urgency);
        const updatedPoint = {
            name: updates.name !== undefined ? updates.name : point.name,
            color: updates.color !== undefined ? updates.color : point.color,
            urgency: updates.urgency !== undefined
                ? updates.urgency
                : resolveUrgencyForColor(nextColor, point.urgency),
            lng: updates.lng !== undefined ? updates.lng : point.lng,
            lat: updates.lat !== undefined ? updates.lat : point.lat,
            reporter: updates.reporter !== undefined ? updates.reporter : point.reporter,
            remark: updates.remark !== undefined ? updates.remark : point.remark,
            acceptance_status: updates.acceptance_status !== undefined
                ? updates.acceptance_status
                : point.acceptance_status,
            visible_in_acceptance: updates.visible_in_acceptance !== undefined
                ? updates.visible_in_acceptance
                : point.visible_in_acceptance,
            visible_in_construction: updates.visible_in_construction !== undefined
                ? updates.visible_in_construction
                : point.visible_in_construction,
            region: updates.region !== undefined ? updates.region : point.region,
            acceptance_workload: updates.acceptance_workload !== undefined
                ? updates.acceptance_workload
                : point.acceptance_workload,
            creator_id: point.creator_id,
            created_at: point.created_at,
            completed_at: updates.completed_at !== undefined
                ? updates.completed_at
                : normalizeCompletedAtValue(point.completed_at)
        };

        const changes = {};
        if (point.name !== updatedPoint.name) changes.name = { from: point.name, to: updatedPoint.name };
        if (point.color !== updatedPoint.color) changes.color = { from: point.color, to: updatedPoint.color };
        if (previousUrgency !== updatedPoint.urgency) {
            changes.urgency = { from: previousUrgency, to: updatedPoint.urgency };
        }
        if (point.lng !== updatedPoint.lng) changes.lng = { from: point.lng, to: updatedPoint.lng };
        if (point.lat !== updatedPoint.lat) changes.lat = { from: point.lat, to: updatedPoint.lat };
        if (point.reporter !== updatedPoint.reporter) changes.reporter = { from: point.reporter, to: updatedPoint.reporter };
        if (point.remark !== updatedPoint.remark) changes.remark = { from: point.remark, to: updatedPoint.remark };
        if (point.region !== updatedPoint.region) changes.region = { from: point.region, to: updatedPoint.region };
        if (point.acceptance_status !== updatedPoint.acceptance_status) {
            changes.acceptance_status = { from: point.acceptance_status, to: updatedPoint.acceptance_status };
        }

        await addLog(LOG_TYPES.POINT_UPDATE, req.user.id, req.user.username, {
            ip: req.ip,
            point_id: id,
            point_name: point.name,
            changes: changes
        });

        const finalPoint = normalizePointRecord(await points.findOne({ _id: id }));
        const creator = await users.findOne({ _id: finalPoint.creator_id });

        res.json({
            id: finalPoint._id,
            name: finalPoint.name,
            color: finalPoint.color,
            urgency: resolveUrgencyForColor(finalPoint.color, finalPoint.urgency),
            lng: finalPoint.lng,
            lat: finalPoint.lat,
            acceptance_status: finalPoint.acceptance_status,
            visible_in_acceptance: finalPoint.visible_in_acceptance,
            visible_in_construction: finalPoint.visible_in_construction,
            region: finalPoint.region,
            acceptance_workload: finalPoint.acceptance_workload,
            creator_id: finalPoint.creator_id,
            creator_name: creator ? creator.username : 'Unknown user',
            created_at: finalPoint.created_at,
            completed_at: normalizeCompletedAtValue(finalPoint.completed_at)
        });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Delete point (advanced user and above)
router.delete('/:id', requireRole('advanced', 'admin'), requireMutableViewMode, async (req, res) => {
    try {
        const { id } = req.params;

        const point = normalizePointRecord(await points.findOne({ _id: id }));
        if (!point) {
            return res.status(404).json({ error: 'Point not found' });
        }
        if (!isPointAccessibleToUser(point, req.user)) {
            return res.status(404).json({ error: 'Point not found' });
        }

        const deletePermission = await validateDeletePermissionForRequest(req.user, 1);
        if (!deletePermission.allowed) {
            return res.status(400).json({ error: deletePermission.error });
        }

        const pointImages = await images.find({ point_id: id });
        await recycleBin.insert(buildPointRecycleEntry(
            point,
            pointImages,
            req.user
        ));

        // Delete images from database
        await images.remove({ point_id: id }, { multi: true });

        // Delete point
        await points.remove({ _id: id });

        // Log with detailed info
        await addLog(LOG_TYPES.POINT_DELETE, req.user.id, req.user.username, {
            ip: req.ip,
            point_name: point.name,
            lng: point.lng,
            lat: point.lat,
            color: point.color,
            urgency: resolveUrgencyForColor(point.color, point.urgency),
            media_count: pointImages.length,
            deleted_count: 1
        });

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Calculate MD5 of a file
function calculateFileMD5(filePath) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('md5');
        const stream = fs.createReadStream(filePath);
        stream.on('error', err => reject(err));
        stream.on('data', chunk => hash.update(chunk));
        stream.on('end', () => resolve(hash.digest('hex')));
    });
}

// Upload image for point (normal user and above)
router.post('/:id/images', requireRole('normal', 'advanced', 'admin'), requireMutableViewMode, handleSingleMediaUpload, async (req, res) => {
    try {
        const { id } = req.params;
        const stage = normalizeMediaStage((req.body && req.body.stage) || req.query.stage);

        const point = normalizePointRecord(await points.findOne({ _id: id }));
        if (!point) {
            // Delete uploaded file if point not found
            if (req.file) fs.unlinkSync(req.file.path);
            return res.status(404).json({ error: 'Point not found' });
        }
        if (!isPointAccessibleToUser(point, req.user)) {
            if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
            return res.status(404).json({ error: 'Point not found' });
        }

        // Check image count limit
        const pointImages = await images.find({ point_id: id });
        const stageImageCount = countPointMediaByStage(pointImages, stage);
        const stageLimit = getMediaStageLimit(stage);
        if (stageImageCount >= stageLimit) {
            if (req.file && fs.existsSync(req.file.path)) {
                fs.unlinkSync(req.file.path);
            }
            return res.status(400).json({
                error: `${MEDIA_STAGE_LABELS[stage] || 'This stage media'} can contain at most ${stageLimit} files`
            });
        }

        if (!req.file) {
            return res.status(400).json({ error: 'No uploaded file found' });
        }

        const isVideo = isVideoUploadFile(req.file);
        const maxSize = isVideo ? MAX_VIDEO_SIZE_BYTES : MAX_IMAGE_SIZE_BYTES;
        const maxSizeMB = isVideo ? MAX_VIDEO_SIZE_MB : MAX_IMAGE_SIZE_MB;
        if (req.file.size > maxSize) {
            if (req.file.path && fs.existsSync(req.file.path)) {
                fs.unlinkSync(req.file.path);
            }
            return res.status(400).json({
                error: `${isVideo ? 'Video' : 'Image'} size must be <= ${maxSizeMB}MB`
            });
        }

        // Calculate MD5 of the new file        // Calculate MD5 of the new file
        // Calculate MD5 of the new file
        const md5 = await calculateFileMD5(req.file.path);
        let filename = req.file.filename;

        // Check for existing file with same MD5
        const existingImage = await images.findOne({ md5: md5 });
        if (existingImage) {
            // Found duplicate! Use existing filename and delete the new temp file
            // But check if the existing file actually exists on disk
            const existingFilePath = path.join(__dirname, '../public/uploads', existingImage.filename);
            if (fs.existsSync(existingFilePath)) {
                console.log(`Duplicate file detected (MD5: ${md5}). Using existing file: ${existingImage.filename}`);
                fs.unlinkSync(req.file.path); // Delete the newly uploaded duplicate
                filename = existingImage.filename; // Use the existing filename
            }
        }

        const newImage = await images.insert({
            point_id: id,
            filename: filename,
            md5: md5,
            stage: stage,
            created_at: new Date()
        });

        // Determine if it's image or video
        const ext = path.extname(filename).slice(1).toLowerCase();
        const videoExts = ['mp4', 'webm', 'mov', 'avi', 'mkv'];
        const mediaType = videoExts.includes(ext) ? 'Video' : 'Image';

        // Log media upload
        await addLog(LOG_TYPES.MEDIA_UPLOAD, req.user.id, req.user.username, {
            ip: req.ip,
            point_name: point.name,
            point_id: id,
            media_type: mediaType,
            media_stage: stage,
            filename: filename,
            is_duplicate: filename !== req.file.filename
        });

        res.status(201).json({
            id: newImage._id,
            filename: filename,
            stage: stage
        });
    } catch (err) {
        console.error('Upload error:', err);
        // Clean up uploaded file on error
        if (req.file && fs.existsSync(req.file.path)) {
            fs.unlinkSync(req.file.path);
        }
        // 不泄露内部错误详情，防止信息泄露
        res.status(500).json({ error: '文件上传失败，请重试' });
    }
});

// Delete image from point (advanced user and above)
router.delete('/:id/images/:imageId', requireRole('advanced', 'admin'), requireMutableViewMode, async (req, res) => {
    try {
        const { id, imageId } = req.params;

        const image = await images.findOne({ _id: imageId, point_id: id });
        if (!image) {
            return res.status(404).json({ error: 'Media not found' });
        }

        const point = normalizePointRecord(await points.findOne({ _id: id }));
        if (!point || !isPointAccessibleToUser(point, req.user)) {
            return res.status(404).json({ error: 'Point not found' });
        }

        await recycleBin.insert(buildMediaRecycleEntry(image, point, req.user));
        await images.remove({ _id: imageId });

        // Determine media type for logging
        const ext = path.extname(image.filename).slice(1).toLowerCase();
        const videoExts = ['mp4', 'webm', 'mov', 'avi', 'mkv'];
        const mediaType = videoExts.includes(ext) ? 'Video' : 'Image';

        // Log media delete
        await addLog(LOG_TYPES.MEDIA_DELETE, req.user.id, req.user.username, {
            ip: req.ip,
            point_name: point ? point.name : 'Unknown point',
            point_id: id,
            media_type: mediaType,
            media_stage: normalizeMediaStage(image.stage),
            filename: image.filename
        });

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;
