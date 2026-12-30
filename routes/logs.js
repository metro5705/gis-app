const express = require('express');
const { logs } = require('../db/database');
const { requireOperationsAdmin } = require('../middleware/auth');
const { isSuperAdmin } = require('../lib/admin-access');
const { scopeConsoleRegions, matchesConsoleRegion } = require('../lib/console-region-scope');
const { ACCEPTANCE_WORKLOAD_FIELDS } = require('../lib/acceptance-workload');
const { formatSettingsAudit } = require('../lib/settings-audit');
const { invalidateStatusChangeArchive } = require('../lib/status-change-archive');
const { randomUUID } = require('node:crypto');
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

const ACCEPTANCE_WORKLOAD_LABELS = Object.fromEntries(
    ACCEPTANCE_WORKLOAD_FIELDS.map(field => [field.key, field.label])
);

const router = express.Router();
const LOG_ARCHIVE_TRIGGER_COUNT = 10_000;
const LOG_ARCHIVE_BATCH_SIZE = 1_000;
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
    if (stage === 'acceptance') return '验收';
    if (stage === 'rectification') return '遗留问题整改';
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

    if (details.region) parts.push(`地域: ${details.region}`);
    if (details.point_name) parts.push(`点位: ${details.point_name}`);
    if (details.lng !== undefined && details.lat !== undefined) {
        parts.push(`经纬度: ${details.lng}, ${details.lat}`);
    }
    if (details.color) parts.push(`进度: ${formatColorLabel(details.color)}`);
    if (details.urgency) parts.push(`派单状态: ${formatUrgencyLabel(details.urgency)}`);
    if (details.media_type) parts.push(`类型: ${details.media_type}`);
    if (details.media_stage) parts.push(`阶段: ${formatMediaStage(details.media_stage)}`);
    if (details.media_count !== undefined) parts.push(`媒体数: ${details.media_count}`);
    if (details.from_batch) parts.push(`批次迁移: ${details.from_batch} → ${details.to_batch || '未指定'}`);
    if (details.imported_count !== undefined) parts.push(`导入: ${details.imported_count}`);
    if (details.deleted_count !== undefined) parts.push(`删除: ${details.deleted_count}`);
    if (details.updated_count !== undefined) parts.push(`修改: ${details.updated_count}`);
    if (details.acceptance_status) parts.push(`验收进度: ${formatAcceptanceStatusLabel(details.acceptance_status)}`);
    if (details.error_count !== undefined) parts.push(`失败: ${details.error_count}`);
    if (details.ip) parts.push(`IP: ${sanitizeIp(details.ip)}`);
    if (details.os) parts.push(`系统: ${details.os}`);
    if (details.browser) parts.push(`浏览器: ${details.browser}`);
    if (details.client_version) parts.push(`客户端: ${details.client_version}`);
    const changesText = formatChanges(details.changes);
    if (changesText) parts.push(changesText);

    return parts.join(', ');
}

const CHANGE_FIELD_LABELS = {
    name: '名称',
    color: '进度',
    urgency: '派单状态',
    lng: '经度',
    lat: '纬度',
    reporter: '上报人',
    remark: '备注',
    region: '区域',
    tags: '标签',
    acceptance_status: '验收状态',
    acceptance_workload: '验收工作量',
    workload_reviewed_normal: '施工费已标记正常',
    visible_in_acceptance: '验收可见',
    visible_in_construction: '施工可见'
};

// 验收工作量变更：仅列出发生变化的字段（标签: 旧值 → 新值）
function formatAcceptanceWorkloadDiff(from, to) {
    const fromMap = from && typeof from === 'object' ? from : {};
    const toMap = to && typeof to === 'object' ? to : {};
    const keys = new Set([...Object.keys(fromMap), ...Object.keys(toMap)]);
    const parts = [];
    keys.forEach(key => {
        const fromValue = fromMap[key] ?? 0;
        const toValue = toMap[key] ?? 0;
        if (fromValue === toValue) return;
        const label = ACCEPTANCE_WORKLOAD_LABELS[key] || key;
        parts.push(`${label}: ${fromValue} → ${toValue}`);
    });
    return parts.length ? parts.join('; ') : '无变化';
}

