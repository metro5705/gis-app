const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const { MAX_OCR_BYTES, WatermarkOCRError, recognizeWatermarkPhoto, watermarkReply } = require('../lib/watermark-ocr');
const { points, images, users, logs, recycleBin } = require('../db/database');
const { isDeepStrictEqual } = require('node:util');
const { UUID } = require('../lib/watermark-input');
const { requireAuth, requireRole, requireSuperAdmin, requireOperationsAdmin } = require('../middleware/auth');
const { addLog, addSettingsLog, LOG_TYPES, summarizeLogRegions } = require('./logs');
const { getTagConfig, saveTagConfig, getTagIndex, pointTags, selectionError } = require('../lib/point-tags');
const { canManageOperations } = require('../lib/admin-access');
const { scopeConsoleRegions, matchesConsoleRegion } = require('../lib/console-region-scope');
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
const { normalizeConstructionMaterials, buildConstructionMaterialsExportColumns } = require('../lib/construction-materials');
const { getWorkloadPrices, calculateConstructionFee } = require('../lib/acceptance-workload-prices');
const {
    buildPointCreateModeFields,
    buildPointUpdateModeFields,
    getPointVisibilityQuery,
    getPointConstructionFallbackFields,
    normalizeBatch,
    normalizeAcceptanceIssue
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
    checkPointWrite,
    checkMediaStage,
    checkPointDelete,
    checkModeRead,
    checkModeWrite
} = require('../lib/role-permissions');
const {
    buildPointRecycleEntry,
    buildMediaRecycleEntry
} = require('../lib/recycle-bin');
const { loadStatusChangeArchive } = require('../lib/status-change-archive');
const { allocatePointSerialId } = require('../lib/point-serial-service');

const router = express.Router();

const MEDIA_UPLOAD_DIR = path.join(__dirname, '../public/uploads');
const MAX_IMAGE_SIZE_BYTES = MAX_IMAGE_SIZE_MB * 1024 * 1024;
const MAX_VIDEO_SIZE_BYTES = MAX_VIDEO_SIZE_MB * 1024 * 1024;
const MEDIA_STAGES = new Set(['before', 'after', 'acceptance', 'rectification']);
const INVALID_CONSTRUCTION_MATERIALS = '施工材料格式不正确，请填写非负数量（0 到 9999.999）；光缆和钢绞线最多三位小数，其他材料为整数';
// 内置角色的历史默认权限由 role-permissions 中的初始配置保留。
const MEDIA_STAGE_DISPLAY_LABELS = {
    before: '整改前图片/视频',
    after: '整改后图片/视频',
    acceptance: '验收图片/视频',
    rectification: '遗留问题整改'
};
const MEDIA_STAGE_LABELS = {
    before: '整改前图片/视频',
    after: '整改后图片/视频',
    acceptance: '验收图片/视频',
    rectification: '遗留问题整改'
};

function normalizeMediaStage(value, fallback = 'before') {
    const text = String(value || '').trim().toLowerCase();
    return MEDIA_STAGES.has(text) ? text : fallback;
}

const POINT_REQUIREMENTS = {
    before: '请在「整改前图片/视频」上传至少一个文件',
    after: '请在「整改后图片/视频」上传至少一个文件',
    after_photo: '请在「整改后图片/视频」上传至少一张照片，视频不计入',
    acceptance: '请在「验收图片/视频」上传至少一个文件',
    acceptance_workload: '请至少填写一项验收工作量'
};

function canForcePointRequirements(req) {
    return canManageOperations(req.user) && req.body.force_requirements === true;
}

function sendPointRequirements(req, res, missing, prefix = '') {
    return res.status(422).json({
        error: `${prefix}${missing.map(key => POINT_REQUIREMENTS[key]).join('；')}`,
        code: 'POINT_REQUIREMENTS_UNMET',
        can_override: canManageOperations(req.user),
        missing
    });
}

async function hasUploadedPhotoHeader(filePath, ext) {
    const file = await fs.promises.open(filePath, 'r');
    try {
        const header = Buffer.alloc(12);
        if ((await file.read(header, 0, header.length, 0)).bytesRead !== header.length) return false;
        if (ext === 'jpg' || ext === 'jpeg') return header.subarray(0, 3).toString('hex') === 'ffd8ff';
        if (ext === 'png') return header.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
        if (ext === 'gif') return ['GIF87a', 'GIF89a'].includes(header.toString('latin1', 0, 6));
        return ext === 'webp' && header.toString('latin1', 0, 4) === 'RIFF'
            && header.toString('latin1', 8, 12) === 'WEBP';
    } finally {
        await file.close();
    }
}

async function hasPointStageMedia(pointId, stage, pendingDeletes, { photoOnly = false } = {}) {
    const files = await images.find({ point_id: pointId, stage });
    for (const { _id, filename } of files) {
        if (pendingDeletes?.has(_id)) continue;
        if (typeof filename !== 'string' || !filename || path.basename(filename) !== filename) continue;
        const ext = path.extname(filename).slice(1).toLowerCase();
        if (photoOnly && !ALLOWED_IMAGE_EXTENSIONS.has(ext)) continue;
        try {
            const filePath = path.join(MEDIA_UPLOAD_DIR, filename);
            const stat = await fs.promises.stat(filePath);
            if (stat.isFile() && stat.size > 0 && (!photoOnly || await hasUploadedPhotoHeader(filePath, ext))) return true;
        } catch (err) {
            if (err.code !== 'ENOENT') throw err;
        }
    }
    return false;
}

async function getProgressRequirements(point, updates, pendingDeletes) {
    const missing = [];
    // 校验实际变更的进度字段，不能通过切换显示模式跳过要求。
    if (['green', 'yellow'].includes(updates.color)
        && updates.color !== normalizeColorValue(point.color, '')) {
        const photoOnly = updates.color === 'yellow';
        if (!(await hasPointStageMedia(point._id, 'after', pendingDeletes, { photoOnly }))) {
            missing.push(photoOnly ? 'after_photo' : 'after');
        }
    }
    if (['accepted', 'rectification_required'].includes(updates.acceptance_status)
        && updates.acceptance_status !== point.acceptance_status) {
        if (!(await hasPointStageMedia(point._id, 'acceptance', pendingDeletes))) missing.push('acceptance');
        const workload = updates.acceptance_workload ?? point.acceptance_workload;
        if (!Object.keys(workload || {}).length) missing.push('acceptance_workload');
    }
    return missing;
}


function getRequestedViewMode(req) {
    return normalizeViewMode(
        (req.query && req.query.view_mode) || (req.body && req.body.view_mode)
    );
}

async function requireMutableViewMode(req, res, next) {
    const viewMode = getRequestedViewMode(req);
    // 管理员始终可写；其它角色按可配置权限判断该模式下是否有任何点位写权限。
    if (canMutateViewMode(req.user, viewMode)) {
        return next();
    }
    try {
        if (await checkModeWrite({ user: req.user, mode: viewMode })) {
            return next();
        }
    } catch (err) {
        await discardCreateMedia(req.files || []);
        return res.status(500).json({ error: 'Internal server error' });
    }
    await discardCreateMedia(req.files || []);
    return res.status(403).json({ error: '验收模式仅管理员可以修改' });
}

function cleanupUploadedFile(req) {
    // 权限拒绝时清理 multer 已落盘的临时文件，避免留下孤儿文件
    if (req.file && req.file.path && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
    }
}

function sendPolicyDenial(res, denial) {
    return res.status(403).json({
        error: (denial && denial.error) || '权限不足',
        code: (denial && denial.code) || 'ROLE_DENIED',
        ...(denial && Array.isArray(denial.denied_fields) ? { denied_fields: denial.denied_fields } : {})
    });
}

