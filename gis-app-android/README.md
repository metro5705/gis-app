# 隐患管理 Android 客户端

原生 Android 客户端，参照 `gis-app-ios` 的界面、操作逻辑和移动端功能实现。项目目录：`E:\Documents\Code\gis-app\gis-app-android`。

## 技术栈

- Kotlin + Jetpack Compose + Material 3
- ViewModel + StateFlow
- Retrofit + OkHttp + Gson
- DataStore Preferences
- 高德地图 Android SDK
- Gradle 8.9 / AGP 8.7.3 / Kotlin 2.0.21
- `minSdk 26`，`applicationId = com.local.hazardmanagement`
- 当前版本 `0.0.5`（`versionCode = 5`）

## 密钥配置

密钥只放在本地 `local.properties`，不要提交到仓库：

```properties
sdk.dir=C:/Users/Jeff/AppData/Local/Android/Sdk
AMAP_WEB_KEY=...
AMAP_WEB_SECURITY_CODE=...
AMAP_WEB_SERVICE_KEY=...
AMAP_ANDROID_KEY=
```

用户已提供的 Web 端 Key、安全密钥和 Web 服务 Key 已写入本机 `local.properties`。`AMAP_ANDROID_KEY` 需使用高德 Android SDK Key；未填写时地图页会显示“缺少 Android Key”，不会误用 Web Key。

## 构建

```powershell
cd E:\Documents\Code\gis-app\gis-app-android
$env:JAVA_HOME='E:\Documents\Code\gis-app\.tmp\jdk-17'
$env:ANDROID_HOME='C:\Users\Jeff\AppData\Local\Android\Sdk'
$env:ANDROID_SDK_ROOT=$env:ANDROID_HOME
$env:PATH="$env:JAVA_HOME\bin;$env:PATH"
.\gradlew.bat testDebugUnitTest --no-daemon
.\gradlew.bat assembleRelease --no-daemon
```

压缩优化后的 APK 输出：`app\build\outputs\apk\release\app-release.apk`。交付文件为项目根目录的 `gis-app-android-0.0.5.apk`。为保证可覆盖安装旧版本，当前 release 构建沿用同一台构建机的既有签名证书。

## 使用流程

1. 启动服务端，在手机可访问的地址暴露 `/api/health`；App 默认连接 `https://dt.636096.xyz:443`。
2. App 启动后直接进入登录页；右上角齿轮可修改服务器协议、域名/IP 和端口。
3. 登录前需勾选同意隐私政策；登录成功后会保存令牌，下次启动时令牌仍有效即可直接进入主界面。
4. 登录后进入主界面：地图、列表、设置三个 Tab。
5. 地图/列表支持施工模式与验收模式、搜索、筛选、刷新、点位详情、新增/编辑/删除和媒体操作。
6. 设置页显示当前版本，可从 Web 服务器检查、下载、校验并安装新版本。

HTTP 明文连接已为用户配置的服务器地址放开，以支持局域网或测试服务器；正式公网部署建议使用 HTTPS。

## 功能对齐

- 服务器连接：`/api/health`、`/api/mobile/bootstrap`、登录、恢复登录、强制改密。
- 点位：列表、详情、新增、编辑、删除、施工/验收状态、派单状态、可见范围、验收工作量。
- 媒体：整改前、整改后、验收媒体上传/删除/预览，水印照片识别。
- 地图：服务端存储 WGS84 坐标，显示时通过高德 Android SDK 的 GPS 坐标转换器转为高德坐标；支持点位 Marker、当前定位、详情弹窗和高德导航 URI。
- 新增点位：可获取设备当前位置并直接以 WGS84 经纬度自动填入表单。
- 地图显示：图标状态映射、动态图标颜色、点位名称样式、标签缩放阈值与视口裁剪阈值均使用 Web 端公开配置。
- 隐私：登录前强制勾选同意，点击登录按钮上方的隐私政策文字可查看完整内容。
- 更新：`/api/mobile/android-update` 检查版本，下载后校验大小与 SHA-256，再调起系统 APK 安装界面。
- 权限：普通用户可新增/上传；高级用户可编辑删除施工模式数据；验收模式仅管理员可操作。

## 以后如何发布新版本

1. 修改 `app/build.gradle.kts`，递增 `versionCode` 并填写新的 `versionName`。
2. 运行单元测试和 `assembleRelease`（以后每个版本必须沿用同一证书，否则无法覆盖安装）。
3. 在 Web 项目根目录执行：

```powershell
npm run publish:android -- .\gis-app-android\app\build\outputs\apk\release\app-release.apk 0.0.5 5 "本次更新说明"
```

4. 部署并重启 Web 服务，确认 `/api/mobile/android-update` 返回新版本，且 `apk_url` 可以下载。客户端在设置中点“检查更新”即可安装。
