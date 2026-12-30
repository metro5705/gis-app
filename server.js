const express = require('express');
const cors = require('cors');
const path = require('path');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const compression = require('compression');
const { loadAmapConfigIntoProcess } = require('./lib/amap-config');
const { MAX_VIDEO_SIZE_MB } = require('./lib/mobile-config');

loadAmapConfigIntoProcess();

const { authenticate, requireStaticAuth } = require('./middleware/auth');
const { getLoginAttemptKey } = require('./lib/login-rate-limit');
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const roleRoutes = require('./routes/roles');
const regionRoutes = require('./routes/regions');
const pointRoutes = require('./routes/points');
const logRoutes = require('./routes/logs');
const settingsRoutes = require('./routes/settings');
const systemRoutes = require('./routes/system');
const recycleBinRoutes = require('./routes/recycle-bin');
const { backfillPointSerialIds } = require('./lib/point-serial-service');
const { initializeAdminAccounts } = require('./db/database');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
// Matches multer's fileSize cap (the video upload limit), so the size-limit message is accurate.
const MAX_MEDIA_SIZE_MB = MAX_VIDEO_SIZE_MB;

// Only the local Nginx reverse proxy may supply the client IP headers.
app.set('trust proxy', 'loopback');

// Security Headers (M1 fix)
// Configured for Amap compatibility (requires unsafe-eval, blob workers, etc.)
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", "webapi.amap.com", "restapi.amap.com", "cdn.jsdelivr.net", "*.amap.com", "blob:"],
            workerSrc: ["'self'", "blob:"],
            styleSrc: ["'self'", "'unsafe-inline'", "fonts.googleapis.com"],
            imgSrc: ["'self'", "data:", "blob:", "*"],
            fontSrc: ["'self'", "fonts.gstatic.com"],
            connectSrc: ["*"], // Allow all connections for map tiles/data
            upgradeInsecureRequests: null // Keep HTTP assets from being forced to HTTPS.
        }
    },
    crossOriginEmbedderPolicy: false
}));

// CORS Configuration (H2 fix)
const corsOrigin = process.env.CORS_ORIGIN || '*'; // Set to specific domain in production
const corsOptions = {
    origin: corsOrigin,
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Client-Device-Id'],
    // credentials cannot be combined with a wildcard origin; only enable it for an explicit allowlist.
    credentials: corsOrigin !== '*',
    maxAge: 86400 // 24 hours
};
app.use(cors(corsOptions));

// Rate Limiting (H3 fix)
const generalLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 100, // 100 requests per minute
    message: { error: '请求过于频繁，请稍后再试' },
    standardHeaders: true,
    legacyHeaders: false
});

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 5, // 5 login attempts
    message: { error: '登录失败次数过多，请15分钟后再试' },
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: getLoginAttemptKey,
    skipSuccessfulRequests: true
});

app.use('/api', generalLimiter);
app.use('/api/auth/login', loginLimiter);
app.use('/mobile-dashboard', generalLimiter);

// Enable Gzip compression (quick win for performance)
app.use(compression());

// Body parsing
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// ---- 受保护的静态资源：/uploads（用户上传的图片/视频，需登录才能访问）----
// 必须在公开的 express.static(public) 之前注册，否则会被后者无鉴权地服务。
// 浏览器 <img>/<video> 标签不会发送 Authorization header，因此通过 HttpOnly cookie 鉴权。
const UPLOADS_DIR = path.join(__dirname, 'public', 'uploads');
app.use('/uploads', requireStaticAuth, express.static(UPLOADS_DIR, {
    maxAge: '1d',
    etag: true
}));

// Read-only WebView entry; do not allow dashboard cookies on other API routes.
app.use('/mobile-dashboard', require('./routes/mobile-dashboard'));

// 公开静态资源（html/css/js/assets/downloads 等，无需鉴权）
app.use(express.static(path.join(__dirname, 'public'), {
    maxAge: '1d', // Cache static assets for 1 day
    etag: true,
    setHeaders: (res, filePath) => {
        // HTML 不缓存：确保页面结构/依赖引用更新后立即生效（JS/CSS 仍靠版本号查询参数刷新）
        if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
        }
    }
}));

// Auth middleware (sets req.user if valid token)
app.use(authenticate);

// API Routes
app.use('/api', systemRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/roles', roleRoutes);
app.use('/api/regions', regionRoutes);
app.use('/api/points', pointRoutes);
app.use('/api/logs', logRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/recycle-bin', recycleBinRoutes);
app.use('/api/watermarks', require('./routes/watermarks')());

// Error handling (including multer errors)
app.use((err, req, res, next) => {
    console.error(err.stack);

    // Handle multer errors
    if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: `文件大小超过限制（最大${MAX_MEDIA_SIZE_MB}MB）` });
    }

    // Do not leak internal error details to clients in production.
    if (process.env.NODE_ENV === 'production') {
        return res.status(500).json({ error: '服务器错误' });
    }

    res.status(500).json({ error: err.message || '服务器错误' });
});

// Start server
regionRoutes.initializeRegions().then(initializeAdminAccounts).then(() => {
    app.listen(PORT, HOST, () => {
        console.log(`GIS Point App running at http://${HOST}:${PORT}`);

        // 启动后为存量点位（含回收站中已删除的点位）补齐不可重复的 14 位点位ID
        backfillPointSerialIds().catch(err => {
            console.error('Failed to backfill point serial ids:', err);
        });
    });
}).catch(err => {
    console.error('Failed to initialize GIS:', err);
    process.exitCode = 1;
});
