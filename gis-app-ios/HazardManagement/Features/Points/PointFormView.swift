import Foundation
import CoreLocation
import SwiftUI

enum PointDraftError: LocalizedError {
    case invalidFields

    var errorDescription: String? { "请填写名称和有效经纬度" }
}

struct PointDraft: Equatable {
    var name: String
    var color = "blue"
    var urgency = "minor"
    var lng: Double?
    var lat: Double?
    var reporter = ""
    var remark = ""
    var acceptanceStatus = "pending_acceptance"
    var visibleInAcceptance: Bool?
    var visibleInConstruction: Bool?
    var region = ""
    var acceptanceWorkload: [String: Double] = [:]

    init(name: String = "", lng: Double? = nil, lat: Double? = nil) {
        self.name = name
        self.lng = lng
        self.lat = lat
    }

    init(point: PointDTO) {
        name = point.name
        color = point.color
        urgency = point.urgency
        lng = point.lng
        lat = point.lat
        reporter = point.reporter
        remark = point.remark
        acceptanceStatus = point.acceptanceStatus
        visibleInAcceptance = point.visibleInAcceptance
        visibleInConstruction = point.visibleInConstruction
        region = point.region
        acceptanceWorkload = point.acceptanceWorkload
    }

    var isValid: Bool {
        guard !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              let lng, lng.isFinite, (-180...180).contains(lng),
              let lat, lat.isFinite, (-90...90).contains(lat) else {
            return false
        }
        return acceptanceWorkload.values.allSatisfy {
            $0.isFinite &&
                (0...9_999.999).contains($0) &&
                abs($0 * 1_000 - ($0 * 1_000).rounded()) < 0.000_001
        }
    }

    func makeInput() throws -> PointInput {
        guard isValid, let lng, let lat else { throw PointDraftError.invalidFields }
        return PointInput(
            name: name.trimmingCharacters(in: .whitespacesAndNewlines),
            color: color,
            urgency: urgency,
            lng: lng,
            lat: lat,
            reporter: reporter.trimmingCharacters(in: .whitespacesAndNewlines),
            remark: remark.trimmingCharacters(in: .whitespacesAndNewlines),
            acceptanceStatus: acceptanceStatus,
            visibleInAcceptance: visibleInAcceptance,
            visibleInConstruction: visibleInConstruction,
            region: region.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                ? nil
                : region.trimmingCharacters(in: .whitespacesAndNewlines),
            acceptanceWorkload: acceptanceWorkload
        )
    }
}

struct AcceptanceWorkloadField: Identifiable, Equatable {
    let id: String
    let label: String

