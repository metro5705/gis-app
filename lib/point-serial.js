const SERIAL_ID_LENGTH = 14;
const SERIAL_ID_PATTERN = /^\d{14}$/;
const SERIAL_SUFFIX_RANGE = 1000000;
const MAX_GENERATE_ATTEMPTS = 100;

// 取创建时间的 YYYYMMDD 作为 ID 前 8 位
function formatSerialDatePrefix(createdAt) {
    const date = createdAt instanceof Date ? createdAt : new Date(createdAt);
    if (Number.isNaN(date.getTime())) {
        return null;
    }
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}${month}${day}`;
}

function isValidPointSerialId(value) {
    return SERIAL_ID_PATTERN.test(String(value === undefined || value === null ? '' : value).trim());
}

// 生成 14 位点位ID：YYYYMMDD(8) + 随机数字(6)；isTaken 用于查重
function generatePointSerialId(createdAt, isTaken = () => false) {
    const prefix = formatSerialDatePrefix(createdAt);
    if (!prefix) {
        return null;
    }
    for (let attempt = 0; attempt < MAX_GENERATE_ATTEMPTS; attempt += 1) {
        const suffix = String(Math.floor(Math.random() * SERIAL_SUFFIX_RANGE)).padStart(6, '0');
        const candidate = `${prefix}${suffix}`;
        if (!isTaken(candidate)) {
            return candidate;
        }
    }
    return null;
}

module.exports = {
    SERIAL_ID_LENGTH,
    formatSerialDatePrefix,
    isValidPointSerialId,
    generatePointSerialId
};
