@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package com.local.hazardmanagement.ui

import android.content.Intent
import android.content.ActivityNotFoundException
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import coil.compose.AsyncImage
import com.local.hazardmanagement.*
import com.local.hazardmanagement.R
import com.local.hazardmanagement.core.ServerConfiguration
import com.local.hazardmanagement.core.ServerScheme
import com.local.hazardmanagement.core.normalizedServerHost
import com.local.hazardmanagement.geo.CoordinateTransform
import com.local.hazardmanagement.map.MarkerStyleResolver
import com.local.hazardmanagement.model.*
import com.local.hazardmanagement.points.MediaValidator
import com.local.hazardmanagement.points.PointDraft
import com.local.hazardmanagement.points.acceptanceWorkloadFields
import com.local.hazardmanagement.session.PermissionPolicy
import kotlinx.coroutines.launch
import java.net.URLEncoder
import java.util.Locale

@Composable
fun HazardApp(state: AppUiState, viewModel: AppViewModel) {
    when (state.destination) {
        RootDestination.Login -> LoginScreen(state, viewModel)
        RootDestination.Main -> MainTabs(state, viewModel)
    }
    if (state.isPresentingPasswordChange) {
        ChangePasswordDialog(state, viewModel, mandatory = state.user?.mustChangePassword == true)
    }
}

@Composable
private fun LoginScreen(state: AppUiState, viewModel: AppViewModel) {
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var privacyOpen by remember { mutableStateOf(false) }
    var settingsOpen by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.35f)), contentAlignment = Alignment.Center) {
        ElevatedCard(Modifier.padding(24.dp).widthIn(max = 420.dp).fillMaxWidth()) {
            Column(Modifier.padding(22.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Image(
                painter = painterResource(R.drawable.app_logo),
                contentDescription = null,
                contentScale = ContentScale.Fit,
                modifier = Modifier.size(96.dp).clip(RoundedCornerShape(22.dp))
            )
            Text("隐患管理", style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.Bold)
            Text("登录后查看地图和点位", color = MaterialTheme.colorScheme.onSurfaceVariant)
            OutlinedTextField(username, { username = it }, label = { Text("用户名") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(password, { password = it }, label = { Text("密码") }, singleLine = true, visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
            if (state.isConnecting) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                    Text("正在连接服务器…", style = MaterialTheme.typography.bodySmall)
                }
            }
            state.errorMessage?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.fillMaxWidth()) }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Checkbox(
                    checked = state.hasAcceptedPrivacyPolicy,
                    onCheckedChange = viewModel::setPrivacyPolicyAccepted,
                    modifier = Modifier.semantics { contentDescription = "同意隐私政策" }
                )
                Text(
                    "我已阅读并同意《隐私政策》",
                    modifier = Modifier.weight(1f).clickable { privacyOpen = true },
                    style = MaterialTheme.typography.bodySmall,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
            Button(
                onClick = { viewModel.login(username, password) },
                enabled = username.trim().isNotEmpty() &&
                    password.isNotEmpty() &&
                    state.hasAcceptedPrivacyPolicy &&
                    state.isConnectionReady &&
                    !state.isLoading,
                modifier = Modifier.fillMaxWidth().height(52.dp)
            ) {
                if (state.isLoading) CircularProgressIndicator(Modifier.size(20.dp), color = Color.White) else Text("登录")
            }
            }
        }
        IconButton(
            onClick = { settingsOpen = true },
            modifier = Modifier.align(Alignment.TopEnd).padding(16.dp)
        ) {
            Icon(Icons.Default.Settings, contentDescription = "服务器设置")
        }
    }
    if (privacyOpen) {
        PrivacyPolicyDialog(onClose = { privacyOpen = false })
    }
    if (settingsOpen) {
        Dialog(
            onDismissRequest = { settingsOpen = false },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            Surface(Modifier.fillMaxSize(), shape = RectangleShape) {
                SettingsScreen(
                    state = state,
                    viewModel = viewModel,
                    isInitialSetup = true,
                    onClose = { settingsOpen = false }
                )
            }
        }
    }
}

@Composable
private fun PrivacyPolicyContent() {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("版本 1.0 · 更新日期：2026-07-16", color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text("本应用用于隐患点位的地图查看、施工处理和验收管理。使用前请阅读以下内容：")
        Text("1. 服务器与账号：您填写的服务器地址保存在本机；登录信息会发送到您指定的 Web 服务器，登录令牌与随机设备标识保存在本机，用于身份验证和登录安全。")
        Text("2. 定位与地图：仅在地图定位、选择当前位置或导航时使用位置信息。地图展示由高德地图 SDK 提供，高德可能按其规则处理网络、设备和定位信息。")
        Text("3. 相册与文件：仅在您选择或上传施工及验收媒体时，通过系统选择器读取您所选的照片、视频或文件，内容会上传到您配置的 Web 服务器；本应用不使用相机拍摄。")
        Text("4. 应用更新：仅在您点击检查或下载更新时访问 Web 服务器的 Android 更新信息并下载 APK；下载完成后会校验文件大小和 SHA-256，再调起系统安装界面。")
        Text("5. 数据共享与保存：业务数据由您指定的 Web 服务器保存；除提供地图能力、完成业务请求或法律要求外，本应用不会主动向无关第三方提供业务数据。")
        Text("6. 您的选择：您可在系统设置中撤回定位权限；业务数据的查询、更正与删除请联系所连接 Web 系统的管理员。")
    }
}

