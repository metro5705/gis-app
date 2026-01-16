# GIS 点位管理系统

一个基于高德地图的 GIS 点位管理 Web 应用，支持点位的增删改查、图片/视频上传、用户权限管理等功能。

## 功能特性

### 🗺️ 地图功能
- 基于高德地图 API 的点位展示
- 支持 WGS84 ↔ GCJ02 坐标自动转换
- 点位按状态分类显示（已完工/待割接/无法完工/待施工）
- 点位详情悬浮窗（支持同时打开多个，最多3个）
- 编辑模式下支持拖拽点位修改坐标

### 👤 用户系统
- JWT 身份认证
- 三级角色权限（普通用户/高级用户/管理员）
- 用户管理功能（管理员专属）

### 📸 媒体管理
- 图片上传（≤10MB）
- 视频上传（≤20MB）
- MD5 去重（避免重复存储相同文件）
- 引用计数删除（多点位共享文件时只删除引用）

### 📊 管理后台
- 点位管理（批量删除、数据导入/导出）
- 用户管理
- 操作日志（分页、归档）

## 技术栈

- **后端**: Node.js + Express
- **数据库**: NeDB (嵌入式)
- **认证**: JWT (JSON Web Token)
- **前端**: 原生 HTML/CSS/JavaScript
- **地图**: 高德地图 JS API

## 安装部署

### 1. 安装依赖
```bash
npm install
```

### 2. 启动服务
```bash
npm start
```

### 3. 访问应用
打开浏览器访问 `http://localhost:3000`

## 默认账户

| 用户名 | 密码 | 角色 |
|--------|------|------|
| admin | admin | 管理员 |

## 项目结构

```
gis-app/
├── server.js           # 服务器入口
├── package.json        # 项目配置
├── db/                 # 数据库文件
│   └── database.js     # 数据库初始化
├── data/               # NeDB 数据文件
├── middleware/         # 中间件
│   └── auth.js         # 认证中间件
├── routes/             # API 路由
│   ├── auth.js         # 认证接口
│   ├── points.js       # 点位接口
│   ├── users.js        # 用户接口
│   └── logs.js         # 日志接口
└── public/             # 静态资源
    ├── index.html      # 主页面
    ├── admin.html      # 管理后台
    ├── css/            # 样式文件
    ├── js/             # 脚本文件
    └── uploads/        # 上传文件目录
```

## API 接口

### 认证
- `POST /api/auth/login` - 用户登录
- `GET /api/auth/me` - 获取当前用户

### 点位
- `GET /api/points` - 获取点位列表
- `GET /api/points/:id` - 获取点位详情
- `POST /api/points` - 创建点位
- `PUT /api/points/:id` - 更新点位
- `DELETE /api/points/:id` - 删除点位
- `GET /api/points/export` - 导出点位
- `POST /api/points/batch` - 批量导入

### 媒体
- `POST /api/points/:id/images` - 上传图片/视频
- `DELETE /api/points/:id/images/:imageId` - 删除图片/视频

### 用户 (管理员)
- `GET /api/users` - 获取用户列表
- `POST /api/users` - 创建用户
- `PUT /api/users/:id` - 更新用户
- `DELETE /api/users/:id` - 删除用户

### 日志 (管理员)
- `GET /api/logs` - 获取操作日志

## 许可证

MIT License
