package com.local.hazardmanagement

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ApplicationProvider
import com.local.hazardmanagement.model.PointDTO
import com.local.hazardmanagement.model.PointMedia
import com.local.hazardmanagement.model.MediaStage
import com.local.hazardmanagement.model.UserDTO
import com.local.hazardmanagement.model.UserRole
import com.local.hazardmanagement.ui.HazardApp
import com.local.hazardmanagement.ui.HazardTheme
import org.junit.Before
import org.junit.Rule
import org.junit.Test

class HazardAppUiTest {
    @get:Rule
    val compose = createComposeRule()

    private lateinit var viewModel: AppViewModel

    @Before
    fun setUp() {
        viewModel = AppViewModel(ApplicationProvider.getApplicationContext())
    }

    @Test
    fun loginGearOpensServerSettings() {
        setState(loginState())

        compose.onNodeWithContentDescription("服务器设置").performClick()

        compose.onNodeWithText("服务器设置").assertIsDisplayed()
        compose.onNodeWithText("IP 地址或域名").assertIsDisplayed()
        compose.onNodeWithText("dt.636096.xyz").assertIsDisplayed()
        compose.onNodeWithText("测试连接").assertIsDisplayed()
        compose.onNodeWithText("保存并连接").assertIsDisplayed()
    }

    @Test
    fun loginRequiresPrivacyConsentAndOpensFullPolicy() {
        setState(loginState())

        compose.onNodeWithText("我已阅读并同意《隐私政策》").assertIsDisplayed()
        compose.onNodeWithText("登录").assertIsNotEnabled()
        compose.onNodeWithText("我已阅读并同意《隐私政策》").performClick()
        compose.onNodeWithText("隐私政策").assertIsDisplayed()
        compose.onNodeWithText("版本 1.0 · 更新日期：2026-07-16").assertIsDisplayed()
        compose.onNodeWithText("关闭").performClick()
        compose.onNodeWithText("用户名").performTextInput("admin")
        compose.onNodeWithText("密码").performTextInput("secret")
        compose.onNodeWithContentDescription("同意隐私政策").performClick()
        compose.onNodeWithText("登录").assertIsEnabled()
    }

    @Test
    fun loginShowsCredentialFields() {
        setState(loginState())

        compose.onNodeWithText("隐患管理").assertIsDisplayed()
        compose.onNodeWithText("用户名").assertIsDisplayed()
        compose.onNodeWithText("密码").assertIsDisplayed()
        compose.onNodeWithText("登录").assertIsDisplayed()
    }

    @Test
    fun mandatoryPasswordChangeShowsDialog() {
        setState(
            AppUiState(
                destination = RootDestination.Main,
                user = admin.copy(mustChangePassword = true),
                isPresentingPasswordChange = true
            )
        )

        compose.onNodeWithText("修改密码").assertIsDisplayed()
        compose.onNodeWithText("首次登录需要先修改密码").assertIsDisplayed()
        compose.onNodeWithText("当前密码").assertIsDisplayed()
    }

    @Test
    fun mainTabsCanSwitchToListAndSettings() {
        setState(mainState())

        compose.onNodeWithText("列表").performClick()
        compose.onNodeWithText("暂无点位").assertIsDisplayed()

        compose.onNodeWithText("设置").performClick()
        compose.onNodeWithText("账号").assertIsDisplayed()
        compose.onNodeWithText("当前版本：${BuildConfig.VERSION_NAME}（${BuildConfig.VERSION_CODE}）").assertIsDisplayed()
        compose.onNodeWithText("检查更新").assertIsDisplayed()
        compose.onNodeWithText("退出登录").assertIsDisplayed()
    }

    @Test
    fun pointListAndDetailAreVisible() {
        setState(mainState(points = listOf(point), selectedPoint = point))

        compose.onNodeWithText("列表").performClick()
        compose.onNodeWithText("测试点位").assertIsDisplayed()
        compose.onNodeWithText("整治前").assertIsDisplayed()
        compose.onNodeWithText("高德地图导航").assertIsDisplayed()
    }

    @Test
    fun filterCreateAndEditDialogsOpen() {
        setState(mainState(points = listOf(point)))

        compose.onNodeWithContentDescription("筛选").performClick()
        compose.onNodeWithText("进度状态").assertIsDisplayed()
        compose.onNodeWithText("应用").performClick()

        compose.onNodeWithContentDescription("新增点位").performClick()
        compose.onNodeWithText("新增点位").assertIsDisplayed()
        compose.onNodeWithText("GCJ-02 转 WGS84").assertIsDisplayed()
    }

    @Test
    fun editPointDialogOpensFromDetail() {
        setState(mainState(points = listOf(point), selectedPoint = point))

        compose.onNodeWithContentDescription("编辑").performClick()
        compose.onNodeWithText("编辑点位").assertIsDisplayed()
        compose.onNodeWithText("GCJ-02 转 WGS84").assertDoesNotExist()
    }

    @Test
    fun pointMediaUsesThumbnailPreviewAndDeleteConfirmation() {
        val pointWithMedia = point.copy(
            beforeImages = listOf(PointMedia("m1", "before-photo.jpg", MediaStage.Before))
        )
        setState(mainState(points = listOf(pointWithMedia), selectedPoint = pointWithMedia))

        compose.onNodeWithContentDescription("点位图片").assertIsDisplayed()
        compose.onNodeWithText("before-photo.jpg").assertDoesNotExist()
        compose.onNodeWithContentDescription("点位图片").performClick()
        compose.onNodeWithContentDescription("关闭预览").assertIsDisplayed()
        compose.onNodeWithContentDescription("关闭预览").performClick()
        compose.onNodeWithContentDescription("删除媒体").performClick()
        compose.onNodeWithText("确认删除这个媒体文件？").assertIsDisplayed()
    }

    @Test
    fun deletingPointRequiresConfirmation() {
        setState(mainState(points = listOf(point), selectedPoint = point))

        compose.onNodeWithContentDescription("删除").performClick()
        compose.onNodeWithText("确认删除这个点位？").assertIsDisplayed()
        compose.onNodeWithText("点位及其媒体关联将被删除，此操作无法撤销。").assertIsDisplayed()
    }

    private fun setState(state: AppUiState) {
        compose.setContent {
            HazardTheme {
                HazardApp(state, viewModel)
            }
        }
    }

    private fun mainState(
        points: List<PointDTO> = emptyList(),
        selectedPoint: PointDTO? = null
    ) = AppUiState(
        destination = RootDestination.Main,
        user = admin,
        token = "token",
        points = points,
        selectedPointID = selectedPoint?.id,
        selectedPoint = selectedPoint
    )

    private fun loginState() = AppUiState(
        destination = RootDestination.Login,
        configuration = com.local.hazardmanagement.core.ServerConfiguration.Default,
        isConnecting = false,
        isConnectionReady = true
    )

    private companion object {
        val admin = UserDTO(
            id = "u1",
            username = "admin",
            role = UserRole.Admin,
            regions = listOf("冷水滩"),
            defaultRegion = "冷水滩",
            mustChangePassword = false
        )

        val point = PointDTO(
            id = "p1",
            name = "测试点位",
            color = "blue",
            urgency = "urgent",
            lng = 111.592270,
            lat = 26.461295,
            reporter = "张三",
            remark = "现场备注",
            region = "冷水滩",
            imageCount = 1
        )
    }
}