@Composable
private fun SettingsScreen(
    state: AppUiState,
    viewModel: AppViewModel,
    isInitialSetup: Boolean,
    onClose: (() -> Unit)? = null
) {
    var scheme by remember(state.configuration) { mutableStateOf(state.configuration?.scheme ?: ServerScheme.Https) }
    var host by remember(state.configuration) { mutableStateOf(state.configuration?.host ?: "") }
    var port by remember(state.configuration) { mutableStateOf(state.configuration?.port?.toString() ?: "443") }
    val candidate = remember(scheme, host, port) { port.toIntOrNull()?.let { ServerConfiguration.create(scheme, normalizedServerHost(host), it) } }
    val sectionModifier = Modifier.widthIn(max = 560.dp).fillMaxWidth()
    LazyColumn(
        Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.35f)),
        contentPadding = PaddingValues(18.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        item {
            Column(sectionModifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        if (isInitialSetup) "服务器设置" else "设置",
                        style = MaterialTheme.typography.headlineSmall,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.weight(1f)
                    )
                    onClose?.let { close ->
                        IconButton(onClick = close) {
                            Icon(Icons.Default.Close, contentDescription = "关闭服务器设置")
                        }
                    }
                }
                if (isInitialSetup && state.errorMessage != null) Text(state.errorMessage, color = MaterialTheme.colorScheme.error)
            }
        }
        item {
            ElevatedCard(sectionModifier) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Default.Storage, null, tint = MaterialTheme.colorScheme.primary)
                        Text("服务器", style = MaterialTheme.typography.titleMedium)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(scheme == ServerScheme.Http, { scheme = ServerScheme.Http }, label = { Text("HTTP") })
                        FilterChip(scheme == ServerScheme.Https, { scheme = ServerScheme.Https }, label = { Text("HTTPS") })
                    }
                    OutlinedTextField(host, { host = it }, label = { Text("IP 地址或域名") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                    OutlinedTextField(port, { port = it.filter(Char::isDigit) }, label = { Text("端口") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth(), singleLine = true)
                }
            }
        }
        item {
            ElevatedCard(sectionModifier) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Default.NetworkCheck, null, tint = MaterialTheme.colorScheme.primary)
                        Text("连接检查", style = MaterialTheme.typography.titleMedium)
                    }
                    Text(connectionText(state), color = if (state.connectionTestState == ConnectionTestState.Failure) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface)
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedButton(onClick = { candidate?.let(viewModel::testConnection) }, enabled = candidate != null && state.connectionTestState != ConnectionTestState.Testing, modifier = Modifier.weight(1f).height(48.dp)) {
                            Icon(Icons.Default.NetworkCheck, null); Spacer(Modifier.width(6.dp)); Text("测试连接")
                        }
                        Button(onClick = {
                            candidate?.let {
                                viewModel.saveAndConnect(it)
                                onClose?.invoke()
                            }
                        }, enabled = candidate != null && state.connectionTestState == ConnectionTestState.Success, modifier = Modifier.weight(1f).height(48.dp)) {
                            Icon(Icons.Default.CheckCircle, null); Spacer(Modifier.width(6.dp)); Text("保存并连接")
                        }
                    }
                }
            }
        }
        if (!isInitialSetup) item { UpdateCard(state, viewModel, sectionModifier) }
        if (!isInitialSetup && state.user != null) item { AccountCard(state, viewModel, sectionModifier) }
    }
}

@Composable
private fun PrivacyPolicyDialog(onClose: () -> Unit) {
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("隐私政策") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                PrivacyPolicyContent()
            }
        },
        confirmButton = { TextButton(onClick = onClose) { Text("关闭") } }
    )
}

@Composable
private fun UpdateCard(state: AppUiState, viewModel: AppViewModel, modifier: Modifier = Modifier) {
    ElevatedCard(modifier) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(Icons.Default.SystemUpdate, null, tint = MaterialTheme.colorScheme.primary)
                Text("应用更新", style = MaterialTheme.typography.titleMedium)
            }
            Text("当前版本：${BuildConfig.VERSION_NAME}（${BuildConfig.VERSION_CODE}）")
            state.updateMessage?.let {
                Text(
                    it,
                    color = if (state.updateStatus == UpdateStatus.Failure) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            if (state.updateStatus == UpdateStatus.Downloading) {
                LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
            }
            state.updateInfo?.releaseNotes?.takeIf {
                it.isNotBlank() && state.updateStatus in setOf(UpdateStatus.Available, UpdateStatus.Downloading, UpdateStatus.Downloaded)
            }?.let { Text("更新说明：$it", style = MaterialTheme.typography.bodySmall) }
            when (state.updateStatus) {
                UpdateStatus.Available -> Button(
                    onClick = viewModel::downloadAndInstallUpdate,
                    modifier = Modifier.fillMaxWidth().height(48.dp)
                ) { Text("下载并安装 ${state.updateInfo?.versionName.orEmpty()}") }
                UpdateStatus.Downloaded -> Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedButton(onClick = viewModel::checkForUpdate, modifier = Modifier.weight(1f).height(48.dp)) { Text("重新检查") }
                    Button(onClick = viewModel::installDownloadedUpdate, modifier = Modifier.weight(1f).height(48.dp)) { Text("安装更新") }
                }
                else -> Button(
                    onClick = viewModel::checkForUpdate,
                    enabled = state.updateStatus !in setOf(UpdateStatus.Checking, UpdateStatus.Downloading),
                    modifier = Modifier.fillMaxWidth().height(48.dp)
                ) {
                    Text(if (state.updateStatus == UpdateStatus.Checking) "正在检查…" else "检查更新")
                }
            }
        }
    }
}

private fun connectionText(state: AppUiState): String = when (state.connectionTestState) {
    ConnectionTestState.Idle -> "请先测试连接"
    ConnectionTestState.Testing -> "正在测试…"
    ConnectionTestState.Success -> state.connectionMessage ?: "连接成功"
    ConnectionTestState.Failure -> state.connectionMessage ?: "连接失败"
}

