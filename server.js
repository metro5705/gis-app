const express = require('express');
const cors = require('cors');
const path = require('path');

const { authenticate } = require('./middleware/auth');
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const pointRoutes = require('./routes/points');
const logRoutes = require('./routes/logs');

const app = express();
const PORT = process.env.PORT || 3000;
const MAX_MEDIA_SIZE_MB = 100;

// Middleware
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Static files
app.use(express.static(path.join(__dirname, 'public')));

// Auth middleware (sets req.user if valid token)
app.use(authenticate);

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/points', pointRoutes);
app.use('/api/logs', logRoutes);

// Error handling (including multer errors)
app.use((err, req, res, next) => {
    console.error(err.stack);

    // Handle multer errors
    if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: `文件大小超过限制（最大${MAX_MEDIA_SIZE_MB}MB）` });
    }

    res.status(500).json({ error: err.message || '服务器错误' });
});

// Start server
app.listen(PORT, () => {
    console.log(`GIS Point App running at http://localhost:${PORT}`);
});
