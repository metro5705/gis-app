package com.local.hazardmanagement

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.local.hazardmanagement.core.ServerConfiguration
import com.local.hazardmanagement.model.*
import com.local.hazardmanagement.network.ApiException
import com.local.hazardmanagement.network.ApiRepository
import com.local.hazardmanagement.points.PointDraft
import com.local.hazardmanagement.session.PermissionPolicy
import com.local.hazardmanagement.storage.AppPreferences
import com.local.hazardmanagement.update.AndroidUpdateManager
import com.local.hazardmanagement.update.InstallLaunchResult
import com.local.hazardmanagement.update.UpdatePolicy
import com.amap.api.maps.MapsInitializer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

enum class RootDestination { Login, Main }
enum class ConnectionTestState { Idle, Testing, Success, Failure }
enum class UpdateStatus { Idle, Checking, UpToDate, Available, Downloading, Downloaded, Failure }

data class AppUiState(
    val destination: RootDestination = RootDestination.Login,
    val configuration: ServerConfiguration? = ServerConfiguration.Default,
    val user: UserDTO? = null,
    val token: String? = null,
    val bootstrap: BootstrapResponse? = null,
    val mode: ViewMode = ViewMode.Construction,
    val points: List<PointDTO> = emptyList(),
    val selectedColors: Set<String> = emptySet(),
    val selectedUrgencies: Set<String> = emptySet(),
    val searchText: String = "",
    val selectedPointID: String? = null,
    val selectedPoint: PointDTO? = null,
    val isLoading: Boolean = false,
    val isConnecting: Boolean = true,
    val isConnectionReady: Boolean = false,
    val hasAcceptedPrivacyPolicy: Boolean = false,
    val errorMessage: String? = null,
    val connectionTestState: ConnectionTestState = ConnectionTestState.Idle,
    val connectionMessage: String? = null,
    val isPresentingPasswordChange: Boolean = false,
    val updateStatus: UpdateStatus = UpdateStatus.Idle,
    val updateInfo: AndroidUpdateInfo? = null,
    val updateMessage: String? = null,
    val updateProgress: Int = 0,
    val downloadedUpdatePath: String? = null
) {
    val statuses: BootstrapStatuses get() = bootstrap?.statuses ?: BootstrapStatuses.fallback
    val visiblePoints: List<PointDTO> get() {
        val term = searchText.trim()
        return if (term.isEmpty()) points else points.filter { it.searchableText(mode, statuses).contains(term, ignoreCase = true) }
    }
}


class AppViewModel(application: Application) : AndroidViewModel(application) {
    private val preferences = AppPreferences(application.applicationContext)
    private val updateManager = AndroidUpdateManager(application.applicationContext)
    private val _state = MutableStateFlow(AppUiState())
    val state: StateFlow<AppUiState> = _state
    private var hasStarted = false
    private var refreshJob: Job? = null

    fun start() {
        if (hasStarted) return
        hasStarted = true
        viewModelScope.launch {
            connectFromStorage()
        }
    }

    fun setPrivacyPolicyAccepted(accepted: Boolean) =
        _state.update { it.copy(hasAcceptedPrivacyPolicy = accepted) }

    fun setSearchText(value: String) = _state.update { it.copy(searchText = value) }
    fun selectPoint(id: String?) {
        _state.update { it.copy(selectedPointID = id, selectedPoint = null) }
        if (id != null) loadPoint(id)
    }

    fun setMode(mode: ViewMode) {
        if (_state.value.mode == mode) return
        _state.update { it.copy(mode = mode, selectedColors = emptySet(), selectedUrgencies = emptySet()) }
        refreshPoints()
    }

    fun setFilters(colors: Set<String>, urgencies: Set<String>) {
        val mode = _state.value.mode
        _state.update { it.copy(selectedColors = colors, selectedUrgencies = if (mode == ViewMode.Construction) urgencies else emptySet()) }
        refreshPoints()
    }

