const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

const ARCHIVE_DIR = path.join(__dirname, '..', 'logs');
let cachedRecords = null;

// 读取日志归档（logs/*.xlsx），提取进度、验收及派单状态变更记录（按时间倒序）。
// 归档里保存的是已经滚出 logs.db 的历史日志，用于回填"状态修改时间"。
function loadStatusChangeArchive() {
    if (cachedRecords) {
        return cachedRecords;
    }

    const records = [];
    try {
        if (fs.existsSync(ARCHIVE_DIR)) {
            const files = fs.readdirSync(ARCHIVE_DIR).filter(name => name.toLowerCase().endsWith('.xlsx'));
            files.forEach(file => {
                try {
                    const workbook = XLSX.readFile(path.join(ARCHIVE_DIR, file));
                    const sheetName = workbook.SheetNames[0];
                    if (!sheetName) return;
                    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '' });
                    rows.forEach(row => {
                        let details = null;
                        try {
                            details = JSON.parse(row['详情JSON'] || '{}');
                        } catch (err) {
                            return;
                        }
                        const timestamp = new Date(String(row['时间'] || '').replace(/-/g, '/')).getTime();
                        if (!Number.isFinite(timestamp)) {
                            return;
                        }
                        const username = String(row['用户名'] || '').trim();
                        if (Array.isArray(details?.urgency_changes)) {
                            details.urgency_changes.forEach(change => {
                                if (change?.point_id) records.push({ pointId: String(change.point_id), urgencyChange: change, username, timestamp });
                            });
                        }
                        if (!details?.point_id || !details.changes) return;
                        const colorChange = details.changes.color;
                        const acceptanceChange = details.changes.acceptance_status;
                        const urgencyChange = details.changes.urgency;
                        if (!colorChange && !acceptanceChange && !urgencyChange) {
                            return;
                        }
                        records.push({
                            pointId: String(details.point_id),
                            colorTo: colorChange ? String(colorChange.to || '').trim().toLowerCase() : null,
                            acceptanceTo: acceptanceChange ? String(acceptanceChange.to || '').trim() : null,
                            urgencyChange,
                            username,
                            timestamp
                        });
                    });
                } catch (err) {
                    // 单个归档文件不可读时跳过
                }
            });
        }
    } catch (err) {
        // 忽略目录读取失败
    }

    records.sort((a, b) => b.timestamp - a.timestamp);
    cachedRecords = records;
    return records;
}

function invalidateStatusChangeArchive() {
    cachedRecords = null;
}

module.exports = { loadStatusChangeArchive, invalidateStatusChangeArchive };
