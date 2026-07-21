# 隐患管理 iOS 客户端

原生 SwiftUI + MapKit 客户端，支持 iOS 17 及以上版本。它使用本仓库根目录的 Node.js/Express 项目作为服务端，不包含 Web 管理后台功能。

iOS 当前使用 MapKit，不直接使用高德 Web Key。服务器仍会通过 `/api/mobile/bootstrap` 下发 `AMAP_WEB_KEY` 与 `AMAP_WEB_SECURITY_CODE`；以后若客户端功能需要这两个值，必须使用该服务器配置，不得内置到 iOS 工程。

## 使用 Xcode 打开

1. 在 macOS 安装 Xcode 15 或更高版本。
2. 打开 `HazardManagement.xcodeproj`。
3. 选择 `HazardManagement` target，在 Signing & Capabilities 中选择自己的开发团队，并按需修改默认 bundle identifier `com.local.HazardManagement`。
4. 选择 iOS 17+ 模拟器或真机运行。

## 连接服务端

先在服务端目录安装依赖并启动：

```bash
npm install
npm start
```

App 默认连接 `https://dt.636096.xyz:443`。如需切换到其他服务器，可在登录页右上角的齿轮中修改协议、域名或 IP 和端口，先点“测试连接”，成功后再点“保存并连接”。

可先在手机浏览器访问以下地址验证网络是否可达：

```text
https://dt.636096.xyz:443/api/health
```

若无法访问，请检查域名证书、反向代理和服务器防火墙是否允许 HTTPS 443 端口。

## 登录与权限

- 客户端登录后才加载有权访问区域内的点位。
- 普通用户可新增点位和上传媒体。
- 高级用户、管理员可编辑、删除点位和媒体。
- 首次登录被要求改密时，必须先完成密码修改。
- 用户管理、日志和全局配置仍在 Web 管理后台完成，不在 iOS App 内提供。

## 系统权限

- 本地网络：连接用户填写的局域网服务器。
- 位置：在地图上显示当前位置。
- 相机：拍摄现场图片或视频。
- 照片：从系统照片选择图片或视频。
- 麦克风：录制现场视频中的声音。

拒绝某项权限不会影响无关功能，可在 iOS“设置”中重新授权。

## 构建与测试

在 `gis-app-ios` 目录执行：

```bash
xcodebuild -project HazardManagement.xcodeproj \
  -scheme HazardManagement \
  -destination 'platform=iOS Simulator,name=iPhone 16 Pro' \
  test
```

若本机没有该模拟器，先执行 `xcrun simctl list devices available`，然后只替换 destination 中的设备名称。真机运行需要有效签名团队；模拟器测试无需连接真实相机。

## App 图标

图标由根目录的 `public/assets/markers/pin_yellow.svg` 在不透明白底上生成。源 SVG 变化后，从仓库根目录执行：

```bash
node scripts/generate-ios-app-icon.js
node --test tests/ios-app-icon.test.js
```
