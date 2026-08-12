const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const Datastore = require('nedb-promises');

const {
    buildPointRecycleEntry,
    buildMediaRecycleEntry
} = require('../lib/recycle-bin');
const { createRecycleBinRouter } = require('../routes/recycle-bin');

const pointsRouteSource = fs.readFileSync(path.join(__dirname, '..', 'routes', 'points.js'), 'utf8');
const ADMIN = { id: 'admin-1', username: 'admin', role: 'admin' };
const DELETED_AT = new Date('2026-07-17T06:00:00.000Z');

function createStores() {
    return {
        points: Datastore.create(),
        images: Datastore.create(),
        recycleBin: Datastore.create()
    };
}

async function withRecycleServer({ user, stores, uploadsDir }, run) {
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
        req.user = user || null;
        next();
    });
    app.use('/api/recycle-bin', createRecycleBinRouter({ ...stores, uploadsDir }));

    const server = await new Promise((resolve, reject) => {
        const listeningServer = app.listen(0, '127.0.0.1', () => resolve(listeningServer));
        listeningServer.on('error', reject);
    });

    try {
        const { port } = server.address();
        await run(`http://127.0.0.1:${port}`);
    } finally {
        await new Promise((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve());
        });
    }
}

test('point and media recycle snapshots include the deleter and deletion time', () => {
    const point = { _id: 'p1', name: '测试点位', lng: 111, lat: 25 };
    const media = { _id: 'm1', point_id: 'p1', filename: 'photo.jpg', stage: 'before' };

    const pointEntry = buildPointRecycleEntry(point, [media], ADMIN, DELETED_AT);
    const mediaEntry = buildMediaRecycleEntry(media, point, ADMIN, DELETED_AT);

    assert.equal(pointEntry.item_type, 'point');
    assert.deepEqual(pointEntry.point, point);
    assert.deepEqual(pointEntry.point_media, [media]);
    assert.deepEqual(pointEntry.deleted_by, { id: 'admin-1', username: 'admin' });
    assert.equal(pointEntry.deleted_at, DELETED_AT);

    assert.equal(mediaEntry.item_type, 'media');
    assert.deepEqual(mediaEntry.media, media);
    assert.deepEqual(mediaEntry.point, { _id: 'p1', name: '测试点位' });
    assert.deepEqual(mediaEntry.deleted_by, { id: 'admin-1', username: 'admin' });
    assert.equal(mediaEntry.deleted_at, DELETED_AT);
});

