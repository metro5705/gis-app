const { normalizeAcceptanceStatus } = require('./point-status');
const {
    ACCEPTANCE_WORKLOAD_FIELDS,
    normalizeAcceptanceWorkload
} = require('./acceptance-workload');

function normalizeImportRow(row = {}) {
    const normalized = {};
    Object.keys(row || {}).forEach(key => {
        const trimmedKey = String(key).trim();
        normalized[trimmedKey] = row[key];
        normalized[trimmedKey.toLowerCase()] = row[key];
    });
    return normalized;
}

function pickRowValue(row, keys) {
    const normalized = normalizeImportRow(row);
    for (const key of keys) {
        if (!key) continue;
        const direct = normalized[key];
        if (direct !== undefined && direct !== null && String(direct).trim() !== '') {
            return direct;
        }
        const lower = normalized[String(key).toLowerCase()];
        if (lower !== undefined && lower !== null && String(lower).trim() !== '') {
            return lower;
        }
    }
    return '';
}

function getImportedAcceptanceStatus(row = {}) {
    const statusValue = pickRowValue(row, [
        'acceptance_status',
        'acceptanceStatus',
        '验收进度',
        'progress',
        '进度',
        '状态',
        'color'
    ]);
    return normalizeAcceptanceStatus(statusValue);
}

function getImportedBatch(row = {}) {
    return pickRowValue(row, ['batch', '批次']);
}

function getImportedAcceptanceIssue(row = {}) {
    return pickRowValue(row, ['acceptance_issue', 'acceptanceIssue', '验收问题']);
}

function buildAcceptanceWorkloadFromImport(row = {}) {
    const directWorkload = row && row.acceptance_workload && typeof row.acceptance_workload === 'object' && !Array.isArray(row.acceptance_workload)
        ? row.acceptance_workload
        : {};
    const workload = { ...directWorkload };
    const normalized = normalizeImportRow(row);

    ACCEPTANCE_WORKLOAD_FIELDS.forEach(field => {
        const value = pickRowValue(normalized, [field.key, field.label]);
        if (value !== '') {
            workload[field.key] = value;
        }
    });

    return normalizeAcceptanceWorkload(workload);
}

function buildAcceptanceImportFields(row = {}) {
    return {
        acceptance_status: getImportedAcceptanceStatus(row),
        acceptance_workload: buildAcceptanceWorkloadFromImport(row),
        batch: getImportedBatch(row),
        acceptance_issue: getImportedAcceptanceIssue(row)
    };
}

module.exports = {
    getImportedAcceptanceStatus,
    buildAcceptanceWorkloadFromImport,
    buildAcceptanceImportFields
};

