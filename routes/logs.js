const express = require('express');
const { logs } = require('../db/database');
const { requireRole } = require('../middleware/auth');
const fs = require('fs');
const path = require('path');

const router = express.Router();

// Log action types
const LOG_TYPES = {
    LOGIN: 'login',
    LOGOUT: 'logout',
    POINT_CREATE: 'point_create',
    POINT_UPDATE: 'point_update',
    POINT_DELETE: 'point_delete',
    POINT_BATCH_IMPORT: 'point_batch_import',
    POINT_BATCH_DELETE: 'point_batch_delete',
    MEDIA_UPLOAD: 'media_upload',
    MEDIA_DELETE: 'media_delete',
    USER_CREATE: 'user_create',
    USER_UPDATE: 'user_update',
    USER_DELETE: 'user_delete'
};

// Log helper function (exported for use in other routes)
async function addLog(type, userId, username, details = {}) {
    try {
        // Auto-archive if logs exceed 1000
        const count = await logs.count({});
        if (count >= 1000) {
            const allLogs = await logs.find({}).sort({ created_at: 1 });
            const archivePath = path.join(__dirname, '../logs', `archive_${Date.now()}.json`);

            // Ensure folder exists
            const logDir = path.dirname(archivePath);
            if (!fs.existsSync(logDir)) {
                fs.mkdirSync(logDir);
            }

            fs.writeFileSync(archivePath, JSON.stringify(allLogs, null, 2));
            await logs.remove({}, { multi: true });
        }

        await logs.insert({
            type,
            user_id: userId,
            username,
            details,
            created_at: new Date()
        });
    } catch (err) {
        console.error('Failed to add log:', err);
    }
}

// Get logs (admin only)
router.get('/', requireRole('admin'), async (req, res) => {
    try {
        const { page = 1, limit = 20, type } = req.query;
        const skip = (parseInt(page) - 1) * parseInt(limit);

        const query = type ? { type } : {};
        const allLogs = await logs.find(query)
            .sort({ created_at: -1 })
            .skip(skip)
            .limit(parseInt(limit));

        const total = await logs.count(query);

        res.json({
            logs: allLogs.map(log => ({
                id: log._id,
                type: log.type,
                user_id: log.user_id,
                username: log.username,
                details: log.details,
                created_at: log.created_at
            })),
            total,
            page: parseInt(page),
            limit: parseInt(limit),
            pages: Math.ceil(total / parseInt(limit))
        });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

module.exports = router;
module.exports.addLog = addLog;
module.exports.LOG_TYPES = LOG_TYPES;