// multer 之后才可读取 stage。上传权限以当前角色配置为准，拒绝时清理临时文件。
async function requireMediaMutationPermission(req, res, next) {
    const viewMode = getRequestedViewMode(req);
    const stage = normalizeMediaStage((req.body && req.body.stage) || req.query.stage);
    try {
        const stagePolicy = await checkMediaStage({
            user: req.user,
            mode: viewMode,
            action: 'upload_media',
            stage
        });
        if (stagePolicy.allowed) {
            return next();
        }
        cleanupUploadedFile(req);
        return sendPolicyDenial(res, { ...stagePolicy, code: 'ROLE_MEDIA_DENIED' });
    } catch (err) {
        cleanupUploadedFile(req);
        return res.status(500).json({ error: 'Internal server error' });
    }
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
        acceptance_workload: normalizeAcceptanceWorkload(point.acceptance_workload || {}),
        construction_materials: point.construction_materials ?? {},
        batch: normalizeBatch(point.batch),
        acceptance_issue: normalizeAcceptanceIssue(point.acceptance_issue)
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

function matchesPointReadScope(point, req) {
    // Map/native clients keep their existing multi-region grants.
    return req.consoleRegions === undefined
        ? isPointAccessibleToUser(point, req.user)
        : matchesConsoleRegion(req.consoleRegions, point.region);
}

function filterPointsByUserRegion(pointList, user) {
    return (pointList || []).filter(point => isPointAccessibleToUser(point, user));
}

function resolvePointRegionForRequest(req, requestedRegion) {
    const createFields = req.user && req.user.permissions
        && req.user.permissions[getRequestedViewMode(req)]?.create?.fields;
    if (requestedRegion !== undefined && req.user
        && (req.user.role === 'admin' || (Array.isArray(createFields) && createFields.includes('region')))) {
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

function toTimestamp(value) {
    if (!hasValidDate(value)) return null;
    return (value instanceof Date ? value : new Date(value)).getTime();
}

// 状态修改时间：优先取记录值，缺失时回退到创建时间（视为创建时即当前状态）
function normalizeStatusChangedAt(value, fallbackCreatedAt) {
    return normalizeCompletedAtValue(value)
        || normalizeCompletedAtValue(fallbackCreatedAt)
        || null;
}

function getConstructionExportStatusTime(point) {
    // Same category clocks as getDashboardDetailConfig('color') in admin.js.
    const color = normalizeColorValue(point.color);
    if (color === 'green') return normalizeCompletedAtValue(point.completed_at);
    if (['yellow', 'temporary', 'red'].includes(color)) {
        return normalizeStatusChangedAt(point.status_changed_at, point.created_at);
    }
    return normalizeCompletedAtValue(point.created_at);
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

// 为缺失"状态修改时间"的点位从历史日志回填：
// - status_changed_at：最近一次 color 变更为当前值的时间（已完工优先用完工时间）
// - acceptance_changed_at：最近一次 acceptance_status 变更为当前值的时间
// - urgency_changed_at：最近一次派单变更为当前值的时间；无法确认则留空
// 进度和验收时间查不到则回退创建时间（视为创建时即当前状态）。
// 首次运行还会校准"值等于创建时间"的旧数据（进程内标记避免重复全量计算）。
let statusChangedHydrationSettled = false;

async function hydratePointStatusChangedDates(pointList, { persist = true } = {}) {
    const list = Array.isArray(pointList) ? pointList : [];
    const needsCalibration = (value, createdAt) => {
        if (!hasValidDate(value)) {
            return true;
        }
        return !statusChangedHydrationSettled && toTimestamp(value) === toTimestamp(createdAt);
    };
    // 补齐缺失的"进度修改者"
    const needsOperator = point => !String((point && point.status_changed_by) || '').trim();
    // 补齐缺失的"验收状态修改者"
    const needsAcceptanceOperator = point => !String((point && point.acceptance_changed_by) || '').trim();
    const pendingColor = list.filter(point =>
        needsCalibration(point && point.status_changed_at, point && point.created_at) || needsOperator(point));
    const pendingAcceptance = list.filter(point =>
        needsCalibration(point && point.acceptance_changed_at, point && point.created_at) || needsAcceptanceOperator(point));
    const pendingUrgency = list.filter(point => point.urgency_changed_at === undefined);

    if (!pendingColor.length && !pendingAcceptance.length && !pendingUrgency.length) {
        if (persist) statusChangedHydrationSettled = true;
        return list;
    }

    const targetColorById = new Map(
        pendingColor.map(point => [String(point._id), String(point.color || '').trim().toLowerCase()])
    );
    const targetAcceptanceById = new Map(
        pendingAcceptance.map(point => [String(point._id), normalizeAcceptanceStatus(point.acceptance_status)])
    );
    const targetUrgencyById = new Map(
        pendingUrgency.map(point => [String(point._id), resolveUrgencyForColor(point.color, point.urgency)])
    );
    const colorChangedAt = new Map();
    const colorChangedBy = new Map();
    const acceptanceChangedAt = new Map();
    const acceptanceChangedBy = new Map();
    const urgencyHistory = new Map();

    const recordUrgency = (pointId, change, createdAt, username) => {
        if (!change || !targetUrgencyById.has(pointId)) return;
        const from = normalizeUrgencyValue(change.from, '');
        const to = normalizeUrgencyValue(change.to, '');
        if (!from || from === to || to !== targetUrgencyById.get(pointId)) return;
        const timestamp = new Date(createdAt).getTime();
        if (timestamp > (urgencyHistory.get(pointId)?.urgency_changed_at.getTime() ?? -Infinity)) {
            urgencyHistory.set(pointId, { urgency_changed_at: new Date(timestamp), urgency_changed_by: username || '' });
        }
    };

    const recordColor = (pointId, nextValue, createdAt, operatorName) => {
        const target = targetColorById.get(pointId);
        if (target === undefined || colorChangedAt.has(pointId)) {
            return;
        }
        if (String(nextValue || '').trim().toLowerCase() === target) {
            colorChangedAt.set(pointId, new Date(createdAt));
            const operator = String(operatorName || '').trim();
            if (operator) {
                colorChangedBy.set(pointId, operator);
            }
        }
    };
    const recordAcceptance = (pointId, nextValue, createdAt, operatorName) => {
        const target = targetAcceptanceById.get(pointId);
        if (target === undefined || acceptanceChangedAt.has(pointId)) {
            return;
        }
        if (normalizeAcceptanceStatus(nextValue) === target) {
            acceptanceChangedAt.set(pointId, new Date(createdAt));
            const operator = String(operatorName || '').trim();
            if (operator) {
                acceptanceChangedBy.set(pointId, operator);
            }
        }
    };

    const statusLogs = await logs.find({
        type: { $in: [LOG_TYPES.POINT_UPDATE, LOG_TYPES.POINT_BATCH_STATUS_UPDATE] }
    }).sort({ created_at: -1 });

    statusLogs.forEach(log => {
        const details = log && log.details ? log.details : {};
        const createdAt = log && log.created_at;
        if (!hasValidDate(createdAt)) {
            return;
        }

        if (log.type === LOG_TYPES.POINT_BATCH_STATUS_UPDATE) {
            const colorChanges = Array.isArray(details.color_changes) ? details.color_changes : [];
            colorChanges.forEach(change => {
                recordColor(String((change && change.point_id) || ''), change && change.to, createdAt, log.username);
            });
            if (Array.isArray(details.urgency_changes)) {
                details.urgency_changes.forEach(change => recordUrgency(String(change?.point_id || ''), change, createdAt, log.username));
            }
            return;
        }

        const pointId = String(details.point_id || '');
        const changes = details.changes || {};
        recordUrgency(pointId, changes.urgency, createdAt, log.username);
        if (changes.color) {
            recordColor(pointId, changes.color.to, createdAt, log.username);
        }
        if (changes.acceptance_status) {
            recordAcceptance(pointId, changes.acceptance_status.to, createdAt, log.username);
        }
    });

    // 已归档日志：进度/验收仅在数据库日志未命中时补齐，派单取两处记录中最新的一条。
    loadStatusChangeArchive().forEach(record => {
        recordUrgency(record.pointId, record.urgencyChange, record.timestamp, record.username);
        if (record.colorTo) {
            recordColor(record.pointId, record.colorTo, record.timestamp, record.username);
        }
        if (record.acceptanceTo) {
            recordAcceptance(record.pointId, record.acceptanceTo, record.timestamp, record.username);
        }
    });

    // 日志中没有记录的点位：用创建者作为修改者（创建时即当前状态）
    const creatorIds = Array.from(new Set(
        [...pendingColor, ...pendingAcceptance]
            .map(point => String(point.creator_id || ''))
            .filter(Boolean)
    ));
    const creatorNameById = new Map();
    if (creatorIds.length > 0) {
        const creatorRecords = await users.find({ _id: { $in: creatorIds } });
        creatorRecords.forEach(user => {
            creatorNameById.set(String(user._id), String(user.username || ''));
        });
    }

    for (const point of pendingColor) {
        let inferred = colorChangedAt.get(String(point._id)) || null;
        // 已完工点位：完工时间即进入"已完工"的时间
        if (!inferred && isCompletedColor(point.color)) {
            inferred = normalizeCompletedAtValue(point.completed_at);
        }
        inferred = inferred || normalizeCompletedAtValue(point.created_at);

        const patch = {};
        if (inferred && toTimestamp(point.status_changed_at) !== inferred.getTime()) {
            patch.status_changed_at = inferred;
        }
        const operator = colorChangedBy.get(String(point._id))
            || creatorNameById.get(String(point.creator_id || ''))
            || '';
        if (operator && String(point.status_changed_by || '').trim() !== operator) {
            patch.status_changed_by = operator;
        }
        if (Object.keys(patch).length === 0) {
            continue;
        }
        if (persist) await points.update({ _id: point._id }, { $set: patch });
        if (patch.status_changed_at) {
            point.status_changed_at = patch.status_changed_at;
        }
        if (patch.status_changed_by) {
            point.status_changed_by = patch.status_changed_by;
        }
    }

    for (const point of pendingAcceptance) {
        const inferred = acceptanceChangedAt.get(String(point._id))
            || normalizeCompletedAtValue(point.created_at);

        const patch = {};
        if (inferred && toTimestamp(point.acceptance_changed_at) !== inferred.getTime()) {
            patch.acceptance_changed_at = inferred;
        }
        const operator = acceptanceChangedBy.get(String(point._id))
            || creatorNameById.get(String(point.creator_id || ''))
            || '';
        if (operator && String(point.acceptance_changed_by || '').trim() !== operator) {
            patch.acceptance_changed_by = operator;
        }
        if (Object.keys(patch).length === 0) {
            continue;
        }
        if (persist) await points.update({ _id: point._id }, { $set: patch });
        if (patch.acceptance_changed_at) {
            point.acceptance_changed_at = patch.acceptance_changed_at;
        }
        if (patch.acceptance_changed_by) {
            point.acceptance_changed_by = patch.acceptance_changed_by;
        }
    }

    // Mark history without per-point evidence as checked, without inventing a time.
    // Do not overwrite a concurrent real edit that has already stamped this field.
    if (!persist) return list;
    const noUrgencyHistory = [];
    for (const point of pendingUrgency) {
        const inferred = urgencyHistory.get(String(point._id));
        if (inferred) {
            Object.assign(point, inferred);
            await points.update({ _id: point._id, urgency_changed_at: { $exists: false } }, { $set: inferred });
        } else {
            noUrgencyHistory.push(point._id);
        }
    }
    if (noUrgencyHistory.length) {
        await points.update({ _id: { $in: noUrgencyHistory }, urgency_changed_at: { $exists: false } },
            { $set: { urgency_changed_at: null } }, { multi: true });
    }
    statusChangedHydrationSettled = true;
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
    // “高级”级别角色（内置 advanced 或自定义高级角色）同样受删除频率/数量限制
    const isAdvancedTier = !!user && user.role !== 'manager' && (user.role === 'advanced' || user.tier === 'advanced');
    if (!isAdvancedTier) {
        return { allowed: true };
    }

    const now = new Date();
    const recentLogs = await getRecentDeleteLogsForUser(user.id, now);
    return validateAdvancedDeleteOperation({
        role: 'advanced',
        requestedDeleteCount,
        recentLogs,
        now
    });
}

function hasBatchStatusValue(value) {
    return value !== undefined && value !== null && String(value).trim() !== '';
}

function isAcceptanceDecision(previous, next) {
    return previous === 'pending_acceptance' && (next === 'accepted' || next === 'rectification_required');
}

function buildBatchStatusUpdates(point, statusInput = {}, viewMode, now = new Date(), operatorName = '') {
    const normalizedViewMode = normalizeViewMode(viewMode);
    const updates = {};

    // 批量修改批次（验收模式可修改 batch 字段）
    if (statusInput.batch !== undefined) {
        updates.batch = normalizeBatch(statusInput.batch);
    }

    if (normalizedViewMode === 'acceptance') {
        updates.acceptance_status = normalizeAcceptanceStatus(statusInput.acceptance_status, point.acceptance_status);
        Object.assign(updates, buildPointUpdateModeFields(point, updates, normalizedViewMode));
        if (updates.acceptance_status !== 'rectification_required') {
            updates.acceptance_issue = '';
        }
        // 验收状态变化时记录验收状态的进入时间
        if (updates.acceptance_status !== point.acceptance_status) {
            updates.acceptance_changed_at = now;
            updates.acceptance_changed_by = operatorName;
            if (isAcceptanceDecision(point.acceptance_status, updates.acceptance_status)) updates.accepted_at = now;
        }
        return updates;
    }

    if (statusInput.color !== undefined) {
        updates.color = normalizeColorValue(statusInput.color, point.color);
    }

    const nextColor = updates.color !== undefined ? updates.color : point.color;
    if (statusInput.color !== undefined || statusInput.urgency !== undefined) {
        const urgencyInput = statusInput.urgency !== undefined ? statusInput.urgency : point.urgency;
        updates.urgency = resolveUrgencyForColor(nextColor, urgencyInput);
        if (updates.urgency !== resolveUrgencyForColor(point.color, point.urgency)) {
            updates.urgency_changed_at = now;
            updates.urgency_changed_by = operatorName;
        }
    }

    Object.assign(updates, buildPointUpdateModeFields(point, updates, normalizedViewMode));

    const previousColor = normalizeColorValue(point.color, '');
    const normalizedNextColor = normalizeColorValue(nextColor, '');
    // 进度状态变化时记录当前状态的进入时间（用于看板"修改时间"）
    if (normalizedNextColor !== previousColor) {
        updates.status_changed_at = now;
        updates.status_changed_by = operatorName;
    }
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
    const rectificationImages = [];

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

        if (mapped.stage === 'rectification') {
            rectificationImages.push(mapped);
            return;
        }

        beforeImages.push(mapped);
    });

    return { beforeImages, afterImages, acceptanceImages, rectificationImages };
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
        if (!fs.existsSync(MEDIA_UPLOAD_DIR)) {
            fs.mkdirSync(MEDIA_UPLOAD_DIR, { recursive: true });
        }
        cb(null, MEDIA_UPLOAD_DIR);
    },
    filename: (req, file, cb) => {
        const safeExt = resolveSafeMediaExtension(file);
        if (!safeExt) {
            cb(new Error('Only image or video files are allowed'));
            return;
        }
        const uniqueName = `${Date.now()}-${crypto.randomUUID()}.${safeExt}`;
        cb(null, uniqueName);
    }
});

