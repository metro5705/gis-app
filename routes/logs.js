const express = require('express');
const { logs } = require('../db/database');
const { requireRole } = require('../middleware/auth');
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

const router = express.Router();
const LOG_ARCHIVE_TRIGGER_COUNT = 1000;
const LOG_RETAIN_COUNT = 500;
const LOG_ARCHIVE_DIR = path.join(__dirname, '../logs');

// Log action types
const LOG_TYPES = {
    LOGIN: 'login',
    LOGOUT: 'logout',
    POINT_CREATE: 'point_create',
    POINT_UPDATE: 'point_update',
    POINT_DELETE: 'point_delete',
    POINT_BATCH_IMPORT: 'point_batch_import',
    POINT_BATCH_DELETE: 'point_batch_delete',
    POINT_BATCH_STATUS_UPDATE: 'point_batch_status_update',
    MEDIA_UPLOAD: 'media_upload',
    MEDIA_DELETE: 'media_delete',
    USER_CREATE: 'user_create',
    USER_UPDATE: 'user_update',
    USER_DELETE: 'user_delete',
    SETTINGS_UPDATE: 'settings_update'
};

function sanitizeIp(ip) {
    if (!ip) return '';
    const raw = String(ip).split(',')[0].trim();
    return raw.replace(/^::ffff:/i, '');
}

function ensureLogArchiveDir() {
    if (!fs.existsSync(LOG_ARCHIVE_DIR)) {
        fs.mkdirSync(LOG_ARCHIVE_DIR, { recursive: true });
    }
}

function padNumber(value) {
    return String(value).padStart(2, '0');
}

function formatArchiveTimestamp(value) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
        return '';
    }

    return [
        date.getFullYear(),
        padNumber(date.getMonth() + 1),
        padNumber(date.getDate())
    ].join('') + '_' + [
        padNumber(date.getHours()),
        padNumber(date.getMinutes()),
        padNumber(date.getSeconds())
    ].join('');
}

function formatDateTime(value) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
        return '';
    }

    return [
        date.getFullYear(),
        padNumber(date.getMonth() + 1),
        padNumber(date.getDate())
    ].join('-') + ' ' + [
        padNumber(date.getHours()),
        padNumber(date.getMinutes()),
        padNumber(date.getSeconds())
    ].join(':');
}

function formatLogTypeLabel(type) {
    const typeLabels = {
        login: '用户登录',
        logout: '用户登出',
        point_create: '创建点位',
        point_update: '更新点位',
        point_delete: '删除点位',
        point_batch_import: '批量导入',
        point_batch_delete: '批量删除',
        point_batch_status_update: '批量修改',
        media_upload: '上传媒体',
        media_delete: '删除媒体',
        user_create: '创建用户',
        user_update: '更新用户',
        user_delete: '删除用户',
        settings_update: '系统设置'
    };
    return typeLabels[type] || type || '';
}

function formatColorLabel(color) {
    const colorLabels = {
        green: '已完工',
        yellow: '待割接',
        red: '无法完工',
        blue: '待施工'
    };
    return colorLabels[color] || color || '';
}

function formatUrgencyLabel(urgency) {
    const urgencyLabels = {
        urgent: '建设派单',
        important: '维护派单',
        minor: '待派单',
        none: '待派单',
        deferred: '待派单',
        temporary: '待派单'
    };
    return urgencyLabels[urgency] || urgency || '';
}

function formatAcceptanceStatusLabel(status) {
    const statusLabels = {
        pending_acceptance: '待验收',
        rectification_required: '验收需整改',
        accepted: '验收通过'
    };
    return statusLabels[status] || status || '';
}

function formatMediaStage(stage) {
    if (stage === 'after') return '整改后';
    if (stage === 'before') return '整改前';
    return stage || '';
}

function stringifyValue(value) {
    if (value === undefined || value === null) return '';
    if (value instanceof Date) return formatDateTime(value);
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
}

function formatLogDetails(details = {}) {
    const parts = [];

    if (details.point_name) parts.push(`点位: ${details.point_name}`);
    if (details.lng !== undefined && details.lat !== undefined) {
        parts.push(`经纬度: ${details.lng}, ${details.lat}`);
    }
    if (details.color) parts.push(`进度: ${formatColorLabel(details.color)}`);
    if (details.urgency) parts.push(`派单状态: ${formatUrgencyLabel(details.urgency)}`);
    if (details.media_type) parts.push(`类型: ${details.media_type}`);
    if (details.media_stage) parts.push(`阶段: ${formatMediaStage(details.media_stage)}`);
    if (details.media_count !== undefined) parts.push(`媒体数: ${details.media_count}`);
    if (details.imported_count !== undefined) parts.push(`导入: ${details.imported_count}`);
    if (details.deleted_count !== undefined) parts.push(`删除: ${details.deleted_count}`);
    if (details.updated_count !== undefined) parts.push(`修改: ${details.updated_count}`);
    if (details.acceptance_status) parts.push(`验收进度: ${formatAcceptanceStatusLabel(details.acceptance_status)}`);
    if (details.error_count !== undefined) parts.push(`失败: ${details.error_count}`);
    if (details.ip) parts.push(`IP: ${sanitizeIp(details.ip)}`);
    if (details.changes) parts.push(`变更: ${JSON.stringify(details.changes)}`);

    return parts.join(', ');
}

