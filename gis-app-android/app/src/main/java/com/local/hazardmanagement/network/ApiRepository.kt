package com.local.hazardmanagement.network

import com.google.gson.Gson
import com.google.gson.annotations.SerializedName
import com.local.hazardmanagement.model.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.RequestBody.Companion.toRequestBody
import retrofit2.Call
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import java.io.IOException
import java.util.concurrent.TimeUnit

class ApiException(message: String, val statusCode: Int? = null) : RuntimeException(message)

class ApiRepository(baseUrl: String) {
    private val service: ApiService
    private val gson = Gson()

    init {
        val client = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .writeTimeout(60, TimeUnit.SECONDS)
            .build()
        service = Retrofit.Builder()
            .baseUrl(baseUrl)
            .client(client)
            .addConverterFactory(GsonConverterFactory.create(gson))
            .build()
            .create(ApiService::class.java)
    }

    fun health(): HealthResponse = execute(service.health())
    fun config(): BootstrapResponse = execute(service.config())
    fun bootstrap(token: String): BootstrapResponse = execute(service.bootstrap(bearer(token)))
    fun androidUpdate(): AndroidUpdateInfo = execute(service.androidUpdate())
    fun login(username: String, password: String, deviceID: String): LoginResponse = execute(service.login(deviceID, LoginRequest(username.trim(), password)))
    fun currentUser(token: String): CurrentUserResponse = execute(service.currentUser(bearer(token)))
    fun changePassword(token: String, old: String, new: String) = executeUnit(service.changePassword(bearer(token), ChangePasswordRequest(old, new)))
    fun points(token: String, mode: ViewMode, colors: Set<String>, urgencies: Set<String>): List<PointDTO> = execute(service.points(bearer(token), mode.raw, colors.sorted(), urgencies.sorted()))
    fun point(token: String, id: String, mode: ViewMode): PointDTO = execute(service.point(bearer(token), id, mode.raw))
    fun createPoint(token: String, input: PointInput, mode: ViewMode): PointDTO = execute(service.createPoint(bearer(token), PointMutationRequest(input, mode)))
    fun updatePoint(token: String, id: String, input: PointInput, mode: ViewMode): PointDTO = execute(service.updatePoint(bearer(token), id, PointMutationRequest(input, mode)))
    fun deletePoint(token: String, id: String, mode: ViewMode) = executeUnit(service.deletePoint(bearer(token), id, mode.raw))
    fun uploadMedia(token: String, pointID: String, stage: MediaStage, payload: MediaPayload, mode: ViewMode): PointMedia {
        val stageBody = stage.raw.toRequestBody("text/plain".toMediaType())
        val fileBody = payload.data.toRequestBody(payload.mimeType.toMediaType())
        val image = MultipartBody.Part.createFormData("image", payload.filename, fileBody)
        return execute(service.uploadMedia(bearer(token), pointID, mode.raw, stageBody, image))
    }
    fun deleteMedia(token: String, pointID: String, mediaID: String, mode: ViewMode) = executeUnit(service.deleteMedia(bearer(token), pointID, mediaID, mode.raw))
    fun parseWatermark(token: String, payload: MediaPayload, mode: ViewMode): WatermarkResult {
        val fileBody = payload.data.toRequestBody(payload.mimeType.toMediaType())
        val image = MultipartBody.Part.createFormData("image", payload.filename, fileBody)
        return execute(service.parseWatermark(bearer(token), mode.raw, image))
    }

    private fun bearer(token: String) = "Bearer $token"

    private fun <T> execute(call: Call<T>): T {
        val response = try { call.execute() } catch (e: IOException) { throw ApiException(e.localizedMessage ?: "无法连接服务器") }
        if (response.isSuccessful) return response.body() ?: throw ApiException("服务器响应格式错误", response.code())
        throw httpError(response.code(), response.errorBody()?.string())
    }

    private fun executeUnit(call: Call<Unit>) {
        val response = try { call.execute() } catch (e: IOException) { throw ApiException(e.localizedMessage ?: "无法连接服务器") }
        if (!response.isSuccessful) throw httpError(response.code(), response.errorBody()?.string())
    }

    private fun httpError(status: Int, body: String?): ApiException {
        val message = body?.let { runCatching { gson.fromJson(it, ErrorEnvelope::class.java).error }.getOrNull() }
        return when (status) {
            // 401 不再统一硬编码文案；调用方根据场景自行处理：
            //   - login() 显示"用户名或密码错误"
            //   - handleFailure() 显示"登录已失效，请重新登录"（会话过期）
            // 这里使用服务端返回的原始错误信息（如果有），否则给出通用提示
            401 -> ApiException(message ?: "未通过身份验证", status)
            403 -> ApiException(message ?: "权限不足", status)
            400, 422 -> ApiException(message ?: "提交内容有误", status)
            in 500..599 -> ApiException("服务器错误 ($status)", status)
            else -> ApiException(message ?: "服务器错误 ($status)", status)
        }
    }
}

data class ErrorEnvelope(val error: String = "")
