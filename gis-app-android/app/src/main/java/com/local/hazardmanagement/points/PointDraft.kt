package com.local.hazardmanagement.points

import com.local.hazardmanagement.model.PointDTO
import com.local.hazardmanagement.model.PointInput
import kotlin.math.abs

data class PointDraft(
    val name: String = "",
    val color: String = "blue",
    val urgency: String = "minor",
    val lng: Double? = null,
    val lat: Double? = null,
    val reporter: String = "",
    val remark: String = "",
    val acceptanceStatus: String = "pending_acceptance",
    val visibleInAcceptance: Boolean? = null,
    val visibleInConstruction: Boolean? = null,
    val region: String = "",
    val acceptanceWorkload: Map<String, Double> = emptyMap()
) {
    constructor(point: PointDTO) : this(
        point.name, point.color, point.urgency, point.lng, point.lat, point.reporter, point.remark,
        point.acceptanceStatus, point.visibleInAcceptance, point.visibleInConstruction, point.region, point.acceptanceWorkload
    )

    fun isValid(): Boolean {
        val x = lng
        val y = lat
        if (name.trim().isEmpty() || x == null || y == null || !x.isFinite() || !y.isFinite()) return false
        if (x !in -180.0..180.0 || y !in -90.0..90.0) return false
        return acceptanceWorkload.values.all { it.isFinite() && it in 0.0..9999.999 && abs(it * 1000 - (it * 1000).toLong()) < 0.000001 }
    }

    fun toInput(defaultRegion: String): PointInput {
        require(isValid()) { "请填写名称和有效经纬度" }
        return PointInput(
            name = name.trim(), color = color, urgency = urgency, lng = lng!!, lat = lat!!,
            reporter = reporter.trim(), remark = remark.trim(), acceptanceStatus = acceptanceStatus,
            visibleInAcceptance = visibleInAcceptance, visibleInConstruction = visibleInConstruction,
            region = region.trim().ifEmpty { defaultRegion.ifBlank { null } }, acceptanceWorkload = acceptanceWorkload
        )
    }
}

data class AcceptanceWorkloadField(val id: String, val label: String)
val acceptanceWorkloadFields = listOf(
    AcceptanceWorkloadField("new_overhead_km", "新建架空（公里）"),
    AcceptanceWorkloadField("new_strand_without_pole_km", "新架钢绞线不立杆（公里）"),
    AcceptanceWorkloadField("no_strand_without_pole_km", "不架钢绞线不立杆（公里）"),
    AcceptanceWorkloadField("pole_replacement_8m_or_less_count", "电杆更换 8 米及以下（根）"),
    AcceptanceWorkloadField("pole_replacement_9m_or_more_count", "电杆更换 9 米及以上（根）"),
    AcceptanceWorkloadField("pole_raise_count", "电杆升高（处）"),
    AcceptanceWorkloadField("replace_suspension_wire_km", "更换吊线（公里）"),
    AcceptanceWorkloadField("overhead_cable_removal_1_2_roots_km", "架空光缆拆除 1–2 根（公里）"),
    AcceptanceWorkloadField("overhead_cable_removal_3plus_roots_km", "架空光缆拆除 3 根以上（公里）"),
    AcceptanceWorkloadField("pole_route_removal_km", "杆路拆除（公里）"),
    AcceptanceWorkloadField("pole_numbering_count", "电杆编号（根）"),
    AcceptanceWorkloadField("guy_wire_installation_count", "更换安装拉线（根）"),
    AcceptanceWorkloadField("protective_dam_reinforcement_count", "护墩加固（处）"),
    AcceptanceWorkloadField("pole_straightening_count", "电杆扶正（根）"),
    AcceptanceWorkloadField("ductway_reorganization_km_hole", "管道整治（公里.孔）"),
    AcceptanceWorkloadField("new_or_rebuilt_handhole_count", "新增改造人手井（个）"),
    AcceptanceWorkloadField("handhole_repair_count", "修复手井（个）"),
    AcceptanceWorkloadField("pipe_jacking_3_conduit_m", "顶管 3 硅管（米）"),
    AcceptanceWorkloadField("pipe_jacking_4_conduit_m", "顶管 4 硅管（米）"),
    AcceptanceWorkloadField("pipe_jacking_5_conduit_m", "顶管 5 硅管（米）"),
    AcceptanceWorkloadField("pipe_jacking_8_conduit_m", "顶管 8 硅管（米）"),
    AcceptanceWorkloadField("cross_road_buried_steel_or_pe_pipe_m", "跨路埋设钢管或 PE 管（米）"),
    AcceptanceWorkloadField("duct_cable_removal_recovery_km_rope", "管道光缆拆除回收（公里.条）"),
    AcceptanceWorkloadField("urban_duct_route_warning_sign_count", "城区管道路由警示牌（处）"),
    AcceptanceWorkloadField("handhole_numbering_stainless_count", "人手井编号不锈钢（个）"),
    AcceptanceWorkloadField("handhole_numbering_cement_count", "人手井编号水泥模块（个）"),
    AcceptanceWorkloadField("reinforced_concrete_encasement_m3", "钢筋混凝土包封（立方米）"),
    AcceptanceWorkloadField("concrete_road_break_restore_m2", "破复混凝土路面（平方米）"),
    AcceptanceWorkloadField("asphalt_road_break_restore_m2", "破复沥青路面（平方米）"),
    AcceptanceWorkloadField("duct_cable_laying_below_96core_km", "管道放缆 96 芯以下（公里）"),
    AcceptanceWorkloadField("duct_cable_laying_96core_or_more_km", "管道放缆 96 芯以上（公里）"),
    AcceptanceWorkloadField("direct_buried_reorganization_km", "直埋整治（公里）"),
    AcceptanceWorkloadField("add_marker_stone_count", "增加标石（个）"),
    AcceptanceWorkloadField("fiber_splicing_core_count", "光缆熔纤（芯）"),
    AcceptanceWorkloadField("cement_encasement_m3", "水泥包封（立方米）"),
    AcceptanceWorkloadField("steel_pipe_protection_m", "钢管保护（米）"),
    AcceptanceWorkloadField("slope_repair_m3", "护坡修整（立方米）"),
    AcceptanceWorkloadField("relocate_cross_connect_box_count", "搬迁光交箱（座）")
)
