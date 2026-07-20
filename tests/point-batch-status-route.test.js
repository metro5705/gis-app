const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const pointsRoute = fs.readFileSync(path.join(__dirname, '..', 'routes', 'points.js'), 'utf8');
const logsRoute = fs.readFileSync(path.join(__dirname, '..', 'routes', 'logs.js'), 'utf8');

test('batch status route is admin-only and accepts selected point ids', () => {
    assert.match(pointsRoute, /router\.put\('\/batch\/status',\s*requireRole\('admin'\)/);
    assert.match(pointsRoute, /const \{\s*ids,\s*color,\s*urgency,\s*acceptance_status\s*\} = req\.body/);
    assert.match(pointsRoute, /ids must be a non-empty array/);
});

test('batch status route updates progress and dispatch status with one batch log', () => {
    assert.match(pointsRoute, /buildBatchStatusUpdates/);
    assert.match(pointsRoute, /await points\.update\(\{ _id: point\._id \}, \{ \$set: updates \}\)/);
    assert.match(pointsRoute, /LOG_TYPES\.POINT_BATCH_STATUS_UPDATE/);
    assert.match(logsRoute, /POINT_BATCH_STATUS_UPDATE: 'point_batch_status_update'/);
});
