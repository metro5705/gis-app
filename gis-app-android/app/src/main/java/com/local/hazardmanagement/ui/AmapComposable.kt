package com.local.hazardmanagement.ui

import android.content.Context
import android.os.Bundle
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Card
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.amap.api.maps.AMap
import com.amap.api.maps.CameraUpdateFactory
import com.amap.api.maps.CoordinateConverter
import com.amap.api.maps.MapView
import com.amap.api.maps.MapsInitializer
import com.amap.api.maps.model.BitmapDescriptorFactory
import com.amap.api.maps.model.CameraPosition
import com.amap.api.maps.model.LatLng
import com.amap.api.maps.model.Marker
import com.amap.api.maps.model.MarkerOptions
import com.local.hazardmanagement.geo.Coordinate
import com.local.hazardmanagement.geo.CoordinateTransform
import com.local.hazardmanagement.map.MapDisplayPolicy
import com.local.hazardmanagement.map.MapInitialViewports
import com.local.hazardmanagement.map.MarkerStyleResolver
import com.local.hazardmanagement.map.WebMarkerBitmapFactory
import com.local.hazardmanagement.model.BootstrapResponse
import com.local.hazardmanagement.model.MapDisplay
import com.local.hazardmanagement.model.PointDTO
import com.local.hazardmanagement.model.ViewMode

@Composable
fun HazardMap(
    points: List<PointDTO>,
    selectedRegion: String?,
    mode: ViewMode,
    bootstrap: BootstrapResponse?,
    currentLocation: Coordinate?,
    onPointSelected: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val androidKey = bootstrap?.settings?.amap?.androidKey.orEmpty().trim()
    if (androidKey.isBlank()) {
        Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Card(modifier = Modifier.padding(20.dp)) {
                Text("服务器未配置 AMAP_ANDROID_KEY，请管理员在 Web 设置中填写。", modifier = Modifier.padding(18.dp))
            }
        }
        return
    }

    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val mapView = remember(androidKey) {
        MapsInitializer.setApiKey(androidKey)
        MapView(context).apply { onCreate(Bundle()) }
    }
    val controller = remember(mapView) {
        HazardMapController(mapView.map, WebMarkerBitmapFactory(context), context)
    }

    DisposableEffect(lifecycleOwner, mapView, controller) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> mapView.onResume()
                Lifecycle.Event.ON_PAUSE -> mapView.onPause()
                Lifecycle.Event.ON_DESTROY -> mapView.onDestroy()
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            controller.dispose()
            mapView.onDestroy()
        }
    }

    AndroidView(
        factory = { mapView },
        modifier = modifier.fillMaxSize(),
        update = {
            controller.render(points, selectedRegion, mode, bootstrap, currentLocation, onPointSelected)
        }
    )
}

private data class RenderedMarker(val marker: Marker, val signature: String)