function formatChangeValue(field, value) {
    if (value === undefined || value === null) return '';
    if (field === 'color') return formatColorLabel(value) || value;
    if (field === 'urgency') return formatUrgencyLabel(value) || value;
    if (field === 'acceptance_status') return formatAcceptanceStatusLabel(value) || value;
    if (field === 'acceptance_workload') return formatAcceptanceWorkloadDiff(value, value);
    if (typeof value === 'boolean') return value ? '是' : '否';
    return String(value);
}

function formatChanges(changes) {
    if (!changes || typeof changes !== 'object') return '';
    const parts = Object.keys(changes).map(field => {
        const change = changes[field];
        const label = CHANGE_FIELD_LABELS[field] || field;
        if (change && typeof change === 'object' && 'from' in change && 'to' in change) {
            if (field === 'acceptance_workload') {
                return `${label}: ${formatAcceptanceWorkloadDiff(change.from, change.to)}`;
            }
            const from = formatChangeValue(field, change.from);
            const to = formatChangeValue(field, change.to);
            return `${label}: ${from} → ${to}`;
        }
        return `${label}: ${formatChangeValue(field, change)}`;
    });
    return parts.length ? `变更(${parts.join('; ')})` : '';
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
            '系统': details.os || '',
            '浏览器': details.browser || '',
            '客户端版本': details.client_version || '',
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
            '详情摘要': log.type === LOG_TYPES.SETTINGS_UPDATE ? formatSettingsAudit(details) : formatLogDetails(details),
            '详情JSON': stringifyValue(details)
        };
    });
}

function buildArchiveWorkbook(archivedLogs) {
    const archiveRows = buildArchiveRows(archivedLogs);
    const workbook = XLSX.utils.book_new();
    const worksheet = XLSX.utils.json_to_sheet(archiveRows);
    worksheet['!cols'] = [
        { wch: 16 }, { wch: 20 }, { wch: 18 }, { wch: 16 }, { wch: 18 }, { wch: 16 },
        { wch: 18 }, { wch: 14 }, { wch: 16 }, { wch: 22 }, { wch: 12 }, { wch: 12 },
        { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 10 },
        { wch: 10 }, { wch: 10 }, { wch: 40 }, { wch: 80 }
    ];
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Logs');

    return workbook;
}

// Publish only complete workbooks. Equal timestamp ranges must not overwrite a previous batch.
function publishArchive(workbook, stem) {
    ensureLogArchiveDir();
    const data = XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer' });
    const temp = path.join(LOG_ARCHIVE_DIR, `.${randomUUID()}.tmp`);
    try {
        fs.writeFileSync(temp, data, { flag: 'wx', mode: 0o600, flush: true });
        for (let i = 1; ; i++) {
            const file = path.join(LOG_ARCHIVE_DIR, `${stem}${i === 1 ? '' : `_${i}`}.xlsx`);
            try {
                fs.linkSync(temp, file);
                return;
            } catch (error) {
                if (error.code !== 'EEXIST') throw error;
                // A previous attempt may have finished writing but failed to remove the online rows.
                if (fs.readFileSync(file).equals(data)) return;
            }
        }
    } finally {
        fs.rmSync(temp, { force: true });
    }
}

async function archiveOldLogsIfNeeded() {
    let count = await logs.count({});
    while (count >= LOG_ARCHIVE_TRIGGER_COUNT) {
        const batch = await logs.find({}).sort({ created_at: 1, _id: 1 }).limit(LOG_ARCHIVE_BATCH_SIZE);
        if (batch.length !== LOG_ARCHIVE_BATCH_SIZE) throw new Error('Incomplete log archive batch');
        const firstTime = formatArchiveTimestamp(batch[0].created_at);
        const lastTime = formatArchiveTimestamp(batch.at(-1).created_at);
        if (!firstTime || !lastTime) throw new Error('Invalid archive timestamp');
        publishArchive(buildArchiveWorkbook(batch), `archive_${firstTime}_${lastTime}_${batch.length}`);
        invalidateStatusChangeArchive();
        const removed = await logs.remove({ _id: { $in: batch.map(log => log._id) } }, { multi: true });
        if (removed !== batch.length) throw new Error('Incomplete log removal after archiving');
        count -= removed;
    }
}

// NeDB serializes individual calls, not the insert/count/archive/remove sequence.
let logWrites = Promise.resolve();
function addLog(type, userId, username, details = {}) {
    const safeDetails = { ...(details || {}) };
    if (safeDetails.ip) safeDetails.ip = sanitizeIp(safeDetails.ip);
    const entry = { type, user_id: userId, username, details: safeDetails, created_at: new Date() };
    logWrites = logWrites.then(async () => {
        await logs.insert(entry);
        await archiveOldLogsIfNeeded();
    }).catch(err => console.error('Failed to add or archive log:', err));
    return logWrites;
}