test('all point and media delete endpoints move records into the recycle bin', () => {
    assert.match(pointsRouteSource, /buildPointRecycleEntry/);
    assert.match(pointsRouteSource, /buildMediaRecycleEntry/);
    assert.match(pointsRouteSource, /await recycleBin\.insert\(buildPointRecycleEntry\(/);
    assert.match(pointsRouteSource, /await recycleBin\.insert\(buildMediaRecycleEntry\(/);
    assert.match(pointsRouteSource, /for \(const recycleEntry of recycleEntries\) \{\s*await recycleBin\.insert\(recycleEntry\)/);
});

test('recycle bin endpoints are restricted to administrators', async () => {
    const stores = createStores();
    const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gis-recycle-auth-'));

    try {
        await withRecycleServer({ user: null, stores, uploadsDir }, async baseUrl => {
            assert.equal((await fetch(`${baseUrl}/api/recycle-bin`)).status, 401);
        });
        await withRecycleServer({
            user: { id: 'advanced-1', username: 'advanced', role: 'advanced' },
            stores,
            uploadsDir
        }, async baseUrl => {
            assert.equal((await fetch(`${baseUrl}/api/recycle-bin`)).status, 403);
            assert.equal((await fetch(`${baseUrl}/api/recycle-bin/batch`, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids: ['item-1'] })
            })).status, 403);
        });
    } finally {
        fs.rmSync(uploadsDir, { recursive: true, force: true });
    }
});

test('administrator can list and restore a deleted point with its media', async () => {
    const stores = createStores();
    const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gis-recycle-restore-'));
    fs.writeFileSync(path.join(uploadsDir, 'photo.jpg'), Buffer.from('photo'));

    try {
        const entry = await stores.recycleBin.insert(buildPointRecycleEntry(
            { _id: 'p1', name: '测试点位', lng: 111, lat: 25 },
            [{ _id: 'm1', point_id: 'p1', filename: 'photo.jpg', stage: 'before' }],
            ADMIN,
            DELETED_AT
        ));

        await withRecycleServer({ user: ADMIN, stores, uploadsDir }, async baseUrl => {
            const listResponse = await fetch(`${baseUrl}/api/recycle-bin`);
            const list = await listResponse.json();

            assert.equal(listResponse.status, 200);
            assert.equal(list.items.length, 1);
            assert.deepEqual(list.items[0], {
                id: entry._id,
                item_type: 'point',
                point_id: 'p1',
                point_name: '测试点位',
                filename: 'photo.jpg',
                media_stage: 'before',
                media_type: 'image',
                media_url: '/uploads/photo.jpg',
                media_count: 1,
                deleted_by_id: 'admin-1',
                deleted_by_username: 'admin',
                deleted_at: DELETED_AT.toISOString()
            });

            const restoreResponse = await fetch(`${baseUrl}/api/recycle-bin/${entry._id}/restore`, {
                method: 'POST'
            });
            assert.equal(restoreResponse.status, 200);
        });

        assert.equal((await stores.points.findOne({ _id: 'p1' })).name, '测试点位');
        assert.equal((await stores.images.findOne({ _id: 'm1' })).filename, 'photo.jpg');
        assert.equal(await stores.recycleBin.count({}), 0);
    } finally {
        fs.rmSync(uploadsDir, { recursive: true, force: true });
    }
});

test('administrator can restore individually deleted media to an existing point', async () => {
    const stores = createStores();
    const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gis-recycle-media-restore-'));
    fs.writeFileSync(path.join(uploadsDir, 'photo.jpg'), Buffer.from('photo'));
    await stores.points.insert({ _id: 'p1', name: '测试点位' });

    try {
        const entry = await stores.recycleBin.insert(buildMediaRecycleEntry(
            { _id: 'm1', point_id: 'p1', filename: 'photo.jpg', stage: 'before' },
            { _id: 'p1', name: '测试点位' },
            ADMIN,
            DELETED_AT
        ));

        await withRecycleServer({ user: ADMIN, stores, uploadsDir }, async baseUrl => {
            const response = await fetch(`${baseUrl}/api/recycle-bin/${entry._id}/restore`, {
                method: 'POST'
            });
            assert.equal(response.status, 200);
        });

        assert.equal((await stores.images.findOne({ _id: 'm1' })).point_id, 'p1');
        assert.equal(await stores.recycleBin.count({}), 0);
    } finally {
        fs.rmSync(uploadsDir, { recursive: true, force: true });
    }
});

test('permanent deletion removes an unreferenced media file', async () => {
    const stores = createStores();
    const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gis-recycle-delete-'));
    const mediaPath = path.join(uploadsDir, 'video.mp4');
    fs.writeFileSync(mediaPath, Buffer.from('video'));

    try {
        const entry = await stores.recycleBin.insert(buildMediaRecycleEntry(
            { _id: 'm1', point_id: 'p1', filename: 'video.mp4', stage: 'after' },
            { _id: 'p1', name: '测试点位' },
            ADMIN,
            DELETED_AT
        ));

        await withRecycleServer({ user: ADMIN, stores, uploadsDir }, async baseUrl => {
            const response = await fetch(`${baseUrl}/api/recycle-bin/${entry._id}`, {
                method: 'DELETE'
            });
            assert.equal(response.status, 200);
        });

        assert.equal(await stores.recycleBin.count({}), 0);
        assert.equal(fs.existsSync(mediaPath), false);
    } finally {
        fs.rmSync(uploadsDir, { recursive: true, force: true });
    }
});

test('permanent deletion keeps a media file that is still referenced', async () => {
    const stores = createStores();
    const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gis-recycle-reference-'));
    const mediaPath = path.join(uploadsDir, 'shared.jpg');
    fs.writeFileSync(mediaPath, Buffer.from('shared'));
    await stores.images.insert({ _id: 'active-media', point_id: 'active-point', filename: 'shared.jpg' });

    try {
        const entry = await stores.recycleBin.insert(buildMediaRecycleEntry(
            { _id: 'deleted-media', point_id: 'p1', filename: 'shared.jpg', stage: 'before' },
            { _id: 'p1', name: '测试点位' },
            ADMIN,
            DELETED_AT
        ));

        await withRecycleServer({ user: ADMIN, stores, uploadsDir }, async baseUrl => {
            const response = await fetch(`${baseUrl}/api/recycle-bin/${entry._id}`, {
                method: 'DELETE'
            });
            assert.equal(response.status, 200);
        });

        assert.equal(fs.existsSync(mediaPath), true);
    } finally {
        fs.rmSync(uploadsDir, { recursive: true, force: true });
    }
});

test('administrator can permanently delete multiple recycle bin items at once', async () => {
    const stores = createStores();
    const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gis-recycle-batch-delete-'));
    const mediaPath = path.join(uploadsDir, 'shared-batch.jpg');
    fs.writeFileSync(mediaPath, Buffer.from('shared'));

    try {
        const firstEntry = await stores.recycleBin.insert(buildMediaRecycleEntry(
            { _id: 'm1', point_id: 'p1', filename: 'shared-batch.jpg', stage: 'before' },
            { _id: 'p1', name: '点位一' },
            ADMIN,
            DELETED_AT
        ));
        const secondEntry = await stores.recycleBin.insert(buildMediaRecycleEntry(
            { _id: 'm2', point_id: 'p2', filename: 'shared-batch.jpg', stage: 'after' },
            { _id: 'p2', name: '点位二' },
            ADMIN,
            DELETED_AT
        ));

        await withRecycleServer({ user: ADMIN, stores, uploadsDir }, async baseUrl => {
            const response = await fetch(`${baseUrl}/api/recycle-bin/batch`, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids: [firstEntry._id, secondEntry._id] })
            });
            const body = await response.json();

            assert.equal(response.status, 200);
            assert.equal(body.deleted_count, 2);
        });

        assert.equal(await stores.recycleBin.count({}), 0);
        assert.equal(fs.existsSync(mediaPath), false);
    } finally {
        fs.rmSync(uploadsDir, { recursive: true, force: true });
    }
});
