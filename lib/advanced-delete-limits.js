const ADVANCED_DELETE_LIMITS = {
    maxPerOperation: 2,
    minIntervalMs: 60 * 1000,
    maxPerHour: 10,
    rollingWindowMs: 60 * 60 * 1000
};

function getDeletedPointCountFromLog(logEntry = {}) {
    const type = String(logEntry.type || '').trim().toLowerCase();
    if (type === 'point_delete') {
        return 1;
    }

    if (type === 'point_batch_delete') {
        const rawCount = Number(logEntry.details && logEntry.details.deleted_count);
        if (Number.isFinite(rawCount) && rawCount > 0) {
            return Math.floor(rawCount);
        }
    }

    return 0;
}

function normalizeDate(value, fallback) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
        return fallback;
    }
    return date;
}

function validateAdvancedDeleteOperation({
    role,
    requestedDeleteCount,
    recentLogs = [],
    now = new Date()
} = {}) {
    if (role !== 'advanced') {
        return { allowed: true };
    }

    const normalizedRequestedDeleteCount = Math.max(0, Math.floor(Number(requestedDeleteCount) || 0));
    if (normalizedRequestedDeleteCount > ADVANCED_DELETE_LIMITS.maxPerOperation) {
        return { allowed: false, error: '高级用户单次最多删除2个点位' };
    }

    const nowDate = normalizeDate(now, new Date());
    const deleteLogs = (recentLogs || [])
        .map(logEntry => ({
            ...logEntry,
            created_at: normalizeDate(logEntry && logEntry.created_at, null)
        }))
        .filter(logEntry => logEntry.created_at);

    let latestDeleteTime = null;
    let deletedCountInRollingHour = 0;

    for (const logEntry of deleteLogs) {
        const diffMs = nowDate.getTime() - logEntry.created_at.getTime();
        if (diffMs < 0) {
            continue;
        }

        if (!latestDeleteTime || logEntry.created_at > latestDeleteTime) {
            latestDeleteTime = logEntry.created_at;
        }

        if (diffMs <= ADVANCED_DELETE_LIMITS.rollingWindowMs) {
            deletedCountInRollingHour += getDeletedPointCountFromLog(logEntry);
        }
    }

    if (latestDeleteTime) {
        const intervalMs = nowDate.getTime() - latestDeleteTime.getTime();
        if (intervalMs <= ADVANCED_DELETE_LIMITS.minIntervalMs) {
            return { allowed: false, error: '高级用户两次删除操作间隔需大于1分钟' };
        }
    }

    if (deletedCountInRollingHour + normalizedRequestedDeleteCount > ADVANCED_DELETE_LIMITS.maxPerHour) {
        return { allowed: false, error: '高级用户1小时内最多删除10个点位' };
    }

    return { allowed: true };
}

module.exports = {
    ADVANCED_DELETE_LIMITS,
    getDeletedPointCountFromLog,
    validateAdvancedDeleteOperation
};