@Composable
private fun AccountCard(state: AppUiState, viewModel: AppViewModel, modifier: Modifier = Modifier) {
    ElevatedCard(modifier) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(Icons.Default.AccountCircle, null, tint = MaterialTheme.colorScheme.primary)
                Text("账号", style = MaterialTheme.typography.titleMedium)
            }
            Text("用户名：${state.user?.username.orEmpty()}")
            Text("角色：${roleLabel(state.user?.role)}")
            OutlinedButton(onClick = viewModel::presentPasswordChange, modifier = Modifier.fillMaxWidth().height(48.dp)) { Text("修改密码") }
            Button(onClick = viewModel::logout, modifier = Modifier.fillMaxWidth().height(48.dp), colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)) { Text("退出登录") }
        }
    }
}

@Composable
private fun ChangePasswordDialog(state: AppUiState, viewModel: AppViewModel, mandatory: Boolean) {
    var old by remember { mutableStateOf("") }
    var new by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = { if (!mandatory) viewModel.dismissPasswordChange() },
        title = { Text("修改密码") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (mandatory) Text("首次登录需要先修改密码", color = MaterialTheme.colorScheme.error)
                OutlinedTextField(old, { old = it }, label = { Text("当前密码") }, visualTransformation = PasswordVisualTransformation())
                OutlinedTextField(new, { new = it }, label = { Text("新密码") }, visualTransformation = PasswordVisualTransformation())
                OutlinedTextField(confirm, { confirm = it }, label = { Text("再次输入新密码") }, visualTransformation = PasswordVisualTransformation())
                state.errorMessage?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = { Button(onClick = { viewModel.changePassword(old, new) }, enabled = old.isNotEmpty() && new.length >= 6 && new == confirm) { Text("确认") } },
        dismissButton = { if (!mandatory) TextButton(onClick = viewModel::dismissPasswordChange) { Text("取消") } }
    )
}

@Composable
private fun MainTabs(state: AppUiState, viewModel: AppViewModel) {
    var selectedTab by remember { mutableIntStateOf(0) }
    Scaffold(
        bottomBar = {
            NavigationBar {
                NavigationBarItem(selectedTab == 0, { selectedTab = 0 }, icon = { Icon(Icons.Default.Map, null) }, label = { Text("地图") })
                NavigationBarItem(selectedTab == 1, { selectedTab = 1 }, icon = { Icon(Icons.AutoMirrored.Filled.List, null) }, label = { Text("列表") })
                NavigationBarItem(selectedTab == 2, { selectedTab = 2 }, icon = { Icon(Icons.Default.Settings, null) }, label = { Text("设置") })
            }
        }
    ) { padding ->
        Box(Modifier.padding(padding).fillMaxSize()) {
            when (selectedTab) {
                0 -> MapScreen(state, viewModel)
                1 -> PointListScreen(state, viewModel)
                else -> SettingsScreen(state, viewModel, isInitialSetup = false)
            }
        }
    }
    state.selectedPointID?.let { PointDetailDialog(state, viewModel, onClose = { viewModel.selectPoint(null) }) }
}

@Composable
private fun PointControlBar(state: AppUiState, viewModel: AppViewModel, showFilters: () -> Unit) {
    Column(Modifier.padding(10.dp).clip(RoundedCornerShape(14.dp)).background(MaterialTheme.colorScheme.surface.copy(alpha = 0.94f)).padding(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(
                state.mode == ViewMode.Construction,
                { viewModel.setMode(ViewMode.Construction) },
                label = { Text("施工", modifier = Modifier.fillMaxWidth(), textAlign = TextAlign.Center) },
                modifier = Modifier.weight(1f)
            )
            if (PermissionPolicy.canUseAcceptanceMode(state.user)) FilterChip(
                state.mode == ViewMode.Acceptance,
                { viewModel.setMode(ViewMode.Acceptance) },
                label = { Text("验收", modifier = Modifier.fillMaxWidth(), textAlign = TextAlign.Center) },
                modifier = Modifier.weight(1f)
            )
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(state.searchText, viewModel::setSearchText, leadingIcon = { Icon(Icons.Default.Search, null) }, placeholder = { Text("搜索点位、上报人或状态") }, modifier = Modifier.weight(1f), singleLine = true)
            IconButton(showFilters) { BadgedBox(badge = { if (state.selectedColors.size + state.selectedUrgencies.size > 0) Badge { Text("${state.selectedColors.size + state.selectedUrgencies.size}") } }) { Icon(Icons.Default.FilterList, "筛选") } }
            IconButton(viewModel::refreshPoints, enabled = !state.isLoading) { Icon(Icons.Default.Refresh, "刷新") }
        }
    }
}