    static let all: [AcceptanceWorkloadField] = [
        .init(id: "new_overhead_km", label: "新建架空（公里）"),
        .init(id: "new_strand_without_pole_km", label: "新架钢绞线不立杆（公里）"),
        .init(id: "no_strand_without_pole_km", label: "不架钢绞线不立杆（公里）"),
        .init(id: "pole_replacement_8m_or_less_count", label: "电杆更换 8 米及以下（根）"),
        .init(id: "pole_replacement_9m_or_more_count", label: "电杆更换 9 米及以上（根）"),
        .init(id: "pole_raise_count", label: "电杆升高（处）"),
        .init(id: "replace_suspension_wire_km", label: "更换吊线（公里）"),
        .init(id: "overhead_cable_removal_1_2_roots_km", label: "架空光缆拆除 1–2 根（公里）"),
        .init(id: "overhead_cable_removal_3plus_roots_km", label: "架空光缆拆除 3 根以上（公里）"),
        .init(id: "pole_route_removal_km", label: "杆路拆除（公里）"),
        .init(id: "pole_numbering_count", label: "电杆编号（根）"),
        .init(id: "guy_wire_installation_count", label: "更换安装拉线（根）"),
        .init(id: "protective_dam_reinforcement_count", label: "护墩加固（处）"),
        .init(id: "pole_straightening_count", label: "电杆扶正（根）"),
        .init(id: "ductway_reorganization_km_hole", label: "管道整治（公里.孔）"),
        .init(id: "new_or_rebuilt_handhole_count", label: "新增改造人手井（个）"),
        .init(id: "handhole_repair_count", label: "修复手井（个）"),
        .init(id: "pipe_jacking_3_conduit_m", label: "顶管 3 硅管（米）"),
        .init(id: "pipe_jacking_4_conduit_m", label: "顶管 4 硅管（米）"),
        .init(id: "pipe_jacking_5_conduit_m", label: "顶管 5 硅管（米）"),
        .init(id: "pipe_jacking_8_conduit_m", label: "顶管 8 硅管（米）"),
        .init(id: "cross_road_buried_steel_or_pe_pipe_m", label: "跨路埋设钢管或 PE 管（米）"),
        .init(id: "duct_cable_removal_recovery_km_rope", label: "管道光缆拆除回收（公里.条）"),
        .init(id: "urban_duct_route_warning_sign_count", label: "城区管道路由警示牌（处）"),
        .init(id: "handhole_numbering_stainless_count", label: "人手井编号不锈钢（个）"),
        .init(id: "handhole_numbering_cement_count", label: "人手井编号水泥模块（个）"),
        .init(id: "reinforced_concrete_encasement_m3", label: "钢筋混凝土包封（立方米）"),
        .init(id: "concrete_road_break_restore_m2", label: "破复混凝土路面（平方米）"),
        .init(id: "asphalt_road_break_restore_m2", label: "破复沥青路面（平方米）"),
        .init(id: "duct_cable_laying_below_96core_km", label: "管道放缆 96 芯以下（公里）"),
        .init(id: "duct_cable_laying_96core_or_more_km", label: "管道放缆 96 芯以上（公里）"),
        .init(id: "direct_buried_reorganization_km", label: "直埋整治（公里）"),
        .init(id: "add_marker_stone_count", label: "增加标石（个）"),
        .init(id: "fiber_splicing_core_count", label: "光缆熔纤（芯）"),
        .init(id: "cement_encasement_m3", label: "水泥包封（立方米）"),
        .init(id: "steel_pipe_protection_m", label: "钢管保护（米）"),
        .init(id: "slope_repair_m3", label: "护坡修整（立方米）"),
        .init(id: "relocate_cross_connect_box_count", label: "搬迁光交箱（座）")
    ]
}

struct CoordinateText: Equatable {
    let longitude: String
    let latitude: String
}

enum CoordinateTransform {
    static func gcj02ToWGS84(lng: Double, lat: Double) -> (lng: Double, lat: Double) {
        let converted = AMapNavigation.wgs84ToGCJ02(lng: lng, lat: lat)
        return (
            lng: lng * 2 - converted.lng,
            lat: lat * 2 - converted.lat
        )
    }
}

struct PointFormView: View {
    let existingPoint: PointDTO?
    let mode: ViewMode
    @ObservedObject var points: PointsStore
    @ObservedObject var session: SessionStore
    let onSaved: () -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var draft: PointDraft
    @State private var longitudeText: String
    @State private var latitudeText: String
    @State private var workloadText: [String: String]
    @State private var isSaving = false
    @State private var isParsingWatermark = false
    @State private var errorMessage: String?
    @State private var pendingBeforeMedia: [MediaPayload] = []
    @State private var createdPointAfterPartialSave: PointDTO?
    @State private var convertsGCJToWGS84 = false
    @State private var gcjOriginalCoordinateText: CoordinateText?
    @StateObject private var locationProvider = MapLocationProvider()