private class HazardMapController(
    private val map: AMap,
    private val bitmapFactory: WebMarkerBitmapFactory,
    context: Context
) : AMap.OnCameraChangeListener {
    private val coordinateConverter = CoordinateConverter(context.applicationContext)
    private var points: List<PointDTO> = emptyList()
    private var mode: ViewMode = ViewMode.Construction
    private var bootstrap: BootstrapResponse? = null
    private var onPointSelected: (String) -> Unit = {}
    private var didApplyInitialViewport = false
    private val renderedMarkers = mutableMapOf<String, RenderedMarker>()
    private var currentLocationMarker: Marker? = null
    private var lastCenteredLocation: Coordinate? = null

    init {
        map.uiSettings.isZoomControlsEnabled = false
        map.uiSettings.isMyLocationButtonEnabled = false
        map.setOnMarkerClickListener { marker ->
            val pointID = marker.`object` as? String
            if (pointID == null) {
                false
            } else {
                onPointSelected(pointID)
                true
            }
        }
        map.setOnCameraChangeListener(this)
    }

    fun render(
        points: List<PointDTO>,
        selectedRegion: String?,
        mode: ViewMode,
        bootstrap: BootstrapResponse?,
        currentLocation: Coordinate?,
        onPointSelected: (String) -> Unit
    ) {
        this.points = points
        this.mode = mode
        this.bootstrap = bootstrap
        this.onPointSelected = onPointSelected

        if (!didApplyInitialViewport) {
            val viewport = MapInitialViewports.forRegion(selectedRegion)
            val center = wgs84ToAMap(viewport.longitude, viewport.latitude)
            map.moveCamera(
                CameraUpdateFactory.newLatLngZoom(
                    center,
                    viewport.zoom
                )
            )
            didApplyInitialViewport = true
        }
        renderCurrentLocation(currentLocation)
        refreshVisibleMarkers()
    }

    override fun onCameraChange(position: CameraPosition?) = Unit

    override fun onCameraChangeFinish(position: CameraPosition?) {
        refreshVisibleMarkers()
    }

    fun dispose() {
        renderedMarkers.values.forEach { it.marker.remove() }
        renderedMarkers.clear()
        currentLocationMarker?.remove()
        currentLocationMarker = null
        map.setOnMarkerClickListener(null)
        map.setOnCameraChangeListener(null)
    }

    private fun renderCurrentLocation(location: Coordinate?) {
        if (location == null) {
            currentLocationMarker?.remove()
            currentLocationMarker = null
            lastCenteredLocation = null
            return
        }

        val coordinate = wgs84ToAMap(location.lng, location.lat)
        val marker = currentLocationMarker ?: map.addMarker(
            MarkerOptions()
                .position(coordinate)
                .title("当前位置")
                .zIndex(1000f)
                .icon(BitmapDescriptorFactory.defaultMarker(BitmapDescriptorFactory.HUE_AZURE))
        ).also { currentLocationMarker = it }
        marker.position = coordinate

        if (lastCenteredLocation != location) {
            map.animateCamera(
                CameraUpdateFactory.newLatLngZoom(
                    coordinate,
                    maxOf(map.cameraPosition.zoom, 16f)
                )
            )
            lastCenteredLocation = location
        }
    }

    private fun refreshVisibleMarkers() {
        val display = bootstrap?.settings?.mapDisplay ?: MapDisplay()
        val cullingEnabled = MapDisplayPolicy.isViewportCullingEnabled(points.size, display)
        val bounds = if (cullingEnabled) {
            runCatching { map.projection.visibleRegion.latLngBounds }.getOrNull()
        } else {
            null
        }
        val coordinates = points.associateWith { point ->
            wgs84ToAMap(point.lng, point.lat)
        }
        val visiblePoints = if (cullingEnabled && bounds != null) {
            points.filter { point -> bounds.contains(coordinates.getValue(point)) }
        } else {
            points
        }
        val visibleIDs = visiblePoints.mapTo(mutableSetOf()) { it.id }

        (renderedMarkers.keys - visibleIDs).forEach { pointID ->
            renderedMarkers.remove(pointID)?.marker?.remove()
        }

        val labelsVisible = MapDisplayPolicy.areLabelsVisible(
            map.cameraPosition.zoom.toDouble(),
            display
        )
        val rules = bootstrap?.settings?.markerRules ?: emptyList()
        val colors = bootstrap?.settings?.markerColors ?: emptyMap()

        visiblePoints.forEach { point ->
            val coordinate = coordinates.getValue(point)
            val markerKey = MarkerStyleResolver.markerKey(point, mode, rules)
            val style = MarkerStyleResolver.resolve(markerKey, colors)
            val signature = listOf(
                mode.raw,
                markerKey,
                style.outerHex,
                style.innerHex,
                labelsVisible,
                point.name,
                coordinate.latitude,
                coordinate.longitude
            ).joinToString("|")
            if (renderedMarkers[point.id]?.signature == signature) return@forEach

            renderedMarkers.remove(point.id)?.marker?.remove()
            val markerBitmap = bitmapFactory.create(point.name, style, labelsVisible)
            val marker = map.addMarker(
                MarkerOptions()
                    .position(coordinate)
                    .anchor(0.5f, markerBitmap.anchorV)
                    .icon(BitmapDescriptorFactory.fromBitmap(markerBitmap.bitmap))
            ) ?: return@forEach
            marker.`object` = point.id
            renderedMarkers[point.id] = RenderedMarker(marker, signature)
        }
    }

    private fun wgs84ToAMap(lng: Double, lat: Double): LatLng {
        val source = LatLng(lat, lng)
        return runCatching {
            coordinateConverter
                .from(CoordinateConverter.CoordType.GPS)
                .coord(source)
                .convert()
        }.getOrNull() ?: CoordinateTransform.wgs84ToGcj02(lng, lat).let {
            LatLng(it.lat, it.lng)
        }
    }
}
