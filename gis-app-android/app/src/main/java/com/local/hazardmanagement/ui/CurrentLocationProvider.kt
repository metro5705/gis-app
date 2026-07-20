package com.local.hazardmanagement.ui

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.CancellationSignal
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import com.local.hazardmanagement.geo.Coordinate
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

internal class Wgs84LocationClient(context: Context) {
    private val appContext = context.applicationContext
    private val locationManager = appContext.getSystemService(LocationManager::class.java)

    @SuppressLint("MissingPermission")
    fun requestCurrentLocation(
        hasFinePermission: Boolean,
        onLocation: (Coordinate) -> Unit,
        onError: (String) -> Unit
    ) {
        val preferredProviders = if (hasFinePermission) {
            listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
        } else {
            listOf(LocationManager.NETWORK_PROVIDER)
        }
        val providers = preferredProviders.filter { provider ->
            runCatching { locationManager.isProviderEnabled(provider) }.getOrDefault(false)
        }
        if (providers.isEmpty()) {
            onError("请开启系统定位服务后重试")
            return
        }

        val completed = AtomicBoolean(false)
        val pending = AtomicInteger(providers.size)
        val cancellationSignals = providers.associateWith { CancellationSignal() }
        val executor = ContextCompat.getMainExecutor(appContext)

        fun finishWithoutLocation() {
            if (pending.decrementAndGet() == 0 && completed.compareAndSet(false, true)) {
                onError("暂时无法获取当前位置，请到开阔区域后重试")
            }
        }

        providers.forEach { provider ->
            try {
                LocationManagerCompat.getCurrentLocation(
                    locationManager,
                    provider,
                    cancellationSignals.getValue(provider),
                    executor
                ) { location ->
                    if (location.isValidWgs84() && completed.compareAndSet(false, true)) {
                        cancellationSignals.values.forEach(CancellationSignal::cancel)
                        onLocation(Coordinate(location.longitude, location.latitude))
                    } else {
                        finishWithoutLocation()
                    }
                }
            } catch (_: SecurityException) {
                finishWithoutLocation()
            } catch (_: IllegalArgumentException) {
                finishWithoutLocation()
            }
        }
    }
}

private fun Location?.isValidWgs84(): Boolean {
    if (this == null) return false
    return longitude.isFinite() &&
        latitude.isFinite() &&
        longitude in -180.0..180.0 &&
        latitude in -90.0..90.0
}

@Composable
internal fun rememberWgs84LocationRequester(
    onLocation: (Coordinate) -> Unit,
    onError: (String) -> Unit
): () -> Unit {
    val context = LocalContext.current
    val locationClient = remember(context) { Wgs84LocationClient(context) }
    val currentOnLocation = rememberUpdatedState(onLocation)
    val currentOnError = rememberUpdatedState(onError)

    fun hasPermission(permission: String): Boolean {
        return ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED
    }

    fun requestWithGrantedPermission() {
        val hasFinePermission = hasPermission(Manifest.permission.ACCESS_FINE_LOCATION)
        val hasCoarsePermission = hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
        if (!hasFinePermission && !hasCoarsePermission) {
            currentOnError.value("请允许定位权限后重试")
            return
        }
        locationClient.requestCurrentLocation(
            hasFinePermission = hasFinePermission,
            onLocation = { currentOnLocation.value(it) },
            onError = { currentOnError.value(it) }
        )
    }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        requestWithGrantedPermission()
    }

    return remember(locationClient, permissionLauncher) {
        {
            if (
                hasPermission(Manifest.permission.ACCESS_FINE_LOCATION) ||
                hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
            ) {
                requestWithGrantedPermission()
            } else {
                permissionLauncher.launch(
                    arrayOf(
                        Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION
                    )
                )
            }
        }
    }
}
