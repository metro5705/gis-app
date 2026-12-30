const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const Datastore = require('nedb-promises');

const PRIVATE_DIRECTORY = path.join(__dirname, '..', 'db', 'watermark-media');

function createWatermarkStorage({ directory = PRIVATE_DIRECTORY, records } = {}) {
    let ready;
    let pending = Promise.resolve();
    const filePath = id => path.resolve(directory, `${id}.jpg`);

    function database() {
        if (!ready) {
            ready = (async () => {
                await fs.mkdir(directory, { mode: 0o700 });
            })().catch(err => {
                if (err.code !== 'EEXIST') throw err;
            }).then(async () => {
                const info = await fs.lstat(directory);
                if (!info.isDirectory() || (info.mode & 0o077)) throw new Error('Watermark directory must be private');
                const db = records || Datastore.create(path.join(directory, 'photos.db'));
                await db.ensureIndex({ fieldName: 'capture_key', unique: true });
                await db.ensureIndex({ fieldName: 'owner_id' });
                await db.ensureIndex({ fieldName: 'point_id', sparse: true });
                await db.ensureIndex({ fieldName: 'group_key', sparse: true });
                return db;
            }).catch(err => {
                ready = undefined;
                throw err;
            });
        }
        return ready;
    }

    // One GIS process owns this NeDB. Serialize the read/group/write sequence so
    // simultaneous captures cannot create duplicate groups or race a deletion.
    function mutate(operation) {
        const result = pending.then(async () => operation(await database()));
        pending = result.catch(() => {});
        return result;
    }

    async function insert(db, fields, bytes) {
        const _id = randomUUID();
        const filename = filePath(_id);
        const file = await fs.open(filename, 'wx', 0o600);
        try {
            try {
                await file.writeFile(bytes);
            } finally {
                await file.close();
            }
            return await db.insert({ _id, ...fields });
        } catch (err) {
            await fs.unlink(filename).catch(cleanupErr => {
                if (cleanupErr.code !== 'ENOENT') console.error('Watermark upload cleanup failed:', cleanupErr.code);
            });
            throw err;
        }
    }

    async function unlink(id) {
        await fs.unlink(filePath(id)).catch(err => {
            if (err.code !== 'ENOENT') throw err;
        });
    }

    async function remove(db, photo) {
        // Hide the record before removing the image. A minimal tombstone prevents
        // delayed upload retries from resurrecting the deleted capture.
        if (!photo.deleted) {
            const { _id, capture_key, owner_id } = photo;
            await db.update({ _id }, { _id, capture_key, owner_id, deleted: true });
        }
        await unlink(photo._id);
    }

    return { database, mutate, filePath, insert, remove };
}

module.exports = { createWatermarkStorage };