function addSettingsLog(actor, section, changes, { action = 'update', target, saved = {} } = {}) {
    if (!changes.length) return;
    return addLog(LOG_TYPES.SETTINGS_UPDATE, actor.id, actor.username, {
        ...saved, section, action, ...(target ? { target } : {}), settings_changes: changes
    });
}

// Get logs (admin only)
// 日志搜索：匹配用户名 / 类型（含中文标签）/ 详情文本 / 变更明细
function logMatchesSearch(log, searchText) {
    if (!searchText) return true;
    const details = log && log.details ? log.details : {};
    const haystack = [
        log.username,
        log.user_id,
        log.type,
        formatLogTypeLabel(log.type),
        log.type === LOG_TYPES.SETTINGS_UPDATE ? formatSettingsAudit(details) : formatLogDetails(details),
        stringifyValue(details)
    ].join(' ').toLowerCase();
    return haystack.includes(searchText);
}

// Retain the full audit for status history. Scoped summaries contain only
// attributable counts and shared settings, not other regions' point IDs.
function summarizeLogRegions(regionNames, countField, sharedDetails = {}) {
    const counts = new Map();
    for (const region of regionNames) {
        if (region) counts.set(region, (counts.get(region) || 0) + 1);
    }
    return [...counts].map(([region, count]) => ({ ...sharedDetails, region, [countField]: count }));
}

function scopedLogRecords(log, scope) {
    if (scope === null) return [log];
    if (log.type === LOG_TYPES.SETTINGS_UPDATE) return [];
    const details = log.details || {};
    if (Array.isArray(details.region_breakdown)) {
        return details.region_breakdown
            .filter(summary => matchesConsoleRegion(scope, summary.region))
            .map(summary => ({ ...log, _id: `${log._id}:${summary.region}`, details: summary }));
    }
    // A current point/account record may have moved since the event.
    const region = details.region || (log.type === LOG_TYPES.POINT_UPDATE ? details.changes?.region?.to : undefined);
    return matchesConsoleRegion(scope, region) ? [{ ...log, details: { ...details, region } }] : [];
}

router.get('/', requireOperationsAdmin, scopeConsoleRegions, async (req, res) => {
    try {
        const { page = 1, limit = 20, type, search } = req.query;
        const pageNumber = Math.max(1, parseInt(page, 10) || 1);
        const pageSize = Math.max(1, parseInt(limit, 10) || 20);
        const searchText = String(search || '').trim().toLowerCase();
        const skip = (pageNumber - 1) * pageSize;

        if (type !== undefined && typeof type !== 'string') {
            return res.status(400).json({ error: '无效的日志类型' });
        }
        const query = type ? { type } : {};
        if (!isSuperAdmin(req.user)) {
            // Operational logs must not become a second route to system settings.
            query.$and = [{ type: { $ne: LOG_TYPES.SETTINGS_UPDATE } }];
        }
        let records;
        let total;

        if (searchText || req.consoleRegions !== null) {
            // 搜索、总数和分页只使用匹配地域的审计明细。
            const candidates = (await logs.find(query).sort({ created_at: -1 }))
                .flatMap(log => scopedLogRecords(log, req.consoleRegions));
            const matched = candidates.filter(log => logMatchesSearch(log, searchText));
            total = matched.length;
            records = matched.slice(skip, skip + pageSize);
        } else {
            total = await logs.count(query);
            records = await logs.find(query).sort({ created_at: -1 }).skip(skip).limit(pageSize);
        }

        res.json({
            logs: records.map(log => ({
                id: log._id,
                type: log.type,
                user_id: log.user_id,
                username: log.username,
                details: log.details,
                ...(log.type === LOG_TYPES.SETTINGS_UPDATE ? { summary: formatSettingsAudit(log.details) } : {}),
                created_at: log.created_at
            })),
            total,
            page: pageNumber,
            limit: pageSize,
            pages: Math.ceil(total / pageSize)
        });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

module.exports = router;
module.exports.addLog = addLog;
module.exports.addSettingsLog = addSettingsLog;
module.exports.LOG_TYPES = LOG_TYPES;
module.exports.summarizeLogRegions = summarizeLogRegions;