const mediaUploadOptions = {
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
};
const upload = multer(mediaUploadOptions);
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

const uploadPointBeforeMedia = multer({
    ...mediaUploadOptions,
    limits: { ...mediaUploadOptions.limits, fields: 1, fieldSize: 64 * 1024 }
}).array('before_media', getMediaStageLimit('before'));

async function discardCreateMedia(files) {
    for (const file of files) {
        try {
            await fs.promises.rm(file.path, { force: true });
        } catch (err) {
            console.error('Failed cleaning up point creation media:', err.code);
        }
    }
}

function handlePointCreateMedia(req, res, next) {
    if (!req.is('multipart/form-data')) return next();
    return uploadPointBeforeMedia(req, res, async err => {
        if (err) {
            await discardCreateMedia(req.files || []);
            const message = err.code === 'LIMIT_UNEXPECTED_FILE'
                ? `请使用「整改前图片/视频」，最多上传 ${getMediaStageLimit('before')} 个文件`
                : getUploadMiddlewareErrorMessage(err);
            return res.status(400).json({ error: message });
        }
        try {
            const point = JSON.parse(req.body.point);
            if (!point || typeof point !== 'object' || Array.isArray(point)) throw new Error();
            req.body = point;
        } catch {
            await discardCreateMedia(req.files || []);
            return res.status(400).json({ error: '点位资料格式不正确' });
        }
        return next();
    });
}

function getMediaSizeError(file) {
    if (file.size === 0) return '图片/视频文件不能为空';
    const video = isVideoUploadFile(file);
    if (file.size <= (video ? MAX_VIDEO_SIZE_BYTES : MAX_IMAGE_SIZE_BYTES)) return '';
    return `文件大小不能超过 ${video ? MAX_VIDEO_SIZE_MB : MAX_IMAGE_SIZE_MB} MB`;
}

const watermarkUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_OCR_BYTES + 1, files: 1, fields: 0, parts: 2 }
}).single('image');
let activeWatermarkUploads = 0;

async function receiveWatermarkPhoto(req, res, next) {
    try {
        const policy = await checkModeRead({ user: req.user, mode: getRequestedViewMode(req) });
        if (!policy.allowed) return sendPolicyDenial(res, policy);
    } catch {
        return res.status(500).json({ error: '无法验证水印识别权限' });
    }
    if (activeWatermarkUploads >= 3) {
        return res.status(503).json({ code: 'WATERMARK_OCR_BUSY', error: '水印识别繁忙，请稍后重试' });
    }
    activeWatermarkUploads++;
    function release() {
        res.off('finish', release);
        res.off('close', release);
        activeWatermarkUploads--;
    }
    res.once('finish', release);
    res.once('close', release);
    watermarkUpload(req, res, err => {
        if (res.destroyed) return;
        if (!err) return next();
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(413).json({ code: 'WATERMARK_OCR_SIZE', error: '水印图片不能超过 10 MB' });
        }
        return res.status(400).json({ code: 'WATERMARK_OCR_UPLOAD', error: '请在 image 字段上传一张水印照片' });
    });
}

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
// Apply the same live catalog to list, search and export, after access checks.
async function resolveAndFilterTags(pointsInScope, query) {
    const index = await getTagIndex();
    const ids = new Set(normalizeRawQueryList(query.tag_ids));
    const term = typeof query.keyword === 'string' ? query.keyword.trim().toLowerCase() : '';
    return pointsInScope.filter(point => {
        Object.assign(point, pointTags(point, index));
        if (ids.size && !point.tag_ids.some(id => ids.has(id))) return false;
        return !term || [point.name, point.serial_id, point.remark, point.reporter, point.batch,
            point.acceptance_issue, ...point.tags.map(tag => tag.name)]
            .some(value => String(value ?? '').toLowerCase().includes(term));
    });
}

