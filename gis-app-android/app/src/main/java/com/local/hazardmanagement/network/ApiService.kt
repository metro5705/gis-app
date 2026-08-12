package com.local.hazardmanagement.network

import com.local.hazardmanagement.model.*
import com.google.gson.annotations.SerializedName
import okhttp3.MultipartBody
import okhttp3.RequestBody
import retrofit2.Call
import retrofit2.http.*

interface ApiService {
    @GET("api/health") fun health(): Call<HealthResponse>
    @GET("api/mobile/config") fun config(): Call<BootstrapResponse>
    @GET("api/mobile/bootstrap") fun bootstrap(@Header("Authorization") authorization: String): Call<BootstrapResponse>
    @GET("api/mobile/android-update") fun androidUpdate(): Call<AndroidUpdateInfo>

    @POST("api/auth/login") fun login(
        @Header("X-Client-Device-Id") deviceId: String,
        @Body request: LoginRequest
    ): Call<LoginResponse>

    @GET("api/auth/me") fun currentUser(@Header("Authorization") authorization: String): Call<CurrentUserResponse>

    @PUT("api/auth/password") fun changePassword(
        @Header("Authorization") authorization: String,
        @Body request: ChangePasswordRequest
    ): Call<Unit>

    @GET("api/points") fun points(
        @Header("Authorization") authorization: String,
        @Query("view_mode") viewMode: String,
        @Query("color") colors: List<String>,
        @Query("urgency") urgencies: List<String>
    ): Call<List<PointDTO>>

    @GET("api/points/{id}") fun point(
        @Header("Authorization") authorization: String,
        @Path("id") id: String,
        @Query("view_mode") viewMode: String
    ): Call<PointDTO>

    @POST("api/points") fun createPoint(
        @Header("Authorization") authorization: String,
        @Body request: PointMutationRequest
    ): Call<PointDTO>

    @PUT("api/points/{id}") fun updatePoint(
        @Header("Authorization") authorization: String,
        @Path("id") id: String,
        @Body request: PointMutationRequest
    ): Call<PointDTO>

    @DELETE("api/points/{id}") fun deletePoint(
        @Header("Authorization") authorization: String,
        @Path("id") id: String,
        @Query("view_mode") viewMode: String
    ): Call<Unit>

    @Multipart
    @POST("api/points/{id}/images") fun uploadMedia(
        @Header("Authorization") authorization: String,
        @Path("id") pointId: String,
        @Query("view_mode") viewMode: String,
        @Part("stage") stage: RequestBody,
        @Part image: MultipartBody.Part
    ): Call<PointMedia>

    @DELETE("api/points/{pointId}/images/{mediaId}") fun deleteMedia(
        @Header("Authorization") authorization: String,
        @Path("pointId") pointId: String,
        @Path("mediaId") mediaId: String,
        @Query("view_mode") viewMode: String
    ): Call<Unit>

    @Multipart
    @POST("api/points/parse-watermark-image") fun parseWatermark(
        @Header("Authorization") authorization: String,
        @Query("view_mode") viewMode: String,
        @Part image: MultipartBody.Part
    ): Call<WatermarkResult>
}

data class LoginRequest(val username: String, val password: String)
data class ChangePasswordRequest(
    @SerializedName("old_password") val oldPassword: String,
    @SerializedName("new_password") val newPassword: String
)
