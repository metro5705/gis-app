const { settings } = require('../db/database');
const { ACCEPTANCE_WORKLOAD_FIELDS } = require('./acceptance-workload');

const ID = 'acceptance_workload_prices';
const keys = new Set(ACCEPTANCE_WORKLOAD_FIELDS.map(field => field.key));
const pricePattern = /^\d{1,8}(?:\.\d{1,3})?$/;

function invalidPrices(message) {
    return Object.assign(new Error(message), { code: 'INVALID_WORKLOAD_PRICES' });
}

async function getWorkloadPrices() {
    const doc = await settings.findOne({ _id: ID });
    return doc?.prices || {};
}

async function updateWorkloadPrices(input, updatedBy) {
    if (!input || Object.getPrototypeOf(input) !== Object.prototype) {
        throw invalidPrices('请提交各验收工作量对应的单价。');
    }
    const prices = {};
    for (const [key, value] of Object.entries(input)) {
        if (!keys.has(key)) throw invalidPrices('包含未知的验收工作量项目。');
        const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : null;
        if (text === '') continue;
        if (text === null || !pricePattern.test(text)) {
            throw invalidPrices('工作量单价须留空或填写 0 到 99999999.999 的数字（最多三位小数）。');
        }
        prices[key] = String(Number(text));
    }
    // One replaceable snapshot, including explicitly cleared prices.
    await settings.update({ _id: ID }, { $set: { prices, updated_by: updatedBy, updated_at: new Date() } }, { upsert: true });
    return prices;
}

function calculateConstructionFee(workload, prices) {
    const quantities = Object.entries(workload);
    if (!quantities.length) return null;

    // Both inputs are bounded to three decimal places. Use exact millionths of a yuan,
    // then round the sum (not each item) to fen without binary floating-point ties.
    let total = 0n;
    for (const [key, quantity] of quantities) {
        const price = Number(prices[key] || 0);
        total += BigInt(Math.round(quantity * 1000)) * BigInt(Math.round(price * 1000));
    }
    const fen = (total + 5000n) / 10000n;
    return `${fen / 100n}.${String(fen % 100n).padStart(2, '0')}`;
}

module.exports = { getWorkloadPrices, updateWorkloadPrices, calculateConstructionFee };
