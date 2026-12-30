const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
    SERIAL_ID_LENGTH,
    formatSerialDatePrefix,
    isValidPointSerialId,
    generatePointSerialId
} = require('../lib/point-serial');

const pointsRoute = fs.readFileSync(path.join(__dirname, '..', 'routes', 'points.js'), 'utf8');
const serverSource = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const adminSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'admin.js'), 'utf8');
const serviceSource = fs.readFileSync(path.join(__dirname, '..', 'lib', 'point-serial-service.js'), 'utf8');

test('point serial id is 14 digits with a YYYYMMDD prefix', () => {
    const id = generatePointSerialId(new Date('2026-03-05T10:20:30'));
    assert.equal(id.length, SERIAL_ID_LENGTH);
    assert.match(id, /^\d{14}$/);
    assert.equal(id.slice(0, 8), '20260305');
    assert.equal(isValidPointSerialId(id), true);
});

test('serial date prefix pads month and day to two digits', () => {
    assert.equal(formatSerialDatePrefix(new Date('2026-01-02T00:00:00')), '20260102');
    assert.equal(formatSerialDatePrefix(new Date('2026-11-23T00:00:00')), '20261123');
    assert.equal(formatSerialDatePrefix('invalid-date'), null);
});

test('generator keeps the date prefix and avoids taken ids', () => {
    const first = generatePointSerialId(new Date('2026-05-05T00:00:00'));
    const taken = new Set([first]);
    const second = generatePointSerialId(new Date('2026-05-05T00:00:00'), candidate => taken.has(candidate));
    assert.equal(second.slice(0, 8), '20260505');
    assert.notEqual(second, first);
});

test('invalid serial ids are rejected', () => {
    assert.equal(isValidPointSerialId(''), false);
    assert.equal(isValidPointSerialId('2026030512345'), false);
    assert.equal(isValidPointSerialId('202603051234567'), false);
    assert.equal(isValidPointSerialId('20260305abcdef'), false);
    assert.equal(isValidPointSerialId(null), false);
});

test('new points get an id at creation and legacy points are backfilled on startup', () => {
    assert.match(pointsRoute, /await allocatePointSerialId\(createdAt\)/);
    assert.equal((pointsRoute.match(/serial_id: serialId/g) || []).length, 2);
    assert.match(serviceSource, /async function backfillPointSerialIds\(\)/);
    assert.match(serviceSource, /item_type: RECYCLE_ITEM_TYPES\.POINT/);
    assert.match(serverSource, /backfillPointSerialIds\(\)/);
});

test('points API exposes serial_id and clients cannot modify it', () => {
    assert.match(pointsRoute, /serial_id: p\.serial_id \|\| ''/);
    assert.match(pointsRoute, /serial_id: point\.serial_id \|\| ''/);
    assert.match(pointsRoute, /serial_id: newPoint\.serial_id \|\| ''/);
    assert.match(pointsRoute, /serial_id: finalPoint\.serial_id \|\| ''/);
    // 更新接口只处理白名单字段，请求体中的 serial_id 会被忽略
    assert.doesNotMatch(pointsRoute, /updates\.serial_id/);
});

test('export rows put the point id in the first column', () => {
    const matches = adminSource.match(/'点位ID': point\.serial_id \|\| '',/g) || [];
    assert.equal(matches.length, 2);
    assert.match(adminSource, /'serial_id',/);
});