    fun testConnection(config: ServerConfiguration) {
        viewModelScope.launch {
            _state.update { it.copy(connectionTestState = ConnectionTestState.Testing, connectionMessage = null) }
            val started = System.currentTimeMillis()
            val result = withContext(Dispatchers.IO) {
                runCatching {
                    val repo = ApiRepository(config.baseUrl)
                    val health = repo.health()
                    require(health.status.equals("ok", ignoreCase = true)) { "服务器健康检查未通过" }
                    require(health.apiVersion == 1) { "服务器 API 版本不受支持（版本 ${health.apiVersion}）" }
                    health
                }
            }
            result.onSuccess { health ->
                val elapsed = maxOf(1, System.currentTimeMillis() - started)
                _state.update { it.copy(connectionTestState = ConnectionTestState.Success, connectionMessage = "${health.service} v${health.version} · ${elapsed} ms") }
            }.onFailure { error ->
                _state.update { it.copy(connectionTestState = ConnectionTestState.Failure, connectionMessage = error.localizedMessage ?: "未知错误") }
            }
        }
    }

    fun saveAndConnect(config: ServerConfiguration) {
        viewModelScope.launch {
            preferences.saveServerConfiguration(config)
            preferences.saveToken(null)
            _state.update {
                it.copy(
                    configuration = config,
                    token = null,
                    user = null,
                    destination = RootDestination.Login,
                    isConnectionReady = false
                )
            }
            establishConnection(config)
        }
    }

    fun login(username: String, password: String) {
        val snapshot = _state.value
        val config = snapshot.configuration ?: return
        if (!snapshot.hasAcceptedPrivacyPolicy || !snapshot.isConnectionReady) return
        acknowledgeMapPrivacy()
        viewModelScope.launch {
            _state.update { it.copy(isLoading = true, errorMessage = null) }
            val result = withContext(Dispatchers.IO) { runCatching { ApiRepository(config.baseUrl).login(username, password, preferences.deviceID()) } }
            result.onSuccess { response ->
                preferences.saveToken(response.token)
                preferences.acceptPrivacyPolicy()
                _state.update { it.copy(isLoading = false, token = response.token, user = response.user, destination = RootDestination.Main, isPresentingPasswordChange = response.user.mustChangePassword) }
                // 登录成功后单独调 bootstrap（需认证）以获取 android_key 等平台密钥
                refreshBootstrapAfterLogin(response.token)
                refreshPoints()
            }.onFailure { error ->
                _state.update { it.copy(isLoading = false, errorMessage = if (error is ApiException && error.statusCode == 401) "用户名或密码错误" else error.localizedMessage) }
            }
        }
    }

    fun logout() {
        viewModelScope.launch {
            preferences.saveToken(null)
            _state.update {
                it.copy(
                    token = null,
                    user = null,
                    points = emptyList(),
                    selectedPointID = null,
                    selectedPoint = null,
                    destination = RootDestination.Login,
                    hasAcceptedPrivacyPolicy = false
                )
            }
        }
    }

    fun changePassword(old: String, new: String) {
        val snapshot = _state.value
        val token = snapshot.token ?: return
        val config = snapshot.configuration ?: return
        viewModelScope.launch {
            _state.update { it.copy(isLoading = true, errorMessage = null) }
            val result = withContext(Dispatchers.IO) { runCatching { ApiRepository(config.baseUrl).changePassword(token, old, new) } }
            result.onSuccess {
                _state.update { it.copy(isLoading = false, isPresentingPasswordChange = false, user = it.user?.copy(mustChangePassword = false)) }
            }.onFailure { error -> handleFailure(error) }
        }
    }

    fun presentPasswordChange() = _state.update { it.copy(isPresentingPasswordChange = true, errorMessage = null) }
    fun dismissPasswordChange() = _state.update { it.copy(isPresentingPasswordChange = false) }

