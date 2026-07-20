package com.local.hazardmanagement.map

data class MapInitialViewport(val longitude: Double, val latitude: Double, val zoom: Float)

object MapInitialViewports {
    private const val fallbackLongitude = 111.9409
    private const val fallbackLatitude = 25.5859
    private val centersByRegion = mapOf(
        "冷水滩" to (111.592270 to 26.461295),
        "祁阳" to (111.840250 to 26.579601),
        "零陵" to (111.631301 to 26.221243),
        "东安" to (111.327850 to 26.394626),
        "双牌" to (111.671614 to 25.964179),
        "道县" to (111.612163 to 25.530327),
        "宁远" to (fallbackLongitude to fallbackLatitude),
        "新田" to (112.215206 to 25.907248),
        "蓝山" to (112.207641 to 25.373102),
        "江永" to (111.355306 to 25.277857),
        "江华" to (111.591148 to 25.188975)
    )
    fun forRegion(region: String?): MapInitialViewport {
        val center = centersByRegion[region?.trim().orEmpty()] ?: (fallbackLongitude to fallbackLatitude)
        return MapInitialViewport(center.first, center.second, 12f)
    }
}
