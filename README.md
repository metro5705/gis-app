# GIS 点位管理系统

一个基于高德地图的 GIS 点位管理 Web 应用，支持点位的增删改查、图片/视频上传、用户权限管理等功能。

## 功能特性

### 🗺️ 地图功能
- 基于高德地图 API 的点位展示
- 支持 WGS84 ↔ GCJ02 坐标自动转换
- 点位按状态分类显示（已完工/待割接/无法完工/待施工）
- 点位详情悬浮窗（支持同时打开多个，最多3个）
- 编辑模式下支持拖拽点位修改坐标
- 点位搜索功能（登录用户可用）
- 深色/浅色主题切换

### 👤 用户系统
- JWT 身份认证
- 三级角色权限（普通用户/高级用户/管理员）
- 用户管理功能（管理员专属）
- 自动登出定时器

### 📸 媒体管理
- 图片上传（≤20MB）
- 视频上传（≤50MB）
- 整治前最多3个、整治后最多3个、验收最多9个媒体文件
- MD5 去重（避免重复存储相同文件）
- 删除后进入回收站，永久删除时仅清理无其他引用的物理文件
- 水印照片识别（通过二维码提取坐标信息）

### 📊 管理后台
- 点位管理（批量删除、数据导入/导出）
- 支持 JSON/XLSX/XLS 格式导入导出
- 用户管理
- 操作日志（分页、筛选）
- 回收站（管理员专属，可还原或永久删除点位及图片/视频）

## 技术栈

- **后端**: Node.js + Express
- **数据库**: NeDB (嵌入式)
- **认证**: JWT (JSON Web Token)
- **前端**: 原生 HTML/CSS/JavaScript
- **地图**: 高德地图 JS API 2.0
- **二维码识别**: jsQR

## 安装部署

### 1. 安装依赖
```bash
npm install
```

### 2. 启动服务
高德地图 Web 配置保存在服务器本地 `.env/config.env`，该目录已被 Git 忽略：

```ini
AMAP_WEB_KEY="<your-key>"
AMAP_WEB_SECURITY_CODE="<your-security-code>"
AMAP_ANDROID_KEY="<your-android-key>"
```

管理员也可以在 Web 控制台的“设置 → 高德地图 API 配置”中填写，保存后立即写入该文件。文件配置优先于同名进程环境变量，真实值不要提交到源码仓库。

```bash
npm start
```

服务默认启动在端口 3000，如需修改可设置环境变量：
```bash
PORT=8080 npm start
```

### 3. 访问应用
打开浏览器访问 `http://localhost:3000`

局域网手机访问时，请使用服务器的实际局域网 IP，例如 `http://192.168.1.20:3000`，并在防火墙中允许对应 TCP 端口。可通过 `GET /api/health` 检查连通性。

## 发布内容与敏感文件

本仓库只保存 Web/服务端源码和必要的前端资源，不包含数据库、用户上传文件、运行日志、环境配置、API 密钥、签名文件或本地凭据。Android/iOS 原生工程不在本仓库维护；Android 安装包只作为 GitHub Release 附件发布。

请在部署环境通过环境变量或服务器本地的 `.env/config.env` 配置密钥和管理员密码，不要把真实凭据写入源码或文档。

## 项目结构

```
gis-app/
├── server.js           # 服务器入口
├── package.json        # 项目配置
├── db/                 # 数据库模块
│   └── database.js     # 数据库初始化
├── middleware/         # 中间件
│   └── auth.js         # 认证中间件
├── routes/             # API 路由
│   ├── auth.js         # 认证接口
│   ├── points.js       # 点位接口
│   ├── users.js        # 用户接口
│   └── logs.js         # 日志接口
└── public/             # 静态资源
    ├── index.html      # 主页面（地图）
    ├── admin.html      # 管理后台
    ├── css/            # 样式文件
    │   ├── style.css   # 主页样式
    │   └── admin.css   # 后台样式
    ├── js/             # 脚本文件
    │   ├── app.js      # 主应用逻辑
    │   ├── api.js      # API 封装
    │   └── admin.js    # 后台逻辑
    └── downloads/      # 发布元数据；APK 通过 GitHub Release 分发
```

## API 接口

### 认证
- `POST /api/auth/login` - 用户登录
- `POST /api/auth/logout` - 用户登出
- `GET /api/auth/me` - 获取当前用户信息

### 点位
- `GET /api/health` - 服务健康检查
- `GET /api/mobile/bootstrap` - 移动客户端能力与公开配置
- `GET /api/mobile/android-update` - Android 最新安装包版本、下载地址与校验信息

## 发布 Android 客户端更新

Android 客户端以 `versionCode` 判断是否有新版本，只有服务器清单中的版本码大于已安装版本码时才会提示更新。原生工程不随本仓库上传；生成并签名 APK 后，将最新 APK 上传到对应的 GitHub Release，并同步更新部署环境中的 `public/downloads/android/latest.json`。

```powershell
npm run publish:android -- /path/to/app-release.apk 0.3.6 36 "本次更新说明"
```

该命令会计算 SHA-256 与文件大小，并原子更新 `latest.json`。随后重新部署 Web 服务即可；请确认下载地址和 Release 附件使用同一个 APK，优先使用 HTTPS。不要只修改 `versionName`，每次发布必须递增 `versionCode`。所有后续 APK 还必须使用与首个已安装版本相同的签名证书，否则 Android 会拒绝覆盖安装；正式部署应使用固定保管的 release 签名，而不是在不同机器上临时生成签名。
- `GET /api/points` - 获取点位列表（支持 color 筛选）
- `GET /api/points/:id` - 获取点位详情
- `POST /api/points` - 创建点位
- `PUT /api/points/:id` - 更新点位
- `DELETE /api/points/:id` - 删除点位
- `DELETE /api/points/batch` - 批量删除点位
- `GET /api/points/export` - 导出点位数据
- `POST /api/points/batch` - 批量导入点位
- `POST /api/points/parse-watermark-url` - 解析水印 URL
- `POST /api/points/parse-watermark-image` - 解析水印照片

### 媒体
- `POST /api/points/:id/images` - 上传图片/视频
- `DELETE /api/points/:id/images/:imageId` - 删除图片/视频

### 用户 (管理员)
- `GET /api/users` - 获取用户列表
- `POST /api/users` - 创建用户
- `PUT /api/users/:id` - 更新用户
- `DELETE /api/users/:id` - 删除用户

### 日志 (管理员)
- `GET /api/logs` - 获取操作日志（支持分页和类型筛选）

### 回收站 (管理员)
- `GET /api/recycle-bin` - 获取已删除的点位及图片/视频
- `POST /api/recycle-bin/:id/restore` - 还原回收站项目
- `DELETE /api/recycle-bin/:id` - 永久删除回收站项目及无其他引用的媒体文件

## 用户角色权限

| 功能 | 普通用户 | 高级用户 | 管理员 |
|------|:--------:|:--------:|:------:|
| 查看地图 | ✓ | ✓ | ✓ |
| 查看点位详情 | ✓ | ✓ | ✓ |
| 搜索点位 | ✓ | ✓ | ✓ |
| 上传媒体 | ✓ | ✓ | ✓ |
| 添加点位 | ✓ | ✓ | ✓ |
| 编辑点位 | - | ✓ | ✓ |
| 删除点位 | - | ✓ | ✓ |
| 访问控制台 | - | ✓ | ✓ |
| 管理用户 | - | - | ✓ |
| 查看日志 | - | - | ✓ |
| 管理回收站 | - | - | ✓ |

## 许可证

MIT License