    init(
        existingPoint: PointDTO? = nil,
        mode: ViewMode,
        points: PointsStore,
        session: SessionStore,
        onSaved: @escaping () -> Void = {}
    ) {
        self.existingPoint = existingPoint
        self.mode = mode
        self.points = points
        self.session = session
        self.onSaved = onSaved
        var initial = existingPoint.map { PointDraft(point: $0) } ?? PointDraft(
            name: "",
            lng: nil,
            lat: nil
        )
        if existingPoint == nil {
            initial.region = session.user?.defaultRegion ?? ""
        }
        _draft = State(initialValue: initial)
        _longitudeText = State(initialValue: initial.lng.map { String($0) } ?? "")
        _latitudeText = State(initialValue: initial.lat.map { String($0) } ?? "")
        _workloadText = State(initialValue: initial.acceptanceWorkload.mapValues { String($0) })
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("基本信息") {
                    TextField("点位名称", text: $draft.name)
                    TextField("上报人", text: $draft.reporter)
                    TextField("备注", text: $draft.remark, axis: .vertical)
                        .lineLimit(2...5)
                }

                if existingPoint == nil {
                    newPointMediaSection
                }

                statusSection

                Section("位置") {
                    HStack {
                        TextField("经度（-180 至 180）", text: $longitudeText)
                            .keyboardType(.numbersAndPunctuation)
                            .onChange(of: longitudeText) { draft.lng = Double(longitudeText) }
                        if existingPoint == nil {
                            CurrentLocationFillButton(isLocating: locationProvider.isLocating) {
                                locationProvider.focusOnCurrentLocation()
                            }
                        }
                    }
                    TextField("纬度（-90 至 90）", text: $latitudeText)
                        .keyboardType(.numbersAndPunctuation)
                        .onChange(of: latitudeText) { draft.lat = Double(latitudeText) }
                    if existingPoint == nil {
                        Toggle("GCJ-02 转 WGS84", isOn: Binding(
                            get: { convertsGCJToWGS84 },
                            set: { setGCJConversionEnabled($0) }
                        ))
                    }
                    if session.user?.role == .admin {
                        TextField("区域", text: $draft.region)
                    }
                }

                if existingPoint != nil {
                    Section("可见范围") {
                        Toggle("施工模式可见", isOn: optionalBoolBinding(\.visibleInConstruction, fallback: true))
                        Toggle("验收模式可见", isOn: optionalBoolBinding(\.visibleInAcceptance, fallback: false))
                    }
                }

                if mode == .acceptance {
                    Section("验收工作量") {
                        ForEach(AcceptanceWorkloadField.all) { field in
                            HStack {
                                Text(field.label)
                                    .font(.subheadline)
                                Spacer(minLength: 12)
                                TextField("0", text: workloadBinding(field.id))
                                    .keyboardType(.decimalPad)
                                    .multilineTextAlignment(.trailing)
                                    .frame(width: 88)
                            }
                        }
                    }
                }

                if let message = errorMessage ?? locationProvider.errorMessage ?? validationMessage {
                    Section {
                        Text(message)
                            .foregroundStyle(.red)
                    }
                }
            }
            .navigationTitle(existingPoint == nil ? "新增点位" : "编辑点位")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(isSaving ? "保存中…" : "保存") {
                        Task { await save() }
                    }
                    .disabled(isSaving || validationMessage != nil)
                }
            }
            .onChange(of: locationProvider.location) { location in
                guard existingPoint == nil, let location else { return }
                fillCoordinates(with: location.coordinate)
            }
        }
    }

    @ViewBuilder
    private var newPointMediaSection: some View {
        Section {
            if pendingBeforeMedia.count < beforeMediaLimit {
                HStack(spacing: 10) {
                    MediaPicker(
                        title: "水印照片添加",
                        allowsVideos: false,
                        maxSelectionCount: 1,
                        showsCamera: false,
                        compressesImages: true
                    ) { payloads in
                        if let payload = payloads.first {
                            Task { await parseWatermark(payload) }
                        }
                    }
                    .frame(maxWidth: .infinity)

                    MediaPicker(
                        title: "图库照片添加",
                        allowsVideos: false,
                        maxSelectionCount: remainingBeforeMediaSlots,
                        showsCamera: false,
                        compressesImages: true
                    ) { payloads in
                        appendBeforeMedia(payloads)
                    }
                    .frame(maxWidth: .infinity)

                    MediaPicker(
                        title: "拍照添加",
                        allowsVideos: false,
                        maxSelectionCount: 1,
                        showsLibrary: false,
                        showsCamera: true,
                        cameraTitle: "拍照添加",
                        compressesImages: true
                    ) { payloads in
                        appendBeforeMedia(payloads)
                    }
                    .frame(maxWidth: .infinity)
                }
                .font(.caption)
                .buttonStyle(.bordered)
                .controlSize(.small)
            } else {
                Text("已达到整改前照片上限")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            if isParsingWatermark {
                HStack {
                    ProgressView()
                    Text("正在识别名称和坐标…")
                }
            }

            if !pendingBeforeMedia.isEmpty {
                HStack {
                    Label("待上传照片 \(pendingBeforeMedia.count) 张", systemImage: "photo.stack")
                    Spacer()
                    Button("清空") {
                        pendingBeforeMedia.removeAll()
                    }
                }
                .font(.caption)
            }
        } header: {
            Text("照片添加")
        } footer: {
            Text("水印照片会识别名称和坐标；拍照或图库照片会在保存点位后上传为整改前照片。")
        }
    }

    @ViewBuilder
    private var statusSection: some View {
        Section(mode == .construction ? "施工状态" : "验收状态") {
            if mode == .construction {
                Picker("进度", selection: $draft.color) {
                    ForEach(points.bootstrap?.statuses.constructionOrder ?? BootstrapStatuses.fallback.constructionOrder, id: \.self) { key in
                        Text((points.bootstrap?.statuses ?? .fallback).constructionLabels[key] ?? key).tag(key)
                    }
                }
                Picker("派单", selection: $draft.urgency) {
                    ForEach(points.urgencyKeys, id: \.self) { key in
                        Text(points.urgencyLabel(for: key)).tag(key)
                    }
                }
            } else if existingPoint == nil {
                LabeledContent("验收状态", value: "待验收")
            } else {
                Picker("验收状态", selection: $draft.acceptanceStatus) {
                    ForEach(points.bootstrap?.statuses.acceptanceOrder ?? BootstrapStatuses.fallback.acceptanceOrder, id: \.self) { key in
                        Text((points.bootstrap?.statuses ?? .fallback).acceptanceLabels[key] ?? key).tag(key)
                    }
                }
            }
        }
    }

    private var parsedWorkload: [String: Double]? {
        var values: [String: Double] = [:]
        for (key, raw) in workloadText {
            let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if text.isEmpty { continue }
            guard text.range(of: #"^\d+(?:\.\d{1,3})?$"#, options: .regularExpression) != nil,
                  let value = Double(text), value.isFinite, (0...9_999.999).contains(value) else {
                return nil
            }
            values[key] = value
        }
        return values
    }

    private var beforeMediaLimit: Int {
        (points.bootstrap?.limits ?? .fallback).limit(for: .before)
    }

    private var remainingBeforeMediaSlots: Int {
        max(1, beforeMediaLimit - pendingBeforeMedia.count)
    }

    private var validationMessage: String? {
        guard draft.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false else {
            return "请输入点位名称"
        }
        guard let lng = Double(longitudeText), lng.isFinite, (-180...180).contains(lng),
              let lat = Double(latitudeText), lat.isFinite, (-90...90).contains(lat) else {
            return "请输入有效经纬度"
        }
        if mode == .acceptance, parsedWorkload == nil {
            return "工作量须为 0–9999.999，最多三位小数"
        }
        return nil
    }

    private func workloadBinding(_ key: String) -> Binding<String> {
        Binding(
            get: { workloadText[key] ?? "" },
            set: { workloadText[key] = $0 }
        )
    }

    private func optionalBoolBinding(
        _ keyPath: WritableKeyPath<PointDraft, Bool?>,
        fallback: Bool
    ) -> Binding<Bool> {
        Binding(
            get: { draft[keyPath: keyPath] ?? fallback },
            set: { draft[keyPath: keyPath] = $0 }
        )
    }

    private func save() async {
        guard validationMessage == nil else { return }
        draft.lng = Double(longitudeText)
        draft.lat = Double(latitudeText)
        draft.acceptanceWorkload = parsedWorkload ?? [:]
        if draft.region.isEmpty {
            draft.region = session.user?.defaultRegion ?? ""
        }

        isSaving = true
        errorMessage = nil
        do {
            let input = try draft.makeInput()
            if let existingPoint {
                _ = try await points.update(id: existingPoint.id, input: input)
            } else {
                let savedPoint: PointDTO
                if let createdPointAfterPartialSave {
                    savedPoint = try await points.update(id: createdPointAfterPartialSave.id, input: input)
                } else {
                    savedPoint = try await points.create(input)
                }
                createdPointAfterPartialSave = savedPoint
                try await uploadPendingBeforeMedia(pointID: savedPoint.id)
            }
            onSaved()
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
        }
        isSaving = false
    }

    private func setGCJConversionEnabled(_ enabled: Bool) {
        guard enabled != convertsGCJToWGS84 else { return }

        if enabled {
            guard let lng = Double(longitudeText), lng.isFinite,
                  let lat = Double(latitudeText), lat.isFinite else {
                errorMessage = "请输入有效经纬度后再转换"
                convertsGCJToWGS84 = false
                return
            }

            gcjOriginalCoordinateText = CoordinateText(longitude: longitudeText, latitude: latitudeText)
            let converted = CoordinateTransform.gcj02ToWGS84(lng: lng, lat: lat)
            longitudeText = formatCoordinate(converted.lng)
            latitudeText = formatCoordinate(converted.lat)
            draft.lng = converted.lng
            draft.lat = converted.lat
            errorMessage = nil
            convertsGCJToWGS84 = true
            return
        }

        if let original = gcjOriginalCoordinateText {
            longitudeText = original.longitude
            latitudeText = original.latitude
            draft.lng = Double(original.longitude)
            draft.lat = Double(original.latitude)
        }
        gcjOriginalCoordinateText = nil
        convertsGCJToWGS84 = false
    }

    private func formatCoordinate(_ value: Double) -> String {
        String(format: "%.6f", value)
    }

    private func fillCoordinates(with coordinate: CLLocationCoordinate2D) {
        gcjOriginalCoordinateText = nil
        convertsGCJToWGS84 = false
        longitudeText = formatCoordinate(coordinate.longitude)
        latitudeText = formatCoordinate(coordinate.latitude)
        draft.lng = Double(longitudeText)
        draft.lat = Double(latitudeText)
        errorMessage = nil
    }

    private func appendBeforeMedia(_ payloads: [MediaPayload]) {
        let limits = points.bootstrap?.limits ?? .fallback
        var accepted = pendingBeforeMedia
        for payload in payloads {
            if let error = MediaValidator.validate(
                payload,
                stage: .before,
                existingCount: accepted.count,
                limits: limits
            ) {
                errorMessage = error.localizedDescription
            } else {
                accepted.append(payload)
            }
        }
        pendingBeforeMedia = accepted
    }

    private func uploadPendingBeforeMedia(pointID: String) async throws {
        guard !pendingBeforeMedia.isEmpty else { return }
        while let payload = pendingBeforeMedia.first {
            _ = try await points.uploadMedia(pointID: pointID, stage: .before, payload: payload)
            pendingBeforeMedia.removeFirst()
        }
        await points.refresh()
    }

    private func parseWatermark(_ payload: MediaPayload) async {
        let limits = points.bootstrap?.limits ?? .fallback
        guard payload.data.count <= limits.imageMB * 1_024 * 1_024 else {
            errorMessage = MediaValidationError.fileTooLarge(maxMB: limits.imageMB).localizedDescription
            return
        }
        isParsingWatermark = true
        errorMessage = nil
        do {
            let result = try await points.parseWatermark(payload)
            guard result.success else {
                throw APIError.validation("未能识别水印信息")
            }
            gcjOriginalCoordinateText = nil
            convertsGCJToWGS84 = false
            draft.name = result.name
            draft.lng = result.lng
            draft.lat = result.lat
            longitudeText = String(result.lng)
            latitudeText = String(result.lat)
            appendBeforeMedia([payload])
        } catch {
            errorMessage = error.localizedDescription
        }
        isParsingWatermark = false
    }
}

private struct CurrentLocationFillButton: View {
    let isLocating: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            if isLocating {
                ProgressView()
                    .controlSize(.small)
            } else {
                Label("当前位置", systemImage: "location.fill")
                    .labelStyle(.iconOnly)
            }
        }
        .disabled(isLocating)
        .accessibilityLabel("获取当前位置")
    }
}
