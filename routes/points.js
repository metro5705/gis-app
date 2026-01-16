const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { points, images, users } = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');
const { addLog, LOG_TYPES } = require('./logs');

const router = express.Router();

const MAX_IMAGE_SIZE_MB = 10;
const MAX_VIDEO_SIZE_MB = 20;
const MAX_IMAGE_SIZE_BYTES = MAX_IMAGE_SIZE_MB * 1024 * 1024;
const MAX_VIDEO_SIZE_BYTES = MAX_VIDEO_SIZE_MB * 1024 * 1024;

// Configure multer for media upload (images and videos)
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const uploadDir = path.join(__dirname, '../public/uploads');
        if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
        }
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        const uniqueName = `${Date.now()}-${Math.round(Math.random() * 1E9)}${path.extname(file.originalname)}`;
        cb(null, uniqueName);
    }
});

const upload = multer({
    storage,
    limits: { fileSize: MAX_VIDEO_SIZE_BYTES }, // Use larger limit, check specific type in fileFilter
    fileFilter: (req, file, cb) => {
        const allowedImageTypes = /jpeg|jpg|png|gif|webp/;
        const allowedVideoTypes = /mp4|webm|mov|avi|mkv/;
        const extname = file.originalname.toLowerCase();
        const ext = path.extname(extname).slice(1);

        const isImage = allowedImageTypes.test(ext) || file.mimetype.startsWith('image/');
        const isVideo = allowedVideoTypes.test(ext) || file.mimetype.startsWith('video/');

        if (isImage) {
            // Check image size limit
            if (file.size && file.size > MAX_IMAGE_SIZE_BYTES) {
                cb(new Error(`图片大小不能超过${MAX_IMAGE_SIZE_MB}MB`));
            } else {
                cb(null, true);
            }
        } else if (isVideo) {
            cb(null, true);
        } else {
            cb(new Error('只允许上传图片或视频文件'));
        }
    }
});