function buildArchiveRows(logEntries) {
    return (logEntries || []).map(log => {
        const details = log.details || {};
        return {
            '记录ID': log._id || '',
            '时间': formatDateTime(log.created_at),
            '类型编码': log.type || '',
            '类型名称': formatLogTypeLabel(log.type),
            '用户ID': log.user_id || '',
            '用户名': log.username || '',
            'IP': sanitizeIp(details.ip),
            '点位名称': details.point_name || '',
            '进度': formatColorLabel(details.color),
            '派单状态': formatUrgencyLabel(details.urgency),
            '媒体类型': details.media_type || '',
            '媒体阶段': formatMediaStage(details.media_stage),
            '媒体数': details.media_count !== undefined ? details.media_count : '',
            '导入数量': details.imported_count !== undefined ? details.imported_count : '',
            '删除数量': details.deleted_count !== undefined ? details.deleted_count : '',
            '修改数量': details.updated_count !== undefined ? details.updated_count : '',
            '失败数量': details.error_count !== undefined ? details.error_count : '',
            '详情摘要': formatLogDetails(details),
            '详情JSON': stringifyValue(details)
        };
    });
}

async function archiveOldLogsIfNeeded() {
    const count = await logs.count({});
    if (count < LOG_ARCHIVE_TRIGGER_COUNT) {
        return;
    }

    const archiveCount = count - LOG_RETAIN_COUNT;
    if (archiveCount <= 0) {
        return;
    }

    const archivedLogs = await logs.find({})
        .sort({ created_at: 1 })
        .limit(archiveCount);

    if (!archivedLogs.length) {
        return;
    }

    ensureLogArchiveDir();

    const archiveRows = buildArchiveRows(archivedLogs);
    const workbook = XLSX.utils.book_new();
    const worksheet = XLSX.utils.json_to_sheet(archiveRows);
    worksheet['!cols'] = [
        { wch: 16 }, { wch: 20 }, { wch: 18 }, { wch: 16 }, { wch: 18 }, { wch: 16 },
        { wch: 18 }, { wch: 22 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 },
        { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 40 }, { wch: 80 }
    ];
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Logs');

    const firstTime = archivedLogs[0] ? formatArchiveTimestamp(archivedLogs[0].created_at) : formatArchiveTimestamp(new Date());
    const lastTime = archivedLogs[archivedLogs.length - 1]
        ? formatArchiveTimestamp(archivedLogs[archivedLogs.length - 1].created_at)
        : firstTime;
    const archiveFileName = `archive_${firstTime}_${lastTime}_${archivedLogs.length}.xlsx`;
    const archivePath = path.join(LOG_ARCHIVE_DIR, archiveFileName);

    XLSX.writeFile(workbook, archivePath);
    await logs.remove({ _id: { $in: archivedLogs.map(log => log._id) } }, { multi: true });
}

// Log helper function (exported for use in other routes)
async function addLog(type, userId, username, details = {}) {
    try {
        const safeDetails = { ...(details || {}) };
        if (safeDetails.ip) {
            safeDetails.ip = sanitizeIp(safeDetails.ip);
        }

        await logs.insert({
            type,
            user_id: userId,
            username,
            details: safeDetails,
            created_at: new Date()
        });

        await archiveOldLogsIfNeeded();
    } catch (err) {
        console.error('Failed to add log:', err);
    }
}

// Get logs (admin only)
router.get('/', requireRole('admin'), async (req, res) => {
    try {
        const { page = 1, limit = 20, type } = req.query;
        const skip = (parseInt(page) - 1) * parseInt(limit);

        const query = type ? { type } : {};
        const allLogs = await logs.find(query)
            .sort({ created_at: -1 })
            .skip(skip)
            .limit(parseInt(limit));

        const total = await logs.count(query);

        res.json({
            logs: allLogs.map(log => ({
                id: log._id,
                type: log.type,
                user_id: log.user_id,
                username: log.username,
                details: log.details,
                created_at: log.created_at
            })),
            total,
            page: parseInt(page),
            limit: parseInt(limit),
            pages: Math.ceil(total / parseInt(limit))
        });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

module.exports = router;
module.exports.addLog = addLog;
module.exports.LOG_TYPES = LOG_TYPES;
