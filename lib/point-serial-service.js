const { points, recycleBin } = require('../db/database');
const { RECYCLE_ITEM_TYPES } = require('./recycle-bin');
const { generatePointSerialId, isValidPointSerialId } = require('./point-serial');

// 进程内已用 ID 集合：ID 全局唯一，包含已删除（回收站）的点位
let usedSerialIds = null;

async function collectUsedSerialIds() {
    const set = new Set();

    const pointRecords = await points.find({});
    pointRecords.forEach(point => {
        const id = String((point && point.serial_id) || '').trim();
        if (isValidPointSerialId(id)) {
            set.add(id);
        }
    });

    const recycleItems = await recycleBin.find({ item_type: RECYCLE_ITEM_TYPES.POINT });
    recycleItems.forEach(item => {
        const snapshot = item && item.point ? item.point : {};
        const id = String(snapshot.serial_id || '').trim();
        if (isValidPointSerialId(id)) {
            set.add(id);
        }
    });

    return set;
}

async function getUsedSerialIds(forceReload = false) {
    if (!usedSerialIds || forceReload) {
        usedSerialIds = await collectUsedSerialIds();
    }
    return usedSerialIds;
}

// 新建点位时分配 ID（生成与登记之间无 await，避免并发重复）
async function allocatePointSerialId(createdAt) {
    const set = await getUsedSerialIds();
    const id = generatePointSerialId(createdAt, candidate => set.has(candidate));
    if (id) {
        set.add(id);
    }
    return id;
}

// 给存量点位（含回收站中的已删除点位）补齐 ID，返回补齐数量
async function backfillPointSerialIds() {
    const set = await getUsedSerialIds(true);
    let updated = 0;

    const pointRecords = await points.find({});
    for (const point of pointRecords) {
        if (isValidPointSerialId(point.serial_id)) {
            continue;
        }
        const id = generatePointSerialId(point.created_at, candidate => set.has(candidate));
        if (!id) {
            continue;
        }
        set.add(id);
        await points.update({ _id: point._id }, { $set: { serial_id: id } });
        updated += 1;
    }

    const recycleItems = await recycleBin.find({ item_type: RECYCLE_ITEM_TYPES.POINT });
    for (const item of recycleItems) {
        const snapshot = item && item.point ? item.point : null;
        if (!snapshot || isValidPointSerialId(snapshot.serial_id)) {
            continue;
        }
        const id = generatePointSerialId(snapshot.created_at, candidate => set.has(candidate));
        if (!id) {
            continue;
        }
        set.add(id);
        await recycleBin.update({ _id: item._id }, { $set: { 'point.serial_id': id } });
        updated += 1;
    }

    if (updated > 0) {
        console.log(`Backfilled point serial ids: ${updated}`);
    }
    return updated;
}

module.exports = {
    allocatePointSerialId,
    backfillPointSerialIds
};