// Get all points (public)
router.get('/', async (req, res) => {
    try {
        const { color } = req.query;

        const query = color ? { color } : {};
        const allPoints = await points.find(query).sort({ created_at: -1 });

        // Get image counts and creator names
        const result = await Promise.all(allPoints.map(async (p) => {
            const imageCount = await images.count({ point_id: p._id });
            const creator = await users.findOne({ _id: p.creator_id });
            return {
                id: p._id,
                name: p.name,
                color: p.color,
                lng: p.lng,
                lat: p.lat,
                creator_id: p.creator_id,
                creator_name: creator ? creator.username : '未知',
                created_at: p.created_at,
                image_count: imageCount
            };
        }));

        res.json(result);
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});



// Get point by ID with images
router.get('/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const point = await points.findOne({ _id: id });
        if (!point) {
            return res.status(404).json({ error: '点位不存在' });
        }

        const creator = await users.findOne({ _id: point.creator_id });
        const pointImages = await images.find({ point_id: id });

        res.json({
            id: point._id,
            name: point.name,
            color: point.color,
            lng: point.lng,
            lat: point.lat,
            reporter: point.reporter || '',
            remark: point.remark || '',
            creator_id: point.creator_id,
            creator_name: creator ? creator.username : '未知',
            created_at: point.created_at,
            images: pointImages.map(img => ({ id: img._id, filename: img.filename }))
        });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

// Create point (normal user and above)
router.post('/', requireRole('normal', 'advanced', 'admin'), async (req, res) => {
    try {
        const { name, color, lng, lat } = req.body;

        if (!name || !color || lng === undefined || lat === undefined) {
            return res.status(400).json({ error: '名称、颜色、经度和纬度不能为空' });
        }

        if (!['red', 'yellow', 'blue', 'green'].includes(color)) {
            return res.status(400).json({ error: '无效的颜色' });
        }

        const newPoint = await points.insert({
            name,
            color,
            lng: parseFloat(lng),
            lat: parseFloat(lat),
            reporter: req.body.reporter || '',
            remark: req.body.remark || '',
            creator_id: req.user.id,
            created_at: new Date()
        });

        // Log with detailed info
        await addLog(LOG_TYPES.POINT_CREATE, req.user.id, req.user.username, {
            point_name: name,
            lng: parseFloat(lng),
            lat: parseFloat(lat),
            color: color,
            reporter: req.body.reporter,
            remark: req.body.remark
        });

        res.status(201).json({
            id: newPoint._id,
            name: newPoint.name,
            color: newPoint.color,
            lng: newPoint.lng,
            lat: newPoint.lat,
            creator_id: newPoint.creator_id,
            created_at: newPoint.created_at
        });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

// Export points (advanced user and above)
router.get('/export', requireRole('advanced', 'admin'), async (req, res) => {
    try {
        const allPoints = await points.find({}).sort({ created_at: -1 });
        const exportData = allPoints.map(p => ({
            name: p.name,
            color: p.color,
            lng: p.lng,
            lat: p.lat,
            reporter: p.reporter || '',
            remark: p.remark || ''
        }));

        // Set headers for file download
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Content-Disposition', `attachment; filename=points_export_${Date.now()}.json`);
        res.json(exportData);
    } catch (err) {
        res.status(500).json({ error: '导出失败' });
    }
});

// Batch import points (advanced user and above)
router.post('/batch', requireRole('advanced', 'admin'), async (req, res) => {
    try {
        const { points: pointsData } = req.body;

        if (!Array.isArray(pointsData) || pointsData.length === 0) {
            return res.status(400).json({ error: '请提供有效的点位数据数组' });
        }

        // Get existing points for duplicate check
        const existingPoints = await points.find({});
        const existingCoords = new Set(
            existingPoints.map(p => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`)
        );

        const validColors = ['red', 'yellow', 'blue', 'green'];
        const imported = [];
        const errors = [];
        const skipped = [];

        for (let i = 0; i < pointsData.length; i++) {
            const p = pointsData[i];
            if (!p.name || !p.color || p.lng === undefined || p.lat === undefined) {
                errors.push({ index: i, error: '缺少必填字段' });
                continue;
            }
            if (!validColors.includes(p.color)) {
                errors.push({ index: i, error: '无效的颜色' });
                continue;
            }

            // Check for duplicate coordinates
            const coordKey = `${parseFloat(p.lng).toFixed(6)},${parseFloat(p.lat).toFixed(6)}`;
            if (existingCoords.has(coordKey)) {
                skipped.push({ index: i, name: p.name, reason: '经纬度已存在' });
                continue;
            }

            const newPoint = await points.insert({
                name: p.name,
                color: p.color,
                lng: parseFloat(p.lng),
                lat: parseFloat(p.lat),
                reporter: p.reporter || '',
                remark: p.remark || '',
                creator_id: req.user.id,
                created_at: new Date()
            });
            imported.push(newPoint._id);

            // Add to existing coords to prevent duplicates within same import
            existingCoords.add(coordKey);
        }

        // Log
        await addLog(LOG_TYPES.POINT_BATCH_IMPORT, req.user.id, req.user.username, {
            imported_count: imported.length,
            skipped_count: skipped.length,
            error_count: errors.length
        });

        res.json({
            success: true,
            imported_count: imported.length,
            skipped_count: skipped.length,
            skipped,
            errors
        });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

// Batch delete points (advanced user and above)
router.delete('/batch', requireRole('advanced', 'admin'), async (req, res) => {
    try {
        const { ids } = req.body;

        if (!Array.isArray(ids) || ids.length === 0) {
            return res.status(400).json({ error: '请提供要删除的点位ID数组' });
        }

        let deletedCount = 0;
        for (const id of ids) {
            const point = await points.findOne({ _id: id });
            if (point) {
                // Delete associated images
                const pointImages = await images.find({ point_id: id });
                for (const img of pointImages) {
                    const filePath = path.join(__dirname, '../public/uploads', img.filename);
                    if (fs.existsSync(filePath)) {
                        fs.unlinkSync(filePath);
                    }
                }
                await images.remove({ point_id: id }, { multi: true });
                await points.remove({ _id: id });
                deletedCount++;
            }
        }

        // Log
        await addLog(LOG_TYPES.POINT_BATCH_DELETE, req.user.id, req.user.username, {
            deleted_count: deletedCount,
            requested_count: ids.length
        });

        res.json({ success: true, deleted_count: deletedCount });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

// Update point (advanced user and above)
router.put('/:id', requireRole('advanced', 'admin'), async (req, res) => {
    try {
        const { id } = req.params;
        const { name, color, lng, lat, reporter, remark } = req.body;

        const point = await points.findOne({ _id: id });
        if (!point) {
            return res.status(404).json({ error: '点位不存在' });
        }

        const updates = {};
        if (name !== undefined) updates.name = name;
        if (color !== undefined && ['red', 'yellow', 'blue', 'green'].includes(color)) updates.color = color;
        if (lng !== undefined) updates.lng = parseFloat(lng);
        if (lat !== undefined) updates.lat = parseFloat(lat);
        if (reporter !== undefined) updates.reporter = reporter;
        if (remark !== undefined) updates.remark = remark;

        if (Object.keys(updates).length > 0) {
            await points.update({ _id: id }, { $set: updates });
        }

        // Track changes for logger
        const updatedPoint = {
            name: updates.name !== undefined ? updates.name : point.name,
            color: updates.color !== undefined ? updates.color : point.color,
            lng: updates.lng !== undefined ? updates.lng : point.lng,
            lat: updates.lat !== undefined ? updates.lat : point.lat,
            reporter: updates.reporter !== undefined ? updates.reporter : point.reporter,
            remark: updates.remark !== undefined ? updates.remark : point.remark
        };

        const changes = {};
        if (point.name !== updatedPoint.name) changes.name = { from: point.name, to: updatedPoint.name };
        if (point.color !== updatedPoint.color) changes.color = { from: point.color, to: updatedPoint.color };
        if (point.lng !== updatedPoint.lng) changes.lng = { from: point.lng, to: updatedPoint.lng };
        if (point.lat !== updatedPoint.lat) changes.lat = { from: point.lat, to: updatedPoint.lat };
        if (point.reporter !== updatedPoint.reporter) changes.reporter = { from: point.reporter, to: updatedPoint.reporter };
        if (point.remark !== updatedPoint.remark) changes.remark = { from: point.remark, to: updatedPoint.remark };

        await addLog(LOG_TYPES.POINT_UPDATE, req.user.id, req.user.username, {
            point_id: id,
            point_name: point.name,
            changes: changes
        });

        const finalPoint = await points.findOne({ _id: id });
        const creator = await users.findOne({ _id: finalPoint.creator_id });

        res.json({
            id: finalPoint._id,
            name: finalPoint.name,
            color: finalPoint.color,
            lng: finalPoint.lng,
            lat: updatedPoint.lat,
            creator_id: updatedPoint.creator_id,
            creator_name: creator ? creator.username : '未知',
            created_at: updatedPoint.created_at
        });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

// Delete point (advanced user and above)
router.delete('/:id', requireRole('advanced', 'admin'), async (req, res) => {
    try {
        const { id } = req.params;

        const point = await points.findOne({ _id: id });
        if (!point) {
            return res.status(404).json({ error: '点位不存在' });
        }

        // Delete associated images from filesystem
        const pointImages = await images.find({ point_id: id });
        for (const img of pointImages) {
            // Check reference count before deleting physical file
            const refCount = await images.count({ filename: img.filename });
            if (refCount <= 1) { // Only this record (or somehow 0) references it
                const filePath = path.join(__dirname, '../public/uploads', img.filename);
                if (fs.existsSync(filePath)) {
                    fs.unlinkSync(filePath);
                    console.log(`Deleted physical file: ${img.filename}`);
                }
            } else {
                console.log(`File ${img.filename} has ${refCount} references, keeping physical file.`);
            }
        }

        // Delete images from database
        await images.remove({ point_id: id }, { multi: true });

        // Delete point
        await points.remove({ _id: id });

        // Log with detailed info
        await addLog(LOG_TYPES.POINT_DELETE, req.user.id, req.user.username, {
            point_name: point.name,
            lng: point.lng,
            lat: point.lat,
            color: point.color,
            media_count: pointImages.length
        });

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

// Calculate MD5 of a file
function calculateFileMD5(filePath) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('md5');
        const stream = fs.createReadStream(filePath);
        stream.on('error', err => reject(err));
        stream.on('data', chunk => hash.update(chunk));
        stream.on('end', () => resolve(hash.digest('hex')));
    });
}

// Upload image for point (normal user and above)
router.post('/:id/images', requireRole('normal', 'advanced', 'admin'), upload.single('image'), async (req, res) => {
    try {
        const { id } = req.params;

        const point = await points.findOne({ _id: id });
        if (!point) {
            // Delete uploaded file if point not found
            if (req.file) fs.unlinkSync(req.file.path);
            return res.status(404).json({ error: '点位不存在' });
        }

        // Check image count limit
        const imageCount = await images.count({ point_id: id });
        if (imageCount >= 3) {
            // Delete uploaded file
            if (req.file) {
                fs.unlinkSync(req.file.path);
            }
            return res.status(400).json({ error: '每个点位最多只能添加3张图片' });
        }

        if (!req.file) {
            return res.status(400).json({ error: '请选择要上传的图片或视频' });
        }

        // Calculate MD5 of the new file
        const md5 = await calculateFileMD5(req.file.path);
        let filename = req.file.filename;

        // Check for existing file with same MD5
        const existingImage = await images.findOne({ md5: md5 });
        if (existingImage) {
            // Found duplicate! Use existing filename and delete the new temp file
            // But check if the existing file actually exists on disk
            const existingFilePath = path.join(__dirname, '../public/uploads', existingImage.filename);
            if (fs.existsSync(existingFilePath)) {
                console.log(`Duplicate file detected (MD5: ${md5}). Using existing file: ${existingImage.filename}`);
                fs.unlinkSync(req.file.path); // Delete the newly uploaded duplicate
                filename = existingImage.filename; // Use the existing filename
            }
        }

        const newImage = await images.insert({
            point_id: id,
            filename: filename,
            md5: md5,
            created_at: new Date()
        });

        // Determine if it's image or video
        const ext = path.extname(filename).slice(1).toLowerCase();
        const videoExts = ['mp4', 'webm', 'mov', 'avi', 'mkv'];
        const mediaType = videoExts.includes(ext) ? '视频' : '图片';

        // Log media upload
        await addLog(LOG_TYPES.MEDIA_UPLOAD, req.user.id, req.user.username, {
            point_name: point.name,
            point_id: id,
            media_type: mediaType,
            filename: filename,
            is_duplicate: filename !== req.file.filename
        });

        res.status(201).json({
            id: newImage._id,
            filename: filename
        });
    } catch (err) {
        console.error('Upload error:', err);
        // Clean up uploaded file on error
        if (req.file && fs.existsSync(req.file.path)) {
            fs.unlinkSync(req.file.path);
        }
        res.status(500).json({ error: '服务器错误' });
    }
});

// Delete image from point (advanced user and above)
router.delete('/:id/images/:imageId', requireRole('advanced', 'admin'), async (req, res) => {
    try {
        const { id, imageId } = req.params;

        const image = await images.findOne({ _id: imageId, point_id: id });
        if (!image) {
            return res.status(404).json({ error: '图片不存在' });
        }

        const point = await points.findOne({ _id: id });

        // Check if other records rely on this file
        const refCount = await images.count({ filename: image.filename });

        // Only delete physical file if this is the last reference
        if (refCount <= 1) {
            const filePath = path.join(__dirname, '../public/uploads', image.filename);
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
                console.log(`Deleted physical file: ${image.filename}`);
            }
        } else {
            console.log(`File ${image.filename} has ${refCount} references, keeping physical file.`);
        }

        await images.remove({ _id: imageId });

        // Log media delete
        await addLog(LOG_TYPES.MEDIA_DELETE, req.user.id, req.user.username, {
            point_name: point ? point.name : '未知',
            point_id: id,
            media_type: mediaType,
            filename: image.filename
        });

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: '服务器错误' });
    }
});

module.exports = router;