// Get all points for the authenticated user's regions
async function listPoints(req, res) {
    try {
        const viewMode = getRequestedViewMode(req);
        const readPolicy = await checkModeRead({ user: req.user, mode: viewMode });
        if (!readPolicy.allowed) {
            return sendPolicyDenial(res, readPolicy);
        }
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
        const batchFilters = normalizeRawQueryList(req.query.batch);

        let allPoints = await points.find({}).sort({ created_at: -1 });
        await hydratePointCompletionDates(allPoints);
        await hydratePointStatusChangedDates(allPoints);
        allPoints = allPoints
            .map(point => normalizePointRecord(point))
            .filter(point => matchesPointReadScope(point, req))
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
        if (batchFilters.length > 0) {
            allPoints = allPoints.filter(point => batchFilters.includes(normalizeBatch(point.batch)));
        }

        allPoints = await resolveAndFilterTags(allPoints, req.query);

        // Get image counts and creator names
        const workloadPrices = viewMode === 'acceptance' ? await getWorkloadPrices() : null;
        const result = await Promise.all(allPoints.map(async (p) => {
            const imageCount = await images.count({ point_id: p._id });
            const creator = await users.findOne({ _id: p.creator_id });
            return {
                id: p._id,
                serial_id: p.serial_id || '',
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
                batch: p.batch || '',
                tag_ids: p.tag_ids,
                tags: p.tags,
                acceptance_issue: p.acceptance_issue || '',
                ...(workloadPrices && { construction_fee: calculateConstructionFee(p.acceptance_workload, workloadPrices) }),
                ...(viewMode === 'acceptance' && (req.consoleRegions !== undefined || req.baseUrl === '/mobile-dashboard') && {
                    acceptance_workload: p.acceptance_workload,
                    construction_materials: p.construction_materials,
                    workload_reviewed_normal: p.workload_reviewed_normal === true
                }),
                creator_id: p.creator_id,
                creator_name: creator ? creator.username : 'Unknown user',
                created_at: p.created_at,
                completed_at: normalizeCompletedAtValue(p.completed_at),
                status_changed_at: normalizeStatusChangedAt(p.status_changed_at, p.created_at),
                urgency_changed_at: normalizeCompletedAtValue(p.urgency_changed_at),
                urgency_changed_by: p.urgency_changed_by || '',
                status_changed_by: p.status_changed_by || (creator ? creator.username : ''),
                acceptance_changed_at: normalizeStatusChangedAt(p.acceptance_changed_at, p.created_at),
                acceptance_changed_by: p.acceptance_changed_by || (creator ? creator.username : ''),
                image_count: imageCount
            };
        }));

        res.json(result);
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
}
router.get('/', requireAuth, listPoints);

router.get('/tags/config', requireAuth, async (req, res, next) => {
    try {
        res.set('Cache-Control', 'private, no-store').json(await getTagConfig(req.user));
    } catch (error) { next(error); }
});

router.put('/tags/config', requireOperationsAdmin, async (req, res, next) => {
    try {
        const { config, changes, region } = await saveTagConfig(req.body, req.user);
        await addSettingsLog(req.user, 'point_tags', changes, {target: region});
        res.json(config);
    } catch (error) {
        if (error.code === 'TAG_REGION_DENIED') return res.status(403).json({ error: error.message, code: error.code });
        if (error.code === 'INVALID_POINT_TAGS' || error.code === 'TAG_CONFIG_CONFLICT') {
            return res.status(error.code === 'TAG_CONFIG_CONFLICT' ? 409 : 400)
                .json({ error: error.message, code: error.code });
        }
        next(error);
    }
});

router.get('/console', requireAuth, scopeConsoleRegions, listPoints);

function reviewWorkload(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
        Object.values(raw).some(value => !['number', 'string'].includes(typeof value))) {
        throw new Error('Invalid workload');
    }
    return normalizeAcceptanceWorkload(raw);
}

