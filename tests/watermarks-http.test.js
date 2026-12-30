'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { randomUUID, randomBytes } = require('node:crypto');
const express = require('express');
const Datastore = require('nedb-promises');
const jwt = require('jsonwebtoken');
const Jimp = require('jimp');

const db = {
    users: Datastore.create({ inMemoryOnly: true }),
    settings: Datastore.create({ inMemoryOnly: true })
};
const dbModule = require.resolve('../db/database');
require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: db };
process.env.JWT_SECRET = randomBytes(32).toString('hex');
const { authenticate } = require('../middleware/auth');
const tokens = {};
const records = Datastore.create({ inMemoryOnly: true });
let directory, server, base, jpeg;
const root = '/api/watermarks';
const start = '2026-12-02T00:00:00.000Z';

test.before(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'gis-watermarks-'));
    jpeg = await new Jimp(2, 2, 0x44bbffff).getBufferAsync(Jimp.MIME_JPEG);
    for (const [username, role] of [['alice', 'normal'], ['bob', 'advanced'], ['manager', 'admin'], ['locked', 'normal']]) {
        const user = await db.users.insert({ username, role, must_change_password: username === 'locked' });
        tokens[username] = jwt.sign({ userId: user._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
        tokens[`${username}Id`] = user._id;
    }
    const app = express();
    app.use('/uploads', express.static(path.join(directory, 'public', 'uploads')));
    app.use(express.static(path.join(directory, 'public')));
    app.use(authenticate);
    const createWatermarkRouter = require('../routes/watermarks');
    app.use(root, createWatermarkRouter({ directory: path.join(directory, 'private'), records }));
    await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    if (directory) await fs.rm(directory, { recursive: true, force: true });
});

function request(suffix, { user = 'alice', cookie = false, headers = {}, ...options } = {}) {
    return fetch(base + suffix, {
        ...options,
        headers: { ...(user && { [cookie ? 'Cookie' : 'Authorization']: cookie ? `auth_token=${tokens[user]}` : `Bearer ${tokens[user]}` }), ...headers }
    });
}

async function capture(fields = {}, { bytes = jpeg, mime = 'image/jpeg', filename = 'untouched.jpg', user = 'alice', headers = {}, mutate } = {}) {
    const body = new FormData();
    for (const [key, value] of Object.entries({ capture_id: randomUUID(), note: '站点 A', lng: '111.5', lat: '25.5', captured_at: start, ...fields })) {
        if (value !== null) body.append(key, value);
    }
    if (bytes !== null) body.append('photo', new Blob([bytes], { type: mime }), filename);
    if (mutate) mutate(body);
    // Use a native HTTP request: Node fetch itself adds Sec-Fetch-Mode.
    const encoded = new Request(`${base}${root}/photos`, { method: 'POST', body });
    const payload = Buffer.from(await encoded.arrayBuffer());
    return new Promise((resolve, reject) => {
        const req = http.request(encoded.url, { method: 'POST', headers: {
            'Content-Type': encoded.headers.get('Content-Type'), 'Content-Length': payload.length,
            ...(user && { Authorization: `Bearer ${tokens[user]}` }), 'X-GIS-Native-Capture': '1', ...headers
        } }, async res => {
            try {
                const parts = [];
                for await (const chunk of res) parts.push(chunk);
                resolve(new Response(Buffer.concat(parts), { status: res.statusCode, headers: res.headers }));
            } catch (err) {
                reject(err);
            }
        });
        req.on('error', reject);
        req.end(payload);
    });
}

async function upload(fields = {}, options = {}) {
    const response = await capture(fields, options);
    assert.equal(response.status, 201, await response.clone().text());
    return (await response.json()).photo;
}

async function jpgs() {
    const files = await fs.readdir(path.join(directory, 'private')).catch(err => {
        if (err.code === 'ENOENT') return [];
        throw err;
    });
    return files.filter(name => name.endsWith('.jpg'));
}