    fun checkForUpdate() {
        val config = _state.value.configuration ?: return
        viewModelScope.launch {
            _state.update {
                it.copy(
                    updateStatus = UpdateStatus.Checking,
                    updateMessage = "正在检查更新…",
                    updateProgress = 0
                )
            }
            val result = withContext(Dispatchers.IO) {
                runCatching { ApiRepository(config.baseUrl).androidUpdate() }
            }
            result.onSuccess { update ->
                if (UpdatePolicy.isUpdateAvailable(BuildConfig.VERSION_CODE, update)) {
                    _state.update {
                        it.copy(
                            updateStatus = UpdateStatus.Available,
                            updateInfo = update,
                            updateMessage = "发现新版本 ${update.versionName}",
                            downloadedUpdatePath = null
                        )
                    }
                } else {
                    _state.update {
                        it.copy(
                            updateStatus = UpdateStatus.UpToDate,
                            updateInfo = update,
                            updateMessage = "当前已是最新版本",
                            downloadedUpdatePath = null
                        )
                    }
                }
            }.onFailure { error ->
                _state.update {
                    it.copy(
                        updateStatus = UpdateStatus.Failure,
                        updateMessage = error.localizedMessage ?: "检查更新失败"
                    )
                }
            }
        }
    }

    fun downloadAndInstallUpdate() {
        val snapshot = _state.value
        val config = snapshot.configuration ?: return
        val update = snapshot.updateInfo ?: return
        viewModelScope.launch {
            _state.update {
                it.copy(
                    updateStatus = UpdateStatus.Downloading,
                    updateMessage = "正在下载 ${update.versionName}…",
                    updateProgress = 0
                )
            }
            val result = withContext(Dispatchers.IO) {
                runCatching {
                    updateManager.download(update, config.baseUrl) { progress ->
                        _state.update {
                            it.copy(
                                updateProgress = progress,
                                updateMessage = "正在下载 ${update.versionName}… $progress%"
                            )
                        }
                    }
                }
            }
            result.onSuccess { apk ->
                val launchResult = runCatching { updateManager.launchInstaller(apk) }
                launchResult.onSuccess { installResult ->
                    _state.update {
                        it.copy(
                            updateStatus = UpdateStatus.Downloaded,
                            updateProgress = 100,
                            downloadedUpdatePath = apk.absolutePath,
                            updateMessage = installMessage(installResult)
                        )
                    }
                }.onFailure { error ->
                    _state.update {
                        it.copy(
                            updateStatus = UpdateStatus.Downloaded,
                            downloadedUpdatePath = apk.absolutePath,
                            updateMessage = error.localizedMessage ?: "更新已下载，启动安装失败"
                        )
                    }
                }
            }.onFailure { error ->
                _state.update {
                    it.copy(
                        updateStatus = UpdateStatus.Failure,
                        updateMessage = error.localizedMessage ?: "下载更新失败"
                    )
                }
            }
        }
    }

    fun installDownloadedUpdate() {
        val path = _state.value.downloadedUpdatePath ?: return
        val apk = File(path)
        val result = runCatching {
            require(apk.isFile) { "更新文件不存在，请重新下载" }
            updateManager.launchInstaller(apk)
        }
        result.onSuccess { installResult ->
            _state.update { it.copy(updateMessage = installMessage(installResult)) }
        }.onFailure { error ->
            _state.update { it.copy(updateMessage = error.localizedMessage ?: "启动安装失败") }
        }
    }

    fun refreshPoints() {
        val snapshot = _state.value
        val token = snapshot.token ?: return
        val config = snapshot.configuration ?: return
        // 取消上一次仍在进行的刷新，避免并发响应乱序写回，仅保留最新一次结果。
        refreshJob?.cancel()
        refreshJob = viewModelScope.launch {
            _state.update { it.copy(isLoading = true, errorMessage = null) }
            val result = withContext(Dispatchers.IO) {
                runCatching {
                    val repo = ApiRepository(config.baseUrl)
                    // 已登录：调用需认证的 bootstrap 拿完整配置（含 android_key），
                    // 失败时回退到启动时已拿到的 config/快照配置，避免把网络异常伪装成登录失败。
                    val fullBootstrap = runCatching { repo.bootstrap(token) }.getOrNull()
                    val bootstrap = fullBootstrap ?: snapshot.bootstrap
                    val points = repo.points(token, snapshot.mode, snapshot.selectedColors, snapshot.selectedUrgencies)
                    bootstrap to points
                }
            }
            result.onSuccess { (bootstrap, points) ->
                _state.update { state ->
                    state.copy(
                        bootstrap = bootstrap,
                        points = points,
                        isLoading = false,
                        selectedPointID = state.selectedPointID?.takeIf { id -> points.any { it.id == id } }
                    )
                }
            }.onFailure { error -> handleFailure(error) }
        }
    }