@Composable
private fun MapScreen(state: AppUiState, viewModel: AppViewModel) {
    val context = LocalContext.current
    var filtersOpen by remember { mutableStateOf(false) }
    var formOpen by remember { mutableStateOf(false) }
    var currentLocation by remember { mutableStateOf<com.local.hazardmanagement.geo.Coordinate?>(null) }
    val requestMapLocation = rememberWgs84LocationRequester(
        onLocation = { location ->
            currentLocation = location
            Toast.makeText(context, "已显示当前位置", Toast.LENGTH_SHORT).show()
        },
        onError = { message -> Toast.makeText(context, message, Toast.LENGTH_LONG).show() }
    )
    Box(Modifier.fillMaxSize()) {
        HazardMap(
            points = state.visiblePoints,
            selectedRegion = state.user?.defaultRegion,
            mode = state.mode,
            bootstrap = state.bootstrap,
            currentLocation = currentLocation,
            onPointSelected = viewModel::selectPoint,
            modifier = Modifier.fillMaxSize()
        )
        PointControlBar(state, viewModel, { filtersOpen = true })
        if (state.errorMessage != null) Text(state.errorMessage, color = Color.White, modifier = Modifier.align(Alignment.BottomCenter).padding(12.dp).background(MaterialTheme.colorScheme.error, CircleShape).padding(horizontal = 14.dp, vertical = 8.dp))
        Column(
            modifier = Modifier.align(Alignment.BottomEnd).padding(20.dp),
            horizontalAlignment = Alignment.End,
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            SmallFloatingActionButton(onClick = requestMapLocation) {
                Icon(Icons.Default.MyLocation, "显示定位")
            }
            if (PermissionPolicy.canCreate(state.user, state.mode)) {
                FloatingActionButton(onClick = { formOpen = true }) {
                    Icon(Icons.Default.Add, "新增点位")
                }
            }
        }
    }
    if (filtersOpen) FilterDialog(state, viewModel) { filtersOpen = false }
    if (formOpen) PointFormDialog(state, viewModel, existing = null, onClose = { formOpen = false })
}

@Composable
private fun PointListScreen(state: AppUiState, viewModel: AppViewModel) {
    var filtersOpen by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize()) {
        PointControlBar(state, viewModel, { filtersOpen = true })
        if (state.visiblePoints.isEmpty() && !state.isLoading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Text(if (state.searchText.isBlank()) "暂无点位" else "没有匹配的点位") }
        } else {
            LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(10.dp)) {
                items(state.visiblePoints, key = { it.id }) { point -> PointRow(point, state, viewModel) }
            }
        }
    }
    if (filtersOpen) FilterDialog(state, viewModel) { filtersOpen = false }
}