test('requires a Bearer session and rejects browser and forced-password uploads before storing', async () => {
    assert.equal((await request(`${root}/points`, { user: null })).status, 401);
    assert.equal((await capture({}, { user: null })).status, 401);
    assert.equal((await request(`${root}/points`, { user: 'locked' })).status, 403);
    assert.equal((await capture({}, { user: 'locked' })).status, 403);
    for (const headers of [
        { 'X-GIS-Native-Capture': '0' }, { Origin: 'null' }, { Origin: base },
        { 'Sec-Fetch-Site': 'same-origin' }, { 'Sec-Fetch-Mode': 'cors' }, { 'Sec-Fetch-Dest': 'empty' },
        { 'User-Agent': 'Mozilla/5.0 TestBrowser' }
    ]) assert.equal((await capture({}, { headers })).status, 403);
    assert.equal(await records.count({}), 0);
    assert.deepEqual(await jpgs(), []);
});

test('stores an owner-protected JPEG outside public storage and serves it with no-store', async () => {
    const photo = await upload({ note: '  站点 A  ', captured_at: '2026-12-02T08:00:00+08:00' });
    assert.deepEqual(Object.keys(photo).sort(), ['id', 'point_id', 'note', 'lng', 'lat', 'captured_at', 'url'].sort());
    assert.equal(photo.note, '站点 A');
    assert.equal(photo.captured_at, start);
    assert.equal(photo.url, `${root}/photos/${photo.id}/file`);
    assert.equal((await request(photo.url, { user: null })).status, 401);
    assert.equal((await request(photo.url, { user: 'locked', cookie: true })).status, 403);
    assert.equal((await request(photo.url, { user: 'bob' })).status, 404);
    assert.equal((await request(photo.url, { user: 'bob', cookie: true })).status, 404);
    for (const options of [{}, { cookie: true }, { user: 'manager' }]) {
        const response = await request(photo.url, options);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('content-type'), 'image/jpeg');
        assert.match(response.headers.get('cache-control'), /(?:^|,\s*)no-store\b/);
        assert.deepEqual(Buffer.from(await response.arrayBuffer()), jpeg);
    }
    const [name] = await jpgs();
    assert.ok(name && name !== 'untouched.jpg');
    const privateDir = path.join(directory, 'private');
    assert.equal((await fs.stat(privateDir)).mode & 0o077, 0);
    assert.equal((await fs.stat(path.join(privateDir, name))).mode & 0o077, 0);
    for (const prefix of ['/uploads/', '/private/', '/db/watermark-media/']) {
        assert.equal((await request(prefix + name)).status, 404);
    }
});

test('rejects invalid metadata, non-JPEGs, extra files and oversized photos without writes', async () => {
    const originalCount = await records.count({});
    const originalFiles = await jpgs();
    for (const fields of [
        { capture_id: 'nope' }, { note: null }, { note: '   ' }, { note: 'line\nbreak' }, { note: '\ntrimmed gap' },
        { note: '测'.repeat(81) }, { lat: '90.0001' }, { lng: '-180.0001' }, { lng: '0x10' },
        { lng: 'Infinity' }, { lat: '' }, { captured_at: '2026-02-30T08:00:00Z' }, { captured_at: '2026-12-02T08:00:00' }
    ]) assert.equal((await capture(fields)).status, 400, JSON.stringify(fields));
    for (const options of [
        { bytes: null }, { bytes: Buffer.alloc(0) }, { bytes: Buffer.from([255, 216, 255, 217]) },
        { mime: 'image/png' }, { mutate: body => body.append('photo', new Blob([jpeg], { type: 'image/jpeg' }), 'extra.jpg') }
    ]) assert.equal((await capture({}, options)).status, 400);
    assert.equal((await capture({}, { bytes: Buffer.alloc(10 * 1024 * 1024 + 1) })).status, 413);
    assert.equal(await records.count({}), originalCount);
    assert.deepEqual(await jpgs(), originalFiles);
});