    fun loadPoint(id: String) {
        val snapshot = _state.value
        val token = snapshot.token ?: return
        val config = snapshot.configuration ?: return
        viewModelScope.launch {
            val result = withContext(Dispatchers.IO) { runCatching { ApiRepository(config.baseUrl).point(token, id, snapshot.mode) } }
            result.onSuccess { point -> _state.update { it.copy(selectedPoint = point, errorMessage = null) } }
                .onFailure { error -> handleFailure(error) }
        }
    }

    suspend fun createPoint(input: PointInput): Result<PointDTO> = pointMutation { repo, token, mode -> repo.createPoint(token, input, mode) }
    suspend fun updatePoint(id: String, input: PointInput): Result<PointDTO> = pointMutation { repo, token, mode -> repo.updatePoint(token, id, input, mode) }

    fun deletePoint(id: String) {
        val snapshot = _state.value
        val token = snapshot.token ?: return
        val config = snapshot.configuration ?: return
        viewModelScope.launch {
            val result = withContext(Dispatchers.IO) { runCatching { ApiRepository(config.baseUrl).deletePoint(token, id, snapshot.mode) } }
            result.onSuccess {
                _state.update { it.copy(selectedPointID = null, selectedPoint = null) }
                refreshPoints()
            }.onFailure { error -> handleFailure(error) }
        }
    }

    suspend fun uploadMedia(pointID: String, stage: MediaStage, payload: MediaPayload): Result<PointMedia> {
        val snapshot = _state.value
        val token = snapshot.token ?: return Result.failure(IllegalStateException("未登录"))
        val config = snapshot.configuration ?: return Result.failure(IllegalStateException("请先配置服务器地址"))
        return withContext(Dispatchers.IO) { runCatching { ApiRepository(config.baseUrl).uploadMedia(token, pointID, stage, payload, snapshot.mode) } }
            .onFailure { handleFailure(it) }
    }

    suspend fun deleteMedia(pointID: String, mediaID: String): Result<Unit> {
        val snapshot = _state.value
        val token = snapshot.token ?: return Result.failure(IllegalStateException("未登录"))
        val config = snapshot.configuration ?: return Result.failure(IllegalStateException("请先配置服务器地址"))
        return withContext(Dispatchers.IO) { runCatching { ApiRepository(config.baseUrl).deleteMedia(token, pointID, mediaID, snapshot.mode) } }
            .onFailure { handleFailure(it) }
    }

    suspend fun parseWatermark(payload: MediaPayload): Result<WatermarkResult> {
        val snapshot = _state.value
        val token = snapshot.token ?: return Result.failure(IllegalStateException("未登录"))
        val config = snapshot.configuration ?: return Result.failure(IllegalStateException("请先配置服务器地址"))
        return withContext(Dispatchers.IO) { runCatching { ApiRepository(config.baseUrl).parseWatermark(token, payload, snapshot.mode) } }
            .onFailure { handleFailure(it) }
    }

    private suspend fun connectFromStorage() {
        val config = preferences.loadServerConfiguration()
        _state.update { it.copy(configuration = config, destination = RootDestination.Login) }
        establishConnection(config)
    }