@Composable
private fun PointRow(point: PointDTO, state: AppUiState, viewModel: AppViewModel) {
    val style = MarkerStyleResolver.resolve(MarkerStyleResolver.markerKey(point, state.mode, state.bootstrap?.settings?.markerRules ?: emptyList()), state.bootstrap?.settings?.markerColors ?: emptyMap())
    ElevatedCard(Modifier.fillMaxWidth().padding(vertical = 5.dp).clickable { viewModel.selectPoint(point.id) }) {
        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.size(12.dp).background(markerColor(style.outerHex), CircleShape))
            Column(Modifier.weight(1f)) {
                Text(point.name, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(listOf(point.statusLabel(state.mode, state.statuses), if (state.mode == ViewMode.Construction) state.statuses.urgencyLabels[point.urgency] ?: point.urgency else "").filter { it.isNotBlank() }.joinToString(" · "), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (point.reporter.isNotBlank()) Text("上报人：${point.reporter}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (point.imageCount > 0) Text("${point.imageCount} 张", style = MaterialTheme.typography.bodySmall)
            Icon(Icons.Default.ChevronRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun FilterDialog(state: AppUiState, viewModel: AppViewModel, onClose: () -> Unit) {
    var colors by remember { mutableStateOf(state.selectedColors) }
    var urgencies by remember { mutableStateOf(state.selectedUrgencies) }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("筛选") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(if (state.mode == ViewMode.Construction) "进度状态" else "验收状态", fontWeight = FontWeight.SemiBold)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    val keys = if (state.mode == ViewMode.Construction) state.statuses.constructionOrder else state.statuses.acceptanceOrder
                    keys.forEach { key -> FilterChip(colors.contains(key), { colors = colors.toggle(key) }, label = { Text(statusLabel(key, state)) }) }
                }
                if (state.mode == ViewMode.Construction) {
                    Text("派单状态", fontWeight = FontWeight.SemiBold)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("urgent", "important", "minor").forEach { key -> FilterChip(urgencies.contains(key), { urgencies = urgencies.toggle(key) }, label = { Text(state.statuses.urgencyLabels[key] ?: key) }) }
                    }
                }
            }
        },
        confirmButton = { Button(onClick = { viewModel.setFilters(colors, urgencies); onClose() }) { Text("应用") } },
        dismissButton = { TextButton(onClick = { colors = emptySet(); urgencies = emptySet() }) { Text("清空") } }
    )
}

private fun Set<String>.toggle(value: String): Set<String> = if (contains(value)) this - value else this + value
private fun statusLabel(key: String, state: AppUiState) = if (state.mode == ViewMode.Construction) state.statuses.constructionLabels[key] ?: key else state.statuses.acceptanceLabels[key] ?: key
private fun roleLabel(role: UserRole?) = when (role) { UserRole.Normal -> "普通用户"; UserRole.Advanced -> "高级用户"; UserRole.Admin -> "管理员"; null -> "" }

// 与地图端 WebMarkerBitmapFactory.parseColor 一致：容错解析颜色，并把 3 位 hex 归一化为 6 位，避免 #0f0 之类导致崩溃。
private fun markerColor(hex: String): Color {
    val normalized = if (Regex("^#[0-9a-fA-F]{3}$").matches(hex)) {
        "#" + hex.substring(1).map { c -> "$c$c" }.joinToString("")
    } else {
        hex
    }
    val argb = runCatching { android.graphics.Color.parseColor(normalized) }
        .getOrElse { android.graphics.Color.parseColor("#F07830") }
    return Color(argb)
}


@Composable
private fun PointDetailDialog(state: AppUiState, viewModel: AppViewModel, onClose: () -> Unit) {
    val point = state.selectedPoint
    var editing by remember { mutableStateOf(false) }
    var preview by remember { mutableStateOf<MediaPreviewRequest?>(null) }
    var confirmsPointDelete by remember { mutableStateOf(false) }
    var mediaToDelete by remember { mutableStateOf<PointMedia?>(null) }
    val scope = rememberCoroutineScope()
    Dialog(onDismissRequest = onClose) {
        Surface(Modifier.fillMaxWidth().heightIn(max = 720.dp), shape = RoundedCornerShape(20.dp)) {
            if (point == null) {
                Box(Modifier.padding(32.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            } else {
                Column(Modifier.verticalScroll(rememberScrollState()).padding(18.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(point.name, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                        if (PermissionPolicy.canEditOrDelete(state.user, state.mode)) {
                            IconButton({ editing = true }) { Icon(Icons.Default.Edit, "编辑") }
                            IconButton({ confirmsPointDelete = true }) { Icon(Icons.Default.Delete, "删除") }
                        }
                        IconButton(onClose) { Icon(Icons.Default.Close, "关闭") }
                    }
                    ElevatedCard { Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        DetailRow("状态", point.statusLabel(state.mode, state.statuses))
                        if (state.mode == ViewMode.Construction) DetailRow("派单", state.statuses.urgencyLabels[point.urgency] ?: point.urgency)
                        DetailRow("坐标", "%.6f, %.6f".format(point.lat, point.lng))
                        if (point.region.isNotBlank()) DetailRow("区域", point.region)
                        if (point.reporter.isNotBlank()) DetailRow("上报人", point.reporter)
                        if (point.remark.isNotBlank()) DetailRow("备注", point.remark)
                    } }
                    AmapNavigationButton(point)
                    MediaSection(
                        "整治前", point.beforeImages, MediaStage.Before, point, state, viewModel,
                        onPreview = { preview = MediaPreviewRequest(point.beforeImages, it.id) },
                        onDelete = { mediaToDelete = it }
                    )
                    MediaSection(
                        "整治后", point.afterImages, MediaStage.After, point, state, viewModel,
                        onPreview = { preview = MediaPreviewRequest(point.afterImages, it.id) },
                        onDelete = { mediaToDelete = it }
                    )
                    MediaSection(
                        "验收", point.acceptanceImages, MediaStage.Acceptance, point, state, viewModel,
                        onPreview = { preview = MediaPreviewRequest(point.acceptanceImages, it.id) },
                        onDelete = { mediaToDelete = it }
                    )
                }
            }
        }
    }
    if (editing && point != null) PointFormDialog(state, viewModel, existing = point, onClose = { editing = false; viewModel.loadPoint(point.id) })
    preview?.let { MediaPreviewDialog(state, it) { preview = null } }
    if (confirmsPointDelete && point != null) {
        AlertDialog(
            onDismissRequest = { confirmsPointDelete = false },
            title = { Text("确认删除这个点位？") },
            text = { Text("点位及其媒体关联将被删除，此操作无法撤销。") },
            confirmButton = {
                Button(
                    onClick = {
                        confirmsPointDelete = false
                        viewModel.deletePoint(point.id)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)
                ) { Text("删除点位") }
            },
            dismissButton = { TextButton(onClick = { confirmsPointDelete = false }) { Text("取消") } }
        )
    }
    mediaToDelete?.let { media ->
        AlertDialog(
            onDismissRequest = { mediaToDelete = null },
            title = { Text("确认删除这个媒体文件？") },
            text = { Text("删除后无法恢复。") },
            confirmButton = {
                Button(
                    onClick = {
                        mediaToDelete = null
                        val pointID = point?.id ?: return@Button
                        scope.launch {
                            viewModel.deleteMedia(pointID, media.id).onSuccess {
                                viewModel.loadPoint(pointID)
                                viewModel.refreshPoints()
                            }
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)
                ) { Text("删除媒体") }
            },
            dismissButton = { TextButton(onClick = { mediaToDelete = null }) { Text("取消") } }
        )
    }
}

@Composable
private fun DetailRow(label: String, value: String) {
    Row { Text(label, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.width(64.dp)); Text(value, modifier = Modifier.weight(1f)) }
}

@Composable
private fun AmapNavigationButton(point: PointDTO) {
    val context = LocalContext.current
    Button(onClick = {
        try {
            context.startActivity(Intent(Intent.ACTION_VIEW, amapNavigationUri(point)))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(context, "未安装高德地图或无法打开导航", Toast.LENGTH_SHORT).show()
        }
    }, modifier = Modifier.fillMaxWidth()) { Icon(Icons.Default.Navigation, null); Spacer(Modifier.width(6.dp)); Text("高德地图导航") }
}

internal fun amapNavigationUri(point: PointDTO): Uri {
    return Uri.parse(amapNavigationUriString(point))
}

internal fun amapNavigationUriString(point: PointDTO): String {
    val c = CoordinateTransform.wgs84ToGcj02(point.lng, point.lat)
    val name = URLEncoder.encode(point.name, "UTF-8").replace("+", "%20")
    return "androidamap://navi?sourceApplication=HazardManagement&poiname=$name&lat=${c.lat}&lon=${c.lng}&dev=0&style=2"
}

@Composable
private fun MediaSection(
    title: String,
    media: List<PointMedia>,
    stage: MediaStage,
    point: PointDTO,
    state: AppUiState,
    viewModel: AppViewModel,
    onPreview: (PointMedia) -> Unit,
    onDelete: (PointMedia) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
        if (uris.isEmpty()) return@rememberLauncherForActivityResult
        val limits = state.bootstrap?.limits ?: BootstrapLimits()
        scope.launch {
            var uploaded = 0
            var failure: String? = null
            uris.forEach { uri ->
                val payload = context.mediaPayload(uri) ?: return@forEach
                val error = MediaValidator.validate(payload, stage, media.size + uploaded, limits)
                if (error != null) {
                    failure = error
                    return@forEach
                }
                val result = viewModel.uploadMedia(point.id, stage, payload)
                if (result.isSuccess) {
                    uploaded++
                } else {
                    failure = result.exceptionOrNull()?.localizedMessage ?: "媒体上传失败"
                }
            }
            if (uploaded > 0) {
                viewModel.loadPoint(point.id)
                viewModel.refreshPoints()
            }
            failure?.let { Toast.makeText(context, it, Toast.LENGTH_LONG).show() }
        }
    }
    ElevatedCard {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                Text("${media.size}", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (PermissionPolicy.canCreate(state.user, state.mode) && media.size < (state.bootstrap?.limits ?: BootstrapLimits()).limit(stage)) {
                OutlinedButton(onClick = { launcher.launch("*/*") }) { Icon(Icons.Default.AddPhotoAlternate, null); Spacer(Modifier.width(6.dp)); Text("添加媒体") }
            }
            if (media.isEmpty()) {
                Box(Modifier.fillMaxWidth().height(72.dp).background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) { Text("暂无媒体") }
            } else {
                BoxWithConstraints(Modifier.fillMaxWidth()) {
                    val itemWidth = (maxWidth - 16.dp) / 3
                    FlowRow(
                        maxItemsInEachRow = 3,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        media.forEach { item ->
                            MediaThumbnail(
                                media = item,
                                state = state,
                                canDelete = PermissionPolicy.canEditOrDelete(state.user, state.mode),
                                onPreview = { onPreview(item) },
                                onDelete = { onDelete(item) },
                                modifier = Modifier.width(itemWidth).aspectRatio(1f)
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun MediaThumbnail(
    media: PointMedia,
    state: AppUiState,
    canDelete: Boolean,
    onPreview: () -> Unit,
    onDelete: () -> Unit,
    modifier: Modifier = Modifier
) {
    Box(
        modifier
            .clip(RoundedCornerShape(10.dp))
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .clickable(onClick = onPreview),
        contentAlignment = Alignment.Center
    ) {
        if (media.isVideo) {
            Icon(Icons.Default.Videocam, contentDescription = "视频", modifier = Modifier.size(42.dp))
        } else {
            AsyncImage(
                model = mediaUrl(state, media.filename),
                contentDescription = "点位图片",
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize()
            )
        }
        if (canDelete) {
            IconButton(
                onClick = onDelete,
                modifier = Modifier.align(Alignment.TopEnd).padding(3.dp).size(32.dp)
                    .background(Color.Black.copy(alpha = 0.62f), CircleShape)
            ) {
                Icon(Icons.Default.Delete, contentDescription = "删除媒体", tint = Color.White, modifier = Modifier.size(18.dp))
            }
        }
    }
}

private data class MediaPreviewRequest(val items: List<PointMedia>, val selectedID: String)

@Composable
private fun MediaPreviewDialog(state: AppUiState, request: MediaPreviewRequest, onClose: () -> Unit) {
    val initialPage = request.items.indexOfFirst { it.id == request.selectedID }.coerceAtLeast(0)
    val pagerState = rememberPagerState(initialPage = initialPage) { request.items.size }
    val scope = rememberCoroutineScope()
    var isImageZoomed by remember { mutableStateOf(false) }
    var verticalDrag by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(pagerState.currentPage) { isImageZoomed = false }

    Dialog(
        onDismissRequest = onClose,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)
    ) {
        Surface(Modifier.fillMaxSize(), color = Color.Black, shape = RectangleShape) {
            Box(Modifier.fillMaxSize()) {
                HorizontalPager(
                    state = pagerState,
                    userScrollEnabled = !isImageZoomed,
                    modifier = Modifier.fillMaxSize().pointerInput(isImageZoomed) {
                        if (!isImageZoomed) {
                            detectVerticalDragGestures(
                                onDragStart = { verticalDrag = 0f },
                                onVerticalDrag = { _, amount -> verticalDrag += amount },
                                onDragEnd = {
                                    if (verticalDrag > 80f) onClose()
                                    verticalDrag = 0f
                                },
                                onDragCancel = { verticalDrag = 0f }
                            )
                        }
                    }
                ) { page ->
                    val media = request.items[page]
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        if (media.isVideo) {
                            Text("视频预览暂不支持", color = Color.White)
                        } else {
                            ZoomableRemoteImage(
                                model = mediaUrl(state, media.filename),
                                onZoomChanged = { zoomed ->
                                    if (pagerState.currentPage == page) isImageZoomed = zoomed
                                }
                            )
                        }
                    }
                }

                if (request.items.size > 1) {
                    IconButton(
                        onClick = { scope.launch { pagerState.animateScrollToPage(pagerState.currentPage - 1) } },
                        enabled = pagerState.currentPage > 0,
                        modifier = Modifier.align(Alignment.CenterStart).padding(8.dp)
                    ) { Icon(Icons.Default.ChevronLeft, contentDescription = "上一张", tint = Color.White) }
                    IconButton(
                        onClick = { scope.launch { pagerState.animateScrollToPage(pagerState.currentPage + 1) } },
                        enabled = pagerState.currentPage < request.items.lastIndex,
                        modifier = Modifier.align(Alignment.CenterEnd).padding(8.dp)
                    ) { Icon(Icons.Default.ChevronRight, contentDescription = "下一张", tint = Color.White) }
                    Text(
                        "${pagerState.currentPage + 1}/${request.items.size}",
                        color = Color.White,
                        modifier = Modifier.align(Alignment.BottomCenter).padding(24.dp)
                    )
                }

                IconButton(
                    onClick = onClose,
                    modifier = Modifier.align(Alignment.TopEnd).padding(16.dp)
                        .background(Color.Black.copy(alpha = 0.55f), CircleShape)
                ) { Icon(Icons.Default.Close, contentDescription = "关闭预览", tint = Color.White) }
            }
        }
    }
}

@Composable
private fun ZoomableRemoteImage(model: String?, onZoomChanged: (Boolean) -> Unit) {
    var scale by remember(model) { mutableFloatStateOf(1f) }
    var offset by remember(model) { mutableStateOf(Offset.Zero) }
    var size by remember(model) { mutableStateOf(IntSize.Zero) }

    fun clampedOffset(candidate: Offset, targetScale: Float): Offset {
        val maxX = size.width * (targetScale - 1f) / 2f
        val maxY = size.height * (targetScale - 1f) / 2f
        return Offset(
            candidate.x.coerceIn(-maxX, maxX),
            candidate.y.coerceIn(-maxY, maxY)
        )
    }

    AsyncImage(
        model = model,
        contentDescription = "全屏图片预览",
        contentScale = ContentScale.Fit,
        modifier = Modifier.fillMaxSize().padding(16.dp)
            .onSizeChanged { size = it }
            .graphicsLayer(
                scaleX = scale,
                scaleY = scale,
                translationX = offset.x,
                translationY = offset.y
            )
            .pointerInput(model) {
                detectTransformGestures { _, pan, zoom, _ ->
                    val nextScale = (scale * zoom).coerceIn(1f, 5f)
                    offset = if (nextScale <= 1.01f) Offset.Zero else clampedOffset(offset + pan, nextScale)
                    scale = nextScale
                    onZoomChanged(scale > 1.01f)
                }
            }
            .pointerInput(model) {
                detectTapGestures(onDoubleTap = {
                    if (scale > 1.01f) {
                        scale = 1f
                        offset = Offset.Zero
                    } else {
                        scale = 2.5f
                    }
                    onZoomChanged(scale > 1.01f)
                })
            }
    )
}

internal fun mediaUrl(state: AppUiState, filename: String): String? {
    if (filename.isBlank() || filename.contains('/') || filename.contains('\\')) return null
    val baseUrl = state.configuration?.baseUrl?.trimEnd('/') ?: return null
    return "$baseUrl/uploads/$filename"
}

@Composable
private fun PointFormDialog(state: AppUiState, viewModel: AppViewModel, existing: PointDTO?, onClose: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var name by remember(existing) { mutableStateOf(existing?.name.orEmpty()) }
    var reporter by remember(existing) { mutableStateOf(existing?.reporter.orEmpty()) }
    var remark by remember(existing) { mutableStateOf(existing?.remark.orEmpty()) }
    var lngText by remember(existing) { mutableStateOf(existing?.lng?.toString().orEmpty()) }
    var latText by remember(existing) { mutableStateOf(existing?.lat?.toString().orEmpty()) }
    var region by remember(existing) { mutableStateOf(existing?.region ?: state.user?.defaultRegion.orEmpty()) }
    var color by remember(existing) { mutableStateOf(existing?.color ?: "blue") }
    var urgency by remember(existing) { mutableStateOf(existing?.urgency ?: "minor") }
    var acceptanceStatus by remember(existing) { mutableStateOf(existing?.acceptanceStatus ?: "pending_acceptance") }
    var visibleConstruction by remember(existing) { mutableStateOf(existing?.visibleInConstruction ?: true) }
    var visibleAcceptance by remember(existing) { mutableStateOf(existing?.visibleInAcceptance ?: false) }
    var workloadText by remember(existing) { mutableStateOf<Map<String, String>>(existing?.acceptanceWorkload?.mapValues { it.value.toString() } ?: emptyMap()) }
    var pendingBefore by remember { mutableStateOf<List<MediaPayload>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var isSaving by remember { mutableStateOf(false) }
    var convertsGCJToWGS84 by remember(existing) { mutableStateOf(false) }
    var originalGCJCoordinate by remember(existing) { mutableStateOf<Pair<String, String>?>(null) }
    val requestFormLocation = rememberWgs84LocationRequester(
        onLocation = { location ->
            lngText = String.format(Locale.US, "%.6f", location.lng)
            latText = String.format(Locale.US, "%.6f", location.lat)
            originalGCJCoordinate = null
            convertsGCJToWGS84 = false
            error = null
        },
        onError = { message -> error = message }
    )

    fun setGCJConversionEnabled(enabled: Boolean) {
        if (enabled == convertsGCJToWGS84) return
        if (enabled) {
            val lng = lngText.toDoubleOrNull()
            val lat = latText.toDoubleOrNull()
            if (lng == null || lat == null || !lng.isFinite() || !lat.isFinite()) {
                error = "请输入有效经纬度后再转换"
                return
            }
            originalGCJCoordinate = lngText to latText
            val converted = CoordinateTransform.gcj02ToWgs84(lng, lat)
            lngText = "%.6f".format(converted.lng)
            latText = "%.6f".format(converted.lat)
            convertsGCJToWGS84 = true
            error = null
        } else {
            originalGCJCoordinate?.let { (lng, lat) ->
                lngText = lng
                latText = lat
            }
            originalGCJCoordinate = null
            convertsGCJToWGS84 = false
        }
    }

    val watermarkLauncher = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        uri ?: return@rememberLauncherForActivityResult
        scope.launch {
            val payload = context.mediaPayload(uri) ?: return@launch
            viewModel.parseWatermark(payload).onSuccess { result ->
                if (result.success) {
                    name = result.name
                    lngText = result.lng.toString()
                    latText = result.lat.toString()
                    originalGCJCoordinate = null
                    convertsGCJToWGS84 = false
                    pendingBefore = pendingBefore + payload
                } else error = "未能识别水印信息"
            }.onFailure { error = it.localizedMessage }
        }
    }
    val galleryLauncher = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
        if (uris.isEmpty()) return@rememberLauncherForActivityResult
        scope.launch {
            pendingBefore = pendingBefore + uris.mapNotNull { context.mediaPayload(it) }
        }
    }
    Dialog(onDismissRequest = onClose) {
        Surface(Modifier.fillMaxWidth().heightIn(max = 760.dp), shape = RoundedCornerShape(20.dp)) {
            Column(Modifier.verticalScroll(rememberScrollState()).padding(18.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) { Text(if (existing == null) "新增点位" else "编辑点位", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f)); IconButton(onClose) { Icon(Icons.Default.Close, null) } }
                OutlinedTextField(name, { name = it }, label = { Text("点位名称") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(reporter, { reporter = it }, label = { Text("上报人") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(remark, { remark = it }, label = { Text("备注") }, modifier = Modifier.fillMaxWidth(), minLines = 2)
                if (existing == null) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton({ watermarkLauncher.launch("image/*") }, modifier = Modifier.weight(1f)) { Text("水印照片") }
                        OutlinedButton({ galleryLauncher.launch("image/*") }, modifier = Modifier.weight(1f)) { Text("图库照片") }
                    }
                    if (pendingBefore.isNotEmpty()) Text("待上传照片 ${pendingBefore.size} 张")
                }
                Text(if (state.mode == ViewMode.Construction) "施工状态" else "验收状态", fontWeight = FontWeight.SemiBold)
                if (state.mode == ViewMode.Construction) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) { state.statuses.constructionOrder.forEach { key -> FilterChip(color == key, { color = key }, label = { Text(state.statuses.constructionLabels[key] ?: key) }) } }
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) { listOf("urgent", "important", "minor").forEach { key -> FilterChip(urgency == key, { urgency = key }, label = { Text(state.statuses.urgencyLabels[key] ?: key) }) } }
                } else if (existing == null) {
                    Text("新增点位默认待验收")
                } else {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) { state.statuses.acceptanceOrder.forEach { key -> FilterChip(acceptanceStatus == key, { acceptanceStatus = key }, label = { Text(state.statuses.acceptanceLabels[key] ?: key) }) } }
                }
                if (existing == null) {
                    OutlinedButton(
                        onClick = requestFormLocation,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Default.MyLocation, null)
                        Spacer(Modifier.width(8.dp))
                        Text("获取当前定位（WGS84）")
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(lngText, { lngText = it }, label = { Text("经度") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
                    OutlinedTextField(latText, { latText = it }, label = { Text("纬度") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
                }
                if (existing == null) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text("GCJ-02 转 WGS84", modifier = Modifier.weight(1f))
                        Switch(
                            checked = convertsGCJToWGS84,
                            onCheckedChange = { setGCJConversionEnabled(it) }
                        )
                    }
                }
                if (state.user?.role == UserRole.Admin) OutlinedTextField(region, { region = it }, label = { Text("区域") }, modifier = Modifier.fillMaxWidth())
                if (existing != null) {
                    Row { Checkbox(visibleConstruction, { visibleConstruction = it }); Text("施工模式可见", modifier = Modifier.align(Alignment.CenterVertically)) }
                    Row { Checkbox(visibleAcceptance, { visibleAcceptance = it }); Text("验收模式可见", modifier = Modifier.align(Alignment.CenterVertically)) }
                }
                if (state.mode == ViewMode.Acceptance) {
                    Text("验收工作量", fontWeight = FontWeight.SemiBold)
                    acceptanceWorkloadFields.forEach { field -> OutlinedTextField(workloadText[field.id].orEmpty(), { workloadText = workloadText + (field.id to it) }, label = { Text(field.label) }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth(), singleLine = true) }
                }
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                Button(onClick = {
                    val workload = workloadText.mapNotNull { (k, v) -> v.trim().takeIf { it.isNotEmpty() }?.toDoubleOrNull()?.let { k to it } }.toMap()
                    val draft = PointDraft(name = name, color = color, urgency = urgency, lng = lngText.toDoubleOrNull(), lat = latText.toDoubleOrNull(), reporter = reporter, remark = remark, acceptanceStatus = acceptanceStatus, visibleInAcceptance = if (existing == null) null else visibleAcceptance, visibleInConstruction = if (existing == null) null else visibleConstruction, region = region, acceptanceWorkload = workload)
                    if (!draft.isValid()) { error = if (state.mode == ViewMode.Acceptance && workload.size != workloadText.filterValues { it.isNotBlank() }.size) "工作量须为 0–9999.999，最多三位小数" else "请填写名称和有效经纬度"; return@Button }
                    isSaving = true
                    error = null
                    scope.launch {
                        val input = draft.toInput(state.user?.defaultRegion.orEmpty())
                        val result = if (existing == null) viewModel.createPoint(input) else viewModel.updatePoint(existing.id, input)
                        result.onSuccess { saved ->
                            val failedUploads = pendingBefore.count { payload -> viewModel.uploadMedia(saved.id, MediaStage.Before, payload).isFailure }
                            viewModel.refreshPoints()
                            if (failedUploads > 0) {
                                Toast.makeText(context, "点位已保存，但有 $failedUploads 张照片上传失败，请在点位详情中重新上传", Toast.LENGTH_LONG).show()
                            }
                            onClose()
                        }.onFailure {
                            isSaving = false
                            error = it.localizedMessage
                        }
                    }
                }, enabled = !isSaving, modifier = Modifier.fillMaxWidth()) { Text(if (isSaving) "保存中…" else "保存") }
            }
        }
    }
}