test('accepts exactly 10 MiB of valid JPEG without resizing or changing its bytes', async () => {
    // Pad the tiny fixture using valid JPEG comment segments after the SOI.
    const bytes = Buffer.alloc(10 * 1024 * 1024);
    jpeg.copy(bytes, 0, 0, 2);
    let offset = 2;
    let padding = bytes.length - jpeg.length;
    while (padding) {
        // Make sure any remainder has room for a four-byte comment header.
        const size = padding > 65537 ? Math.min(65537, padding - 4) : padding;
        bytes.writeUInt16BE(0xfffe, offset);
        bytes.writeUInt16BE(size - 2, offset + 2);
        offset += size;
        padding -= size;
    }
    jpeg.copy(bytes, offset, 2);
    const photo = await upload({ note: '大小边界' }, { bytes });
    const download = await request(photo.url);
    assert.equal(download.status, 200);
    assert.equal(Number(download.headers.get('Content-Length')), bytes.length);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), bytes);
});

async function read(suffix, options) {
    const response = await request(root + suffix, options);
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
}

test('groups by owner, exact trimmed note, anchor distance and total event-time span', async () => {
    const fields = { note: '归集边界', lng: '0', lat: '0' };
    const oneKm = (1000 / 6371008.8) * 180 / Math.PI;
    const first = await upload(fields);
    const atBoundary = await upload({ ...fields, lng: String(oneKm), captured_at: '2026-12-02T03:00:00.000Z' });
    assert.equal(atBoundary.point_id, first.point_id);
    const tooFar = await upload({ ...fields, lng: String(oneKm * 1.001) });
    assert.notEqual(tooFar.point_id, first.point_id);
    const outsideSpan = await upload({ ...fields, captured_at: '2026-12-01T23:59:59.999Z' });
    assert.notEqual(outsideSpan.point_id, first.point_id);
    const otherOwner = await upload(fields, { user: 'bob' });
    assert.notEqual(otherOwner.point_id, first.point_id);
    const otherNote = await upload({ ...fields, note: '归集边界 B' });
    assert.notEqual(otherNote.point_id, first.point_id);
    const points = (await read('/points')).points;
    assert.deepEqual(points.find(point => point.id === first.point_id), {
        id: first.point_id, name: fields.note, lng: 0, lat: 0, owner_id: tokens.aliceId,
        username: 'alice', photo_count: 2, latest_at: atBoundary.captured_at
    });
    assert.ok(!points.some(point => point.id === otherOwner.point_id));
    assert.deepEqual((await read(`/points?owner_id=${tokens.bobId}`)).points, []);
    assert.ok((await read(`/points?owner_id=${tokens.bobId}`, { user: 'manager' })).points.every(point => point.owner_id === tokens.bobId));
    assert.deepEqual((await read('/owners')).owners, [{ id: tokens.aliceId, username: 'alice' }]);
    assert.deepEqual((await read('/owners', { user: 'manager' })).owners, [
        { id: tokens.aliceId, username: 'alice' }, { id: tokens.bobId, username: 'bob' }
    ]);
});

test('selects nearest eligible point and resolves equal distances by stable point ID', async () => {
    const fields = { note: '候选点', lat: '0' };
    const west = await upload({ ...fields, lng: '-0.006' });
    const east = await upload({ ...fields, lng: '0.006' });
    assert.notEqual(east.point_id, west.point_id);
    assert.equal((await upload({ ...fields, lng: '0.002' })).point_id, east.point_id);
    const tie = [west.point_id, east.point_id].sort()[0];
    assert.equal((await upload({ ...fields, lng: '0' })).point_id, tie);
    assert.equal((await upload({ ...fields, lng: '0' })).point_id, tie);
});