    private suspend fun establishConnection(config: ServerConfiguration) {
        _state.update {
            it.copy(
                destination = RootDestination.Login,
                isConnecting = true,
                isConnectionReady = false,
                errorMessage = null
            )
        }
        val result = withContext(Dispatchers.IO) {
            runCatching {
                val repo = ApiRepository(config.baseUrl)
                val health = repo.health()
                require(health.status.equals("ok", ignoreCase = true)) { "服务器健康检查未通过" }
                require(health.apiVersion == 1) { "服务器 API 版本不受支持（版本 ${health.apiVersion}）" }
                // 公开的 config 接口：客户端首次启动即可获取基础配置，无需登录
                val config = repo.config()
                require(config.apiVersion == 1) { "服务器 API 版本不受支持（版本 ${config.apiVersion}）" }
                val token = preferences.loadToken()
                val user = if (token.isNullOrBlank()) {
                    null
                } else {
                    // 已登录：用 token 获取当前用户（含 mustChangePassword 等）
                    runCatching { repo.currentUser(token).user }.getOrElse { error ->
                        if (error is ApiException && error.statusCode == 401) null else throw error
                    }
                }
                Triple(config, token, user)
            }
        }
        result.onSuccess { (bootstrap, token, user) ->
            if (user == null) {
                preferences.saveToken(null)
            } else {
                preferences.acceptPrivacyPolicy()
                acknowledgeMapPrivacy()
            }
            _state.update {
                it.copy(
                    bootstrap = bootstrap,
                    token = token.takeIf { user != null },
                    user = user,
                    destination = if (user == null) RootDestination.Login else RootDestination.Main,
                    isConnecting = false,
                    isConnectionReady = true,
                    hasAcceptedPrivacyPolicy = user != null,
                    isPresentingPasswordChange = user?.mustChangePassword == true
                )
            }
            if (user != null) refreshPoints()
        }.onFailure { error ->
            _state.update {
                it.copy(
                    destination = RootDestination.Login,
                    isConnecting = false,
                    isConnectionReady = false,
                    errorMessage = error.localizedMessage ?: "未知错误"
                )
            }
        }
    }

    // 登录成功后单独调用 bootstrap 获取 android_key（仅已认证用户可获取）
    private suspend fun refreshBootstrapAfterLogin(token: String) {
        val config = _state.value.configuration ?: return
        val result = withContext(Dispatchers.IO) {
            runCatching { ApiRepository(config.baseUrl).bootstrap(token) }
        }
        result.onSuccess { fullBootstrap ->
            _state.update { it.copy(bootstrap = fullBootstrap) }
        }
    }

    private suspend fun pointMutation(block: (ApiRepository, String, ViewMode) -> PointDTO): Result<PointDTO> {
        val snapshot = _state.value
        val token = snapshot.token ?: return Result.failure(IllegalStateException("未登录"))
        val config = snapshot.configuration ?: return Result.failure(IllegalStateException("请先配置服务器地址"))
        val result = withContext(Dispatchers.IO) { runCatching { block(ApiRepository(config.baseUrl), token, snapshot.mode) } }
        result.onSuccess { refreshPoints() }.onFailure { handleFailure(it) }
        return result
    }

    private fun handleFailure(error: Throwable) {
        viewModelScope.launch {
            if (error is ApiException && error.statusCode == 401) {
                // 会话过期：清空本地 token，跳回登录页并使用统一的中文提示
                // （与服务端具体返回的文案解耦，避免不同接口返回的内容差异影响用户体验）
                preferences.saveToken(null)
                _state.update {
                    it.copy(
                        token = null,
                        user = null,
                        destination = RootDestination.Login,
                        isLoading = false,
                        hasAcceptedPrivacyPolicy = false,
                        errorMessage = "登录已失效，请重新登录"
                    )
                }
            } else {
                _state.update { it.copy(isLoading = false, errorMessage = error.localizedMessage ?: "未知错误") }
            }
        }
    }

    private fun acknowledgeMapPrivacy() {
        val application = getApplication<Application>()
        MapsInitializer.updatePrivacyShow(application, true, true)
        MapsInitializer.updatePrivacyAgree(application, true)
    }

    private fun installMessage(result: InstallLaunchResult): String = when (result) {
        InstallLaunchResult.InstallerStarted -> "已打开系统安装界面"
        InstallLaunchResult.PermissionRequired -> "请允许安装未知应用，返回后点“安装更新”"
    }
}