// Only the console can submit reviews. A scoped dashboard cookie remains read-only.
router.put('/console/:id/workload-review', requireRole('advanced'), scopeConsoleRegions, async (req, res, next) => {
    const mode = 'acceptance';
    const { id } = req.params;
    const body = req.body || {};
    const mark = body.mark_normal === true;
    if (req.query.view_mode !== mode || Object.keys(body).length !== 2 ||
        !Object.hasOwn(body, 'expected_workload') || !Object.hasOwn(body, mark ? 'mark_normal' : 'acceptance_workload')) {
        return res.status(400).json({ error: '请在验收模式下单独提交工作量或正常标记' });
    }
    let expected, workload;
    try {
        expected = reviewWorkload(body.expected_workload);
        workload = mark ? expected : reviewWorkload(body.acceptance_workload);
    } catch {
        return res.status(400).json({ error: '工作量须为 0 到 9999.999 的数字，最多三位小数' });
    }
    if (!Object.keys(workload).length) return res.status(400).json({ error: '请至少填写一项工作量' });
    try {
        const read = await checkModeRead({ user: req.user, mode });
        if (!read.allowed) return sendPolicyDenial(res, read);
        // A review is an explicit workload privilege, even when its value is unchanged.
        const write = await checkPointWrite({ user: req.user, mode, operation: 'update', body: { acceptance_workload: workload } });
        const quickFill = !mark && !Object.keys(expected).length &&
            req.user.permissions?.acceptance?.acceptance_workload_quick_fill === true;
        if (!write.allowed && !quickFill) return sendPolicyDenial(res, write);
        const stored = await points.findOne({ _id: id });
        const point = normalizePointRecord(stored);
        if (!point || !isPointVisibleInMode(point, mode) || !matchesPointReadScope(point, req) ||
            !isPointAccessibleToUser(point, req.user)) return res.status(404).json({ error: '点位不存在或不可访问' });
        const conflict = () => res.status(409).json({ error: '点位或工作量已变化，请刷新看板后重试' });
        if (!isDeepStrictEqual(point.acceptance_workload, expected)) return conflict();
        const reviewed = point.workload_reviewed_normal === true;
        if (mark ? reviewed : isDeepStrictEqual(workload, expected)) return res.json({ changed: false });
        const guard = { _id: id };
        for (const key of ['acceptance_workload', 'workload_reviewed_normal', 'region', 'visible_in_acceptance', 'visible_in_construction', 'color']) {
            guard[key] = stored[key] === undefined ? { $exists: false } : stored[key];
        }
        const changes = {}, values = { workload_reviewed_normal: mark };
        if (!mark) {
            values.acceptance_workload = workload;
            changes.acceptance_workload = { from: expected, to: workload };
        }
        if (mark !== reviewed) changes.workload_reviewed_normal = { from: reviewed, to: mark };
        if (!await points.update(guard, { $set: values })) return conflict();
        await addLog(LOG_TYPES.POINT_UPDATE, req.user.id, req.user.username, {
            point_id: id, point_name: point.name, region: point.region, changes
        });
        res.json({ changed: true });
    } catch (err) { next(err); }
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

// OCR the visible pixels; the legacy URL endpoint is intentionally independent.
router.post('/parse-watermark-image', requireAuth, receiveWatermarkPhoto, async (req, res) => {
    try {
        if (!req.file?.buffer) {
            return res.status(400).json({ code: 'WATERMARK_OCR_UPLOAD', error: '请选择一张水印照片' });
        }
        const fields = await recognizeWatermarkPhoto(req.file.buffer);
        res.set('Cache-Control', 'no-store').json(watermarkReply(fields, req.query.partial === '1'));
    } catch (err) {
        if (err instanceof WatermarkOCRError) {
            return res.status(err.status).json({ error: err.message, code: err.code });
        }
        console.error('Watermark OCR request failed');
        res.status(500).json({ code: 'WATERMARK_OCR_UNAVAILABLE', error: '图片识别暂不可用，请稍后再试或手动填写' });
    }
});

// Export points (advanced user and above)
async function exportPoints(req, res) {
    try {
        const viewMode = getRequestedViewMode(req);
        const readPolicy = await checkModeRead({ user: req.user, mode: viewMode });
        if (!readPolicy.allowed) {
            return sendPolicyDenial(res, readPolicy);
        }
        const selectedIds = normalizeRawQueryList(req.query.id);
        const query = selectedIds.length > 0 ? { _id: { $in: selectedIds } } : {};
        let exportPoints = await points.find(query).sort({ created_at: -1 });
        await hydratePointCompletionDates(exportPoints);
        exportPoints = exportPoints
            .map(point => normalizePointRecord(point))
            .filter(point => matchesPointReadScope(point, req))
            .filter(point => isPointVisibleInMode(point, viewMode));
        exportPoints = await resolveAndFilterTags(exportPoints, req.query);
        // A selected export must not mark the whole database's dashboard calibration as complete.
        if (viewMode === 'construction') await hydratePointStatusChangedDates(exportPoints, { persist: false });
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
        const workloadPrices = viewMode === 'acceptance' ? await getWorkloadPrices() : null;
        const exportData = exportPoints.map(point => {
            const tags = point.tags.map(tag => tag.name).join('、');
            const mediaColumns = buildPointMediaExportColumns(
                mediaByPointId[String(point._id)] || [],
                { includeAcceptance: viewMode === 'acceptance' }
            );

            if (viewMode === 'acceptance') {
                return {
                    serial_id: point.serial_id || '',
                    name: point.name,
                    tags,
                    progress: getAcceptanceStatusLabel(point.acceptance_status),
                    batch: point.batch || '',
                    acceptance_issue: point.acceptance_issue || '',
                    lng: point.lng,
                    lat: point.lat,
                    reporter: point.reporter || '',
                    remark: point.remark || '',
                    completed_at: normalizeCompletedAtValue(point.completed_at),
                    accepted_at: normalizeCompletedAtValue(point.accepted_at),
                    rectified_at: normalizeCompletedAtValue(point.rectified_at),
                    ...mediaColumns,
                    ...buildAcceptanceWorkloadExportColumns(point.acceptance_workload),
                    construction_fee: calculateConstructionFee(point.acceptance_workload, workloadPrices)
                };
            }

            return {
                serial_id: point.serial_id || '',
                name: point.name,
                tags,
                color: point.color,
                urgency: resolveUrgencyForColor(point.color, point.urgency),
                lng: point.lng,
                lat: point.lat,
                reporter: point.reporter || '',
                remark: point.remark || '',
                created_at: point.created_at || null,
                status_changed_at: getConstructionExportStatusTime(point),
                completed_at: normalizeCompletedAtValue(point.completed_at),
                ...mediaColumns,
                ...buildConstructionMaterialsExportColumns(point.construction_materials)
            };
        });

        // Set headers for file download
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Content-Disposition', `attachment; filename=points_export_${Date.now()}.json`);
        res.json(exportData);
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
}
router.get('/export', requireRole('advanced', 'admin'), exportPoints);
router.get('/console/export', requireRole('advanced', 'admin'), scopeConsoleRegions, exportPoints);

// Get point by ID with images; shared by acceptance workload quick fill.
async function sendPointDetail(req, res, requireVisible = false) {
    try {
        const { id } = req.params;
        const viewMode = getRequestedViewMode(req);
        const readPolicy = await checkModeRead({ user: req.user, mode: viewMode });
        if (!readPolicy.allowed) {
            return sendPolicyDenial(res, readPolicy);
        }

        const storedPoint = await points.findOne({ _id: id });
        if (!storedPoint) {
            return res.status(404).json({ error: 'Point not found' });
        }

        await hydratePointCompletionDates([storedPoint]);
        const point = normalizePointRecord(storedPoint);
        if (!isPointAccessibleToUser(point, req.user) || (requireVisible && !isPointVisibleInMode(point, viewMode))) {
            return res.status(404).json({ error: 'Point not found' });
        }

        const creator = await users.findOne({ _id: point.creator_id });
        const pointImages = await images.find({ point_id: id }).sort({ created_at: 1 });
        const { beforeImages, afterImages, acceptanceImages, rectificationImages } = groupPointMediaByStage(pointImages);
        const workloadPrices = viewMode === 'acceptance' && isPointVisibleInMode(point, viewMode)
            ? await getWorkloadPrices() : null;

        res.json({
            id: point._id,
            serial_id: point.serial_id || '',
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
            batch: point.batch || '',
            ...pointTags(point, await getTagIndex()),
            acceptance_issue: point.acceptance_issue || '',
            acceptance_workload: point.acceptance_workload,
            construction_materials: point.construction_materials,
            ...(workloadPrices && { construction_fee: calculateConstructionFee(point.acceptance_workload, workloadPrices) }),
            creator_id: point.creator_id,
            creator_name: creator ? creator.username : 'Unknown user',
            created_at: point.created_at,
            completed_at: normalizeCompletedAtValue(point.completed_at),
            status_changed_at: normalizeStatusChangedAt(point.status_changed_at, point.created_at),
            status_changed_by: point.status_changed_by || '',
            acceptance_changed_at: normalizeStatusChangedAt(point.acceptance_changed_at, point.created_at),
            acceptance_changed_by: point.acceptance_changed_by || '',
            images: beforeImages,
            before_images: beforeImages,
            after_images: afterImages,
            acceptance_images: acceptanceImages,
            rectification_images: rectificationImages
        });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
}

router.get('/:id', requireAuth, (req, res) => sendPointDetail(req, res));

router.put('/:id/acceptance-issue', requireAuth, async (req, res) => {
    const mode = 'construction';
    if (req.query.view_mode !== mode) {
        return res.status(400).json({ error: '仅施工模式可快捷保存验收问题' });
    }
    const issue = req.body?.acceptance_issue;
    if (typeof issue !== 'string' || issue.length > 2000 || Object.keys(req.body).length !== 1) {
        return res.status(400).json({ error: '只能提交验收问题文本（最多 2000 字符）' });
    }
    try {
        const readPolicy = await checkModeRead({ user: req.user, mode });
        if (!readPolicy.allowed) return sendPolicyDenial(res, readPolicy);
        const writePolicy = await checkPointWrite({ user: req.user, mode, operation: 'update', body: req.body });
        if (!writePolicy.allowed) return sendPolicyDenial(res, writePolicy);
        const { id } = req.params;
        const stored = await points.findOne({ _id: id });
        const point = normalizePointRecord(stored);
        if (!point || !isPointVisibleInMode(point, mode) || !isPointAccessibleToUser(point, req.user)) {
            return res.status(404).json({ error: 'Point not found' });
        }
        const conflict = () => res.status(409).json({ error: '点位状态或验收问题已变化，请刷新详情后再操作' });
        if (point.acceptance_status !== 'rectification_required') return conflict();
        const value = normalizeAcceptanceIssue(issue);
        if (value === point.acceptance_issue) return sendPointDetail(req, res, true);

        // Do not save over an intervening edit or after the point leaves the eligible scope.
        const query = { _id: id };
        for (const key of ['acceptance_issue', 'acceptance_status', 'visible_in_construction', 'region']) {
            query[key] = stored[key] === undefined ? { $exists: false } : stored[key];
        }
        if (!await points.update(query, { $set: { acceptance_issue: value } })) return conflict();
        await addLog(LOG_TYPES.POINT_UPDATE, req.user.id, req.user.username, {
            point_id: id, point_name: point.name, region: point.region,
            changes: { acceptance_issue: { from: point.acceptance_issue, to: value } }
        });
        return sendPointDetail(req, res, true);
    } catch {
        return res.status(500).json({ error: 'Internal server error' });
    }
});

router.put('/:id/acceptance-workload', requireAuth, async (req, res) => {
    const viewMode = 'acceptance';
    if (req.query.view_mode !== viewMode || getRequestedViewMode(req) !== viewMode) {
        return res.status(400).json({ error: '仅验收模式可补填验收工作量' });
    }
    try {
        const readPolicy = await checkModeRead({ user: req.user, mode: viewMode });
        if (!readPolicy.allowed) return sendPolicyDenial(res, readPolicy);
        if (req.user.permissions?.acceptance?.acceptance_workload_quick_fill !== true) {
            return sendPolicyDenial(res, { error: '没有补填验收工作量的权限' });
        }
        if (!req.body || !Object.hasOwn(req.body, 'acceptance_workload') ||
            Object.keys(req.body).some(k => !['acceptance_workload', 'construction_materials'].includes(k))) {
            return res.status(400).json({ error: '只能提交验收工作量和施工材料' });
        }
        let workload;
        try {
            const rawWorkload = req.body.acceptance_workload;
            if (Object.values(rawWorkload ?? {}).some(value => value !== null && typeof value === 'object')) {
                throw new Error('Workload values must be scalar');
            }
            workload = normalizeAcceptanceWorkload(rawWorkload);
        } catch {
            return res.status(400).json({ error: '验收工作量格式不正确，请填写 0 到 9999.999 的数字（最多三位小数）' });
        }
        let materials;
        if (Object.hasOwn(req.body, 'construction_materials')) {
            try {
                materials = normalizeConstructionMaterials(req.body.construction_materials);
            } catch {
                return res.status(400).json({ error: INVALID_CONSTRUCTION_MATERIALS });
            }
        }
        const { id } = req.params;
        const stored = await points.findOne({ _id: id });
        const point = normalizePointRecord(stored);
        if (!point || !isPointVisibleInMode(point, viewMode) || !isPointAccessibleToUser(point, req.user)) {
            return res.status(404).json({ error: 'Point not found' });
        }
        const conflict = () => res.status(409).json({ error: '点位、验收工作量或施工材料已变化，请刷新详情后再操作' });
        if (Object.keys(point.acceptance_workload).length) return conflict();

        // Compare stored fields atomically, so concurrent submissions cannot overwrite one another.
        const query = { _id: id };
        for (const key of ['acceptance_workload', 'visible_in_acceptance', 'visible_in_construction', 'color', 'region']) {
            query[key] = stored[key] === undefined ? { $exists: false } : stored[key];
        }
        const values = {}, changes = {};
        if (Object.keys(workload).length) {
            values.acceptance_workload = workload;
            values.workload_reviewed_normal = false;
            changes.acceptance_workload = { from: {}, to: workload };
        }
        if (materials && !isDeepStrictEqual(materials, point.construction_materials)) {
            query.construction_materials = stored.construction_materials === undefined
                ? { $exists: false } : stored.construction_materials;
            values.construction_materials = materials;
            changes.construction_materials = { from: point.construction_materials, to: materials };
        }
        if (!Object.keys(values).length) {
            return res.status(400).json({ error: '请填写验收工作量或修改施工材料' });
        }
        if (!await points.update(query, { $set: values })) return conflict();
        await addLog(LOG_TYPES.POINT_UPDATE, req.user.id, req.user.username, {
            point_id: id, point_name: point.name, region: point.region, changes
        });
        return sendPointDetail(req, res, true);
    } catch (err) {
        return res.status(500).json({ error: 'Internal server error' });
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
router.post('/', requireRole('normal', 'advanced', 'admin'), handlePointCreateMedia, requireMutableViewMode, async (req, res) => {
    const beforeFiles = req.files || [];
    let createdPoint = false;
    let pendingPointId;
    try {
        const viewMode = getRequestedViewMode(req);
        const createPolicy = await checkPointWrite({
            user: req.user,
            mode: viewMode,
            operation: 'create',
            body: req.body,
            defaultRegion: getRequestRegionConfig(req.user).default_region
        });
        if (!createPolicy.allowed) {
            return sendPolicyDenial(res, createPolicy);
        }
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

        const missing = viewMode === 'construction' && !beforeFiles.length ? ['before'] : [];
        if (missing.length && !canForcePointRequirements(req)) return sendPointRequirements(req, res, missing);
        if (beforeFiles.length) {
            const mediaPolicy = await checkMediaStage({ user: req.user, mode: viewMode, action: 'upload_media', stage: 'before' });
            if (!mediaPolicy.allowed) return sendPolicyDenial(res, { ...mediaPolicy, code: 'ROLE_MEDIA_DENIED' });
            const sizeError = beforeFiles.map(getMediaSizeError).find(Boolean);
            if (sizeError) return res.status(400).json({ error: sizeError });
        }

        const createdAt = new Date();
        const modeFields = buildPointCreateModeFields({ viewMode, color: constructionFields.color });
        const acceptanceWorkload = normalizeAcceptanceWorkload(req.body.acceptance_workload || {});
        let constructionMaterials;
        try {
            constructionMaterials = normalizeConstructionMaterials(req.body.construction_materials);
        } catch {
            return res.status(400).json({ error: INVALID_CONSTRUCTION_MATERIALS });
        }
        const tagIndex = await getTagIndex();
        const { tag_ids = [] } = req.body;
        const region = resolvePointRegionForRequest(req, req.body.region);
        const tagError = selectionError(tag_ids, tagIndex, region);
        if (tagError) return res.status(400).json({ error: tagError });
        const serialId = await allocatePointSerialId(createdAt);

        // 先落整改前附件，再让点位对外可见；失败时回滚暂存记录和文件。
        if (beforeFiles.length) {
            pendingPointId = crypto.randomUUID();
            const mediaRecords = await Promise.all(beforeFiles.map(async file => ({
                point_id: pendingPointId,
                filename: file.filename,
                md5: await calculateFileMD5(file.path),
                stage: 'before',
                created_at: createdAt
            })));
            await images.insert(mediaRecords);
        }
        const newPoint = await points.insert({
            ...(pendingPointId ? { _id: pendingPointId } : {}),
            name,
            serial_id: serialId,
            color: constructionFields.color,
            urgency: constructionFields.urgency,
            lng: parsedLng,
            lat: parsedLat,
            reporter: req.body.reporter || '',
            remark: req.body.remark || '',
            region,
            creator_id: req.user.id,
            created_at: createdAt,
            completed_at: constructionFields.completed_at,
            status_changed_at: createdAt,
            urgency_changed_at: null,
            status_changed_by: req.user.username || '',
            acceptance_changed_at: createdAt,
            acceptance_changed_by: req.user.username || '',
            ...modeFields,
            batch: normalizeBatch(req.body.batch),
            tag_ids,
            acceptance_issue: '',
            acceptance_workload: acceptanceWorkload,
            construction_materials: constructionMaterials
        });
        createdPoint = true;

        // Log with detailed info
        await addLog(LOG_TYPES.POINT_CREATE, req.user.id, req.user.username, {
            point_id: newPoint._id,
            region: newPoint.region,
            point_name: name,
            lng: parsedLng,
            lat: parsedLat,
            color: constructionFields.color,
            urgency: constructionFields.urgency,
            reporter: req.body.reporter,
            remark: req.body.remark,
            view_mode: viewMode,
            ...(beforeFiles.length ? { before_media_count: beforeFiles.length } : {}),
            ...(missing.length ? { forced_requirements: missing } : {})
        });

        res.status(201).json({
            id: newPoint._id,
            serial_id: newPoint.serial_id || '',
            name: newPoint.name,
            color: newPoint.color,
            urgency: newPoint.urgency,
            lng: newPoint.lng,
            lat: newPoint.lat,
            acceptance_status: newPoint.acceptance_status,
            visible_in_acceptance: newPoint.visible_in_acceptance,
            visible_in_construction: newPoint.visible_in_construction,
            region: newPoint.region,
            batch: newPoint.batch || '',
            ...pointTags(newPoint, tagIndex),
            acceptance_issue: newPoint.acceptance_issue || '',
            acceptance_workload: newPoint.acceptance_workload,
            construction_materials: newPoint.construction_materials,
            creator_id: newPoint.creator_id,
            created_at: newPoint.created_at,
            completed_at: normalizeCompletedAtValue(newPoint.completed_at),
            status_changed_at: normalizeStatusChangedAt(newPoint.status_changed_at, newPoint.created_at),
            status_changed_by: newPoint.status_changed_by || '',
            acceptance_changed_at: normalizeStatusChangedAt(newPoint.acceptance_changed_at, newPoint.created_at),
            acceptance_changed_by: newPoint.acceptance_changed_by || ''
        });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        if (!createdPoint && beforeFiles.length) {
            if (pendingPointId) {
                await images.remove({ point_id: pendingPointId }, { multi: true })
                    .catch(err => console.error('Failed rolling back point creation media:', err.code));
            }
            await discardCreateMedia(beforeFiles);
        }
    }
});


// Batch import points (advanced user and above)
router.post('/batch', requireRole('normal', 'advanced', 'admin'), requireMutableViewMode, async (req, res) => {
    try {
        const viewMode = getRequestedViewMode(req);
        const { points: pointsData } = req.body;

        if (!Array.isArray(pointsData) || pointsData.length === 0) {
            return res.status(400).json({ error: 'points must be a non-empty array' });
        }

        // 逐条按角色字段权限校验：任一条目包含越权字段则整批拒绝，避免“部分静默丢弃”。
        const importDefaultRegion = getRequestRegionConfig(req.user).default_region;
        for (let i = 0; i < pointsData.length; i++) {
            const importPolicy = await checkPointWrite({
                user: req.user,
                mode: viewMode,
                operation: 'create',
                body: { ...pointsData[i], region: getRegionFromImportedPoint(pointsData[i]) },
                defaultRegion: importDefaultRegion
            });
            if (!importPolicy.allowed) {
                return res.status(403).json({
                    error: importPolicy.error,
                    code: importPolicy.code,
                    denied_fields: importPolicy.denied_fields,
                    index: i
                });
            }
        }

        const missing = viewMode === 'construction' ? ['before'] : [];
        if (missing.length && !canForcePointRequirements(req)) {
            return sendPointRequirements(req, res, missing, '施工批量导入不包含整改前附件。');
        }

        // Get existing points for duplicate check
        const existingPoints = await points.find({});
        const existingCoords = new Set(
            existingPoints
                .filter(p => Number.isFinite(p.lng) && Number.isFinite(p.lat))
                .map(p => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`)
        );

        const importedRegions = [];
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

            const batchValue = viewMode === 'acceptance' ? acceptanceImportFields.batch : p.batch;
            const acceptanceIssueValue = viewMode === 'acceptance'
                && modeFields.acceptance_status === 'rectification_required'
                ? acceptanceImportFields.acceptance_issue
                : '';

            const serialId = await allocatePointSerialId(createdAt);

            const newPoint = await points.insert({
                name: p.name,
                serial_id: serialId,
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
                status_changed_at: createdAt,
                urgency_changed_at: null,
                status_changed_by: req.user.username || '',
                acceptance_changed_at: createdAt,
                acceptance_changed_by: req.user.username || '',
                ...modeFields,
                batch: normalizeBatch(batchValue),
                acceptance_issue: normalizeAcceptanceIssue(acceptanceIssueValue),
                acceptance_workload: acceptanceImportFields.acceptance_workload
            });
            importedRegions.push(newPoint.region);

            // Add to existing coords to prevent duplicates within same import
            existingCoords.add(coordKey);
        }

        // Log
        await addLog(LOG_TYPES.POINT_BATCH_IMPORT, req.user.id, req.user.username, {
            imported_count: importedRegions.length,
            skipped_count: skipped.length,
            error_count: errors.length,
            region_breakdown: summarizeLogRegions(importedRegions, 'imported_count', { view_mode: viewMode }),
            ...(missing.length && importedRegions.length ? { forced_requirements: missing } : {})
        });

        res.json({
            success: true,
            imported_count: importedRegions.length,
            skipped_count: skipped.length,
            skipped,
            errors
        });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Batch delete points (advanced user and above)
router.delete('/batch', requireRole('normal', 'advanced', 'admin'), requireMutableViewMode, async (req, res) => {
    try {
        const { ids } = req.body;

        if (!Array.isArray(ids) || ids.length === 0) {
            return res.status(400).json({ error: 'ids must be a non-empty array' });
        }

        const batchDeleteMode = getRequestedViewMode(req);
        const deletePolicy = await checkPointDelete({ user: req.user, mode: batchDeleteMode });
        if (!deletePolicy.allowed) {
            return sendPolicyDenial(res, deletePolicy);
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
            deleted_count: deletedCount,
            requested_count: targetIds.length,
            region_breakdown: summarizeLogRegions(pointsToDelete.map(point => point.region), 'deleted_count')
        });

        res.json({ success: true, deleted_count: deletedCount });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Operational administrators can update selected points, subject to field permissions.
router.put('/batch/status', requireOperationsAdmin, async (req, res) => {
    try {
        const viewMode = getRequestedViewMode(req);
        const { ids, color, urgency, acceptance_status, batch } = req.body;

        if (!Array.isArray(ids) || ids.length === 0) {
            return res.status(400).json({ error: 'ids must be a non-empty array' });
        }

        const statusInput = {};
        if (viewMode === 'acceptance') {
            const normalizedAcceptanceStatus = normalizeAcceptanceStatusFilter(acceptance_status);
            if (normalizedAcceptanceStatus) {
                statusInput.acceptance_status = normalizedAcceptanceStatus;
            }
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
        }

        // 批量修改批次（验收/施工模式均支持，独立于其他字段）
        if (hasBatchStatusValue(batch)) {
            statusInput.batch = String(batch || '').trim();
        }

        // 至少需要一项要修改的字段
        if (viewMode === 'acceptance') {
            if (statusInput.acceptance_status === undefined && statusInput.batch === undefined) {
                return res.status(400).json({ error: '请至少选择一项要修改的状态或批次' });
            }
        } else {
            if (statusInput.color === undefined && statusInput.urgency === undefined && statusInput.batch === undefined) {
                return res.status(400).json({ error: 'No status updates provided' });
            }
        }

        // 字段级权限校验（该路由仍限管理员，此处为纵深防御：按模式逐字段拒绝）
        const statusPolicy = await checkPointWrite({
            user: req.user,
            mode: viewMode,
            operation: 'update',
            body: statusInput
        });
        if (!statusPolicy.allowed) {
            return sendPolicyDenial(res, statusPolicy);
        }

        const targetIds = [...new Set(ids.filter(Boolean).map(id => String(id)))];
        if (targetIds.length === 0) {
            return res.status(400).json({ error: 'ids must be a non-empty array' });
        }

        const now = new Date();
        const updatedIds = [];
        const colorChanges = [];
        const urgencyChanges = [];
        const pending = [];
        const missing = new Set();
        let incompleteCount = 0;

        for (const id of targetIds) {
            const point = normalizePointRecord(await points.findOne({ _id: id }));
            if (!point || !isPointAccessibleToUser(point, req.user)) {
                continue;
            }

            const updates = buildBatchStatusUpdates(point, statusInput, viewMode, now, req.user.username);
            if (Object.keys(updates).length === 0) {
                continue;
            }
            const pointMissing = await getProgressRequirements(point, updates);
            if (pointMissing.length) {
                incompleteCount++;
                pointMissing.forEach(key => missing.add(key));
            }
            pending.push({ point, updates });
        }
        if (missing.size && !canForcePointRequirements(req)) {
            return sendPointRequirements(req, res, [...missing], `${incompleteCount} 个点位不符合保存条件：`);
        }
        for (const { point, updates } of pending) {
            if (updates.color !== undefined && updates.color !== point.color) {
                colorChanges.push({ point_id: point._id, from: point.color, to: updates.color });
            }
            if (updates.urgency_changed_at) {
                urgencyChanges.push({ point_id: point._id, from: resolveUrgencyForColor(point.color, point.urgency), to: updates.urgency });
            }

            await points.update({ _id: point._id }, { $set: updates });
            updatedIds.push(point._id);
        }

        const statusDetails = {
            view_mode: viewMode,
            color: statusInput.color,
            urgency: statusInput.urgency,
            acceptance_status: statusInput.acceptance_status,
            ...(statusInput.batch !== undefined && { batch: statusInput.batch })
        };
        await addLog(LOG_TYPES.POINT_BATCH_STATUS_UPDATE, req.user.id, req.user.username, {
            updated_count: updatedIds.length,
            requested_count: targetIds.length,
            ...statusDetails,
            color_changes: colorChanges,
            urgency_changes: urgencyChanges,
            region_breakdown: summarizeLogRegions(pending.map(({ point }) => point.region), 'updated_count', statusDetails),
            ...(missing.size ? { forced_requirements: [...missing], forced_count: incompleteCount } : {})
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

// 查询某个批次关联的点位数量（用于删除批次前的迁移提示）
router.get('/batch/usage', requireSuperAdmin, async (req, res) => {
    try {
        const name = normalizeBatch(req.query.name);
        if (!name) {
            return res.status(400).json({ error: '批次名不能为空' });
        }
        const allPoints = (await points.find({})).map(normalizePointRecord)
            .filter(point => isPointAccessibleToUser(point, req.user));
        const count = allPoints.filter(point => normalizeBatch(point.batch) === name).length;
        res.json({ count });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

// 批量把某个批次的所有点位迁移到另一个批次（用于删除批次时迁移关联点位）
router.put('/batch/migrate', requireSuperAdmin, async (req, res) => {
    try {
        const from = normalizeBatch(req.body.from);
        const to = normalizeBatch(req.body.to);
        if (!from) {
            return res.status(400).json({ error: '源批次不能为空' });
        }

        const migratePolicy = await checkPointWrite({
            user: req.user,
            mode: getRequestedViewMode(req),
            operation: 'update',
            body: { batch: to }
        });
        if (!migratePolicy.allowed) {
            return sendPolicyDenial(res, migratePolicy);
        }

        const allPoints = (await points.find({})).map(normalizePointRecord)
            .filter(point => isPointAccessibleToUser(point, req.user));
        const targets = allPoints.filter(point => normalizeBatch(point.batch) === from);

        for (const point of targets) {
            await points.update({ _id: point._id }, { $set: { batch: to } });
        }

        await addLog(LOG_TYPES.POINT_BATCH_STATUS_UPDATE, req.user.id, req.user.username, {
            from_batch: from,
            to_batch: to,
            updated_count: targets.length,
            region_breakdown: summarizeLogRegions(targets.map(point => point.region), 'updated_count', { from_batch: from, to_batch: to })
        });

        res.json({ success: true, updated_count: targets.length });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Update point (advanced user and above)
router.put('/:id', requireRole('normal', 'advanced', 'admin'), requireMutableViewMode, async (req, res) => {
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

        // 按角色字段权限校验本次修改：越权且值确有变化的字段直接拒绝（不静默丢弃）。
        const updatePolicy = await checkPointWrite({
            user: req.user,
            mode: viewMode,
            operation: 'update',
            body: req.body,
            existingPoint: point,
            defaultRegion: getRequestRegionConfig(req.user).default_region
        });
        if (!updatePolicy.allowed) {
            return sendPolicyDenial(res, updatePolicy);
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
            try {
                updates.acceptance_workload = normalizeAcceptanceWorkload(req.body.acceptance_workload);
                if (!isDeepStrictEqual(updates.acceptance_workload, point.acceptance_workload)) {
                    updates.workload_reviewed_normal = false;
                }
            } catch {
                return res.status(400).json({ error: '验收工作量格式不正确，请填写 0 到 9999.999 的数字（最多三位小数）' });
            }
        }
        if (req.body.construction_materials !== undefined) {
            try {
                updates.construction_materials = normalizeConstructionMaterials(req.body.construction_materials);
            } catch {
                return res.status(400).json({ error: INVALID_CONSTRUCTION_MATERIALS });
            }
        }
        const updateFields = req.user && req.user.permissions
            && req.user.permissions[viewMode]?.update?.fields;
        if (req.body.region !== undefined && req.user
            && (req.user.role === 'admin' || (Array.isArray(updateFields) && updateFields.includes('region')))) {
            updates.region = normalizePointRegion(req.body.region);
        }
        if (req.body.batch !== undefined) {
            updates.batch = normalizeBatch(req.body.batch);
        }
        if (req.body.acceptance_issue !== undefined) {
            updates.acceptance_issue = normalizeAcceptanceIssue(req.body.acceptance_issue);
        }

        const nextColor = updates.color !== undefined ? updates.color : point.color;
        const previousUrgency = resolveUrgencyForColor(point.color, point.urgency);
        if (color !== undefined || urgency !== undefined) {
            const urgencyInput = urgency !== undefined ? urgency : point.urgency;
            updates.urgency = resolveUrgencyForColor(nextColor, urgencyInput);
            if (updates.urgency !== previousUrgency) {
                updates.urgency_changed_at = new Date();
                updates.urgency_changed_by = req.user.username || '';
            }
        }

        Object.assign(
            updates,
            buildPointUpdateModeFields(point, { ...req.body, ...updates }, viewMode)
        );

        // 验收状态非"验收需整改"时，清空验收问题
        if (updates.acceptance_status !== undefined && updates.acceptance_status !== 'rectification_required') {
            updates.acceptance_issue = '';
        }

        const previousColor = String(point.color || '').trim().toLowerCase();
        const normalizedNextColor = normalizeColorValue(nextColor, '');
        // 进度状态发生变化时，记录当前状态的进入时间（用于看板"修改时间"）
        if (normalizedNextColor !== previousColor) {
            updates.status_changed_at = new Date();
            updates.status_changed_by = req.user.username || '';
        }
        // 验收状态发生变化时，记录验收状态的进入时间
        if (updates.acceptance_status !== undefined && updates.acceptance_status !== point.acceptance_status) {
            updates.acceptance_changed_at = new Date();
            updates.acceptance_changed_by = req.user.username || '';
            if (viewMode === 'acceptance' && isAcceptanceDecision(point.acceptance_status, updates.acceptance_status)) {
                updates.accepted_at = updates.acceptance_changed_at;
            }
        }
        if (!isCompletedColor(previousColor) && isCompletedColor(normalizedNextColor)) {
            updates.completed_at = new Date();
        } else if (isCompletedColor(previousColor) && !isCompletedColor(normalizedNextColor)) {
            updates.completed_at = null;
        }

        // 同一编辑表单已标记删除的附件不能用于满足进度要求。
        const pendingDeletes = Array.isArray(req.body.pending_media_delete_ids)
            ? new Set(req.body.pending_media_delete_ids.filter(id => typeof id === 'string')) : undefined;
        const missing = await getProgressRequirements(point, updates, pendingDeletes);
        if (missing.length && !canForcePointRequirements(req)) return sendPointRequirements(req, res, missing);

        const tagIndex = await getTagIndex();
        if (req.body.tag_ids !== undefined) {
            if (!isPointVisibleInMode(point, viewMode)) return res.status(404).json({ error: 'Point not found' });
            const tagError = selectionError(req.body.tag_ids, tagIndex, updates.region ?? point.region);
            if (tagError) return res.status(400).json({ error: tagError });
            updates.tag_ids = req.body.tag_ids;
        } else if (updates.region !== undefined && updates.region !== point.region) {
            updates.tag_ids = [];
        }
        if (Object.keys(updates).length > 0) {
            const guard = { _id: id };
            if (updates.tag_ids !== undefined || updates.region !== undefined) {
                guard.region = storedPoint.region === undefined ? { $exists: false } : storedPoint.region;
            }
            if (!await points.update(guard, { $set: updates })) {
                return res.status(409).json({ error: '点位地域已变化，请刷新后重试' });
            }
        }

        // Track changes for logger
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
            batch: updates.batch !== undefined ? updates.batch : point.batch,
            acceptance_issue: updates.acceptance_issue !== undefined
                ? updates.acceptance_issue
                : point.acceptance_issue,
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
        if (point.batch !== updatedPoint.batch) changes.batch = { from: point.batch, to: updatedPoint.batch };
        if (updates.tag_ids !== undefined) {
            const before = pointTags(point, tagIndex);
            const after = pointTags({ ...point, ...updates }, tagIndex);
            if (before.tag_ids.join(',') !== after.tag_ids.join(',')) {
                changes.tags = { from: before.tags.map(t => t.name), to: after.tags.map(t => t.name) };
            }
        }
        if (point.acceptance_issue !== updatedPoint.acceptance_issue) {
            changes.acceptance_issue = { from: point.acceptance_issue, to: updatedPoint.acceptance_issue };
        }
        if (point.acceptance_status !== updatedPoint.acceptance_status) {
            changes.acceptance_status = { from: point.acceptance_status, to: updatedPoint.acceptance_status };
        }
        if (JSON.stringify(point.acceptance_workload || {}) !== JSON.stringify(updatedPoint.acceptance_workload || {})) {
            changes.acceptance_workload = {
                from: point.acceptance_workload || {},
                to: updatedPoint.acceptance_workload || {}
            };
        }
        if (updates.construction_materials !== undefined
            && JSON.stringify(point.construction_materials) !== JSON.stringify(updates.construction_materials)) {
            changes.construction_materials = { from: point.construction_materials, to: updates.construction_materials };
        }

        await addLog(LOG_TYPES.POINT_UPDATE, req.user.id, req.user.username, {
            point_id: id,
            point_name: point.name,
            region: updatedPoint.region,
            changes: changes,
            ...(missing.length ? { forced_requirements: missing } : {})
        });

        const finalPoint = normalizePointRecord(await points.findOne({ _id: id }));
        const creator = await users.findOne({ _id: finalPoint.creator_id });

        res.json({
            id: finalPoint._id,
            serial_id: finalPoint.serial_id || '',
            name: finalPoint.name,
            color: finalPoint.color,
            urgency: resolveUrgencyForColor(finalPoint.color, finalPoint.urgency),
            lng: finalPoint.lng,
            lat: finalPoint.lat,
            acceptance_status: finalPoint.acceptance_status,
            visible_in_acceptance: finalPoint.visible_in_acceptance,
            visible_in_construction: finalPoint.visible_in_construction,
            region: finalPoint.region,
            batch: finalPoint.batch || '',
            ...pointTags(finalPoint, tagIndex),
            acceptance_issue: finalPoint.acceptance_issue || '',
            acceptance_workload: finalPoint.acceptance_workload,
            construction_materials: finalPoint.construction_materials,
            creator_id: finalPoint.creator_id,
            creator_name: creator ? creator.username : 'Unknown user',
            created_at: finalPoint.created_at,
            completed_at: normalizeCompletedAtValue(finalPoint.completed_at),
            status_changed_at: normalizeStatusChangedAt(finalPoint.status_changed_at, finalPoint.created_at),
            status_changed_by: finalPoint.status_changed_by || '',
            acceptance_changed_at: normalizeStatusChangedAt(finalPoint.acceptance_changed_at, finalPoint.created_at),
            acceptance_changed_by: finalPoint.acceptance_changed_by || ''
        });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Delete point (advanced user and above)
router.delete('/:id', requireRole('normal', 'advanced', 'admin'), requireMutableViewMode, async (req, res) => {
    try {
        const { id } = req.params;

        const point = normalizePointRecord(await points.findOne({ _id: id }));
        if (!point) {
            return res.status(404).json({ error: 'Point not found' });
        }
        if (!isPointAccessibleToUser(point, req.user)) {
            return res.status(404).json({ error: 'Point not found' });
        }

        const deletePointPolicy = await checkPointDelete({
            user: req.user,
            mode: getRequestedViewMode(req)
        });
        if (!deletePointPolicy.allowed) {
            return sendPolicyDenial(res, deletePointPolicy);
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
            point_id: id,
            region: point.region,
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

// The single NeDB process must serialize the capacity check with the insert.
// A capture also has one immutable destination even across simultaneous requests.
const mediaWrites = new Map();
async function serializeUpload(key, action) {
    const prior = mediaWrites.get(key) || Promise.resolve();
    const task = prior.catch(() => {}).then(action);
    mediaWrites.set(key, task);
    try { return await task; }
    finally { if (mediaWrites.get(key) === task) mediaWrites.delete(key); }
}

router.post('/:id/images', requireRole('normal', 'advanced', 'admin'), handleSingleMediaUpload, requireMediaMutationPermission, async (req, res, next) => {
        const capture = req.get('X-Capture-Id');
        if (capture !== undefined && (!UUID.test(capture) ||
            !normalizeMediaStage(req.body.stage || req.query.stage, null) ||
            !['construction', 'acceptance'].includes(req.query.view_mode || req.body.view_mode))) {
            cleanupUploadedFile(req);
            return res.status(400).json({ error: '拍摄标识、模式或照片分区无效' });
        }
        const key = capture && JSON.stringify([req.user.id, capture.toLowerCase()]);
        const save = () => serializeUpload(`point:${req.params.id}`, () => savePointMedia(req, res, key));
        try { return await (key ? serializeUpload(`capture:${key}`, save) : save()); }
        catch (error) { next(error); }
    });

async function savePointMedia(req, res, captureKey) {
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

        // "遗留问题整改"仅在验收模式允许添加（任何进度均可）
        if (stage === 'rectification' && getRequestedViewMode(req) !== 'acceptance') {
            if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
            return res.status(400).json({ error: '仅验收模式可添加遗留问题整改' });
        }

        const mode = getRequestedViewMode(req);
        if (captureKey) {
            if (!isPointVisibleInMode(point, mode) || req.user.must_change_password) {
                cleanupUploadedFile(req);
                return res.status(403).json({ error: '当前无法在该模式上传点位照片' });
            }
            if (!req.file) return res.status(400).json({ error: '缺少水印照片' });
            const prior = await images.findOne({ capture_key: captureKey });
            if (prior) {
                const matches = prior.point_id === id && prior.stage === stage && prior.capture_mode === mode
                    && prior.md5 === await calculateFileMD5(req.file.path);
                cleanupUploadedFile(req);
                if (!matches) return res.status(409).json({ error: '本次拍摄已用于其他照片或分区' });
                if (!fs.existsSync(path.join(__dirname, '../public/uploads', prior.filename))) {
                    return res.status(409).json({ error: '原照片文件不存在，请联系管理员' });
                }
                return res.json({ id: prior._id, filename: prior.filename, stage });
            }
            if (await recycleBin.findOne({ 'media.capture_key': captureKey })) {
                cleanupUploadedFile(req);
                return res.status(409).json({ error: '照片已被删除，不能自动恢复' });
            }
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

        const sizeError = getMediaSizeError(req.file);
        if (sizeError) {
            if (req.file.path && fs.existsSync(req.file.path)) {
                fs.unlinkSync(req.file.path);
            }
            return res.status(400).json({
                error: sizeError
            });
        }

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
            ...(captureKey && { capture_key: captureKey, capture_mode: mode }),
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
            point_name: point.name,
            point_id: id,
            region: point.region,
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
}

// Delete image from point (advanced user and above)
router.delete('/:id/images/:imageId', requireRole('normal', 'advanced', 'admin'), async (req, res) => {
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

        // 验收模式下仅管理员可删媒体；例外："遗留问题整改"(rectification) 允许高级用户删除
        const viewMode = getRequestedViewMode(req);
        const stage = normalizeMediaStage(image.stage);
        const deleteMediaPolicy = await checkMediaStage({
            user: req.user,
            mode: viewMode,
            action: 'delete_media',
            stage
        });
        if (!deleteMediaPolicy.allowed) {
            return sendPolicyDenial(res, { ...deleteMediaPolicy, code: 'ROLE_MEDIA_DENIED' });
        }

        await recycleBin.insert(buildMediaRecycleEntry(image, point, req.user));
        const removed = await images.remove({ _id: imageId });
        if (removed === 0) return res.status(404).json({ error: 'Media not found' });

        // Determine media type for logging
        const ext = path.extname(image.filename).slice(1).toLowerCase();
        const mediaType = ALLOWED_VIDEO_EXTENSIONS.has(ext) ? 'Video' : 'Image';
        if (viewMode === 'acceptance' && stage === 'rectification' && ALLOWED_IMAGE_EXTENSIONS.has(ext)) {
            await points.update({ _id: id }, { $max: { rectified_at: new Date() } });
        }

        // Log media delete
        await addLog(LOG_TYPES.MEDIA_DELETE, req.user.id, req.user.username, {
            point_name: point ? point.name : 'Unknown point',
            point_id: id,
            region: point.region,
            media_type: mediaType,
            media_stage: stage,
            view_mode: viewMode,
            filename: image.filename
        });

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;
module.exports.listPoints = listPoints;