test('concurrent captures group once and same capture UUID retries add no file or photo', async () => {
    const fields = { note: '并发拍摄' };
    const filesBefore = (await jpgs()).length;
    const [one, two] = await Promise.all([upload(fields), upload(fields)]);
    assert.equal(one.point_id, two.point_id);
    const capture_id = randomUUID();
    const sameCapture = await Promise.all([capture({ ...fields, capture_id }), capture({ ...fields, capture_id: capture_id.toUpperCase() })]);
    assert.deepEqual(sameCapture.map(response => response.status).sort(), [200, 201]);
    const [three, retry] = await Promise.all(sameCapture.map(async response => (await response.json()).photo));
    assert.deepEqual(three, retry);
    assert.equal(three.point_id, one.point_id);
    assert.equal((await jpgs()).length, filesBefore + 3);
    const otherAccount = await upload({ ...fields, capture_id }, { user: 'bob' });
    assert.notEqual(otherAccount.id, three.id);
});

test('pages newest first without skipping equal timestamps or requiring the cursor row to exist', async () => {
    const fields = { note: '翻页' };
    const older = await upload(fields);
    const recentFields = { ...fields, captured_at: '2026-12-02T01:00:00Z' };
    const [recentOne, recentTwo] = await Promise.all([upload(recentFields), upload(recentFields)]);
    const expected = [recentOne, recentTwo].sort((a, b) => (a.id < b.id ? 1 : -1));
    const route = `/points/${older.point_id}/photos`;
    assert.equal((await request(root + route, { user: 'bob' })).status, 404);
    assert.equal((await request(`${root}/points/${randomUUID()}/photos`)).status, 404);
    assert.equal((await request(`${root}${route}?limit=0`)).status, 400);
    assert.equal((await request(`${root}${route}?before=garbage`)).status, 400);
    const { photos, next_cursor } = await read(`${route}?limit=1`, { user: 'manager' });
    assert.deepEqual(photos, [expected[0]]);
    assert.equal(typeof next_cursor, 'string');
    assert.equal((await request(`${root}/photos/${photos[0].id}`, { method: 'DELETE' })).status, 200);
    assert.deepEqual(await read(`${route}?limit=2&before=${encodeURIComponent(next_cursor)}`), {
        photos: [expected[1], older], next_cursor: null
    });
});

test('delete removes cloud bytes and hides the final point without resurrecting deleted captures', async () => {
    const fields = { note: '删除', capture_id: randomUUID() };
    const photo = await upload(fields, { user: 'bob' });
    const second = await upload({ note: '删除', lng: '111.501' }, { user: 'bob' });
    const deletion = `${root}/photos/${photo.id}`;
    const files = (await jpgs()).length;
    assert.equal((await request(deletion, { method: 'DELETE' })).status, 404);
    assert.equal((await request(deletion, { user: 'bob', cookie: true, method: 'DELETE' })).status, 401);
    assert.equal((await request(deletion, { user: 'locked', method: 'DELETE' })).status, 403);
    assert.equal((await request(deletion, { user: 'bob', method: 'DELETE' })).status, 200);
    const bobPoint = (await read('/points', { user: 'bob' })).points.find(point => point.id === photo.point_id);
    assert.equal(bobPoint.photo_count, 1);
    assert.equal(bobPoint.lng, photo.lng);
    assert.equal((await request(photo.url, { user: 'manager' })).status, 404);
    assert.equal((await jpgs()).length, files - 1);
    assert.equal((await capture(fields, { user: 'bob' })).status, 404);
    const last = await request(`${root}/photos/${second.id}`, { user: 'manager', method: 'DELETE' });
    assert.equal(last.status, 200);
    assert.deepEqual(await last.json(), { success: true });
    assert.equal((await jpgs()).length, files - 2);
    assert.equal((await request(`${root}/points/${photo.point_id}/photos`, { user: 'manager' })).status, 404);
    assert.ok(!(await read('/points', { user: 'manager' })).points.some(point => point.id === photo.point_id));
});
