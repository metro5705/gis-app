import Foundation
import CoreLocation
import MapKit
import SwiftUI

struct MarkerStyle: Equatable {
    let outerHex: String
    let innerHex: String

    static func resolve(key: String, colors: [String: MarkerColor]) -> MarkerStyle {
        guard let color = colors[key] else {
            return MarkerStyle(outerHex: "#6B7280", innerHex: "#D1D5DB")
        }
        return MarkerStyle(outerHex: color.outer, innerHex: color.inner)
    }

    static func markerKey(
        for point: PointDTO,
        mode: ViewMode,
        rules: [MarkerRule]
    ) -> String {
        if let rule = rules.first(where: { matches($0, point: point) }) {
            return rule.markerKey
        }

        if mode == .acceptance {
            return [
                "pending_acceptance": "yellow",
                "rectification_required": "orange",
                "accepted": "green"
            ][point.acceptanceStatus] ?? "yellow"
        }

        switch point.color {
        case "green": return "green"
        case "temporary": return "blue"
        case "red": return "gray"
        case "yellow", "blue":
            let urgencyMarkers = ["urgent": "magenta", "important": "orange", "minor": "yellow"]
            return urgencyMarkers[point.urgency] ?? "yellow"
        default: return "orange"
        }
    }

    private static func matches(_ rule: MarkerRule, point: PointDTO) -> Bool {
        guard rule.enabled, !rule.conditions.isEmpty else { return false }
        let results = rule.conditions.map { condition -> Bool in
            let actual: String
            switch condition.field {
            case "color": actual = point.color
            case "urgency": actual = point.urgency
            case "acceptance_status": actual = point.acceptanceStatus
            default: return false
            }
            return actual.caseInsensitiveCompare(condition.value) == .orderedSame
        }
        return rule.logic == "or" ? results.contains(true) : !results.contains(false)
    }
}

struct MapInitialViewport: Equatable {
    static let zoomLevel = 12
    static let fallbackLongitude = 111.9409
    static let fallbackLatitude = 25.5859

    let longitude: Double
    let latitude: Double
    let zoom: Int

    static func forDefaultRegion(_ region: String?) -> MapInitialViewport {
        let center = centersByRegion[region?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""] ??
            (longitude: fallbackLongitude, latitude: fallbackLatitude)
        return MapInitialViewport(
            longitude: center.longitude,
            latitude: center.latitude,
            zoom: zoomLevel
        )
    }

    var region: MKCoordinateRegion {
        MKCoordinateRegion(center: coordinate, span: coordinateSpan)
    }

    private var coordinate: CLLocationCoordinate2D {
        CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
    }

    private var coordinateSpan: MKCoordinateSpan {
        let delta = 360.0 / pow(2.0, Double(zoom))
        return MKCoordinateSpan(latitudeDelta: delta, longitudeDelta: delta)
    }

    private static let centersByRegion: [String: (longitude: Double, latitude: Double)] = [
        "冷水滩": (111.592270, 26.461295),
        "祁阳": (111.840250, 26.579601),
        "零陵": (111.631301, 26.221243),
        "东安": (111.327850, 26.394626),
        "双牌": (111.671614, 25.964179),
        "道县": (111.612163, 25.530327),
        "宁远": (fallbackLongitude, fallbackLatitude),
        "新田": (112.215206, 25.907248),
        "蓝山": (112.207641, 25.373102),
        "江永": (111.355306, 25.277857),
        "江华": (111.591148, 25.188975)
    ]
}

struct MapUserCoordinate: Equatable {
    let latitude: Double
    let longitude: Double

    init(coordinate: CLLocationCoordinate2D) {
        latitude = coordinate.latitude
        longitude = coordinate.longitude
    }

    var coordinate: CLLocationCoordinate2D {
        CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
    }
}

final class MapLocationProvider: NSObject, ObservableObject, CLLocationManagerDelegate {
    @Published private(set) var location: MapUserCoordinate?
    @Published private(set) var isLocating = false
    @Published var errorMessage: String?

    private let manager = CLLocationManager()

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
    }

    func focusOnCurrentLocation() {
        errorMessage = nil
        switch manager.authorizationStatus {
        case .notDetermined:
            isLocating = true
            manager.requestWhenInUseAuthorization()
        case .authorizedAlways, .authorizedWhenInUse:
            requestLocation()
        case .denied, .restricted:
            isLocating = false
            errorMessage = "请在系统设置中允许定位权限"
        @unknown default:
            isLocating = false
            errorMessage = "无法获取当前位置"
        }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard isLocating else { return }
        switch manager.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse:
            requestLocation()
        case .denied, .restricted:
            isLocating = false
            errorMessage = "请在系统设置中允许定位权限"
        default:
            break
        }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        isLocating = false
        guard let coordinate = locations.last?.coordinate else { return }
        location = MapUserCoordinate(coordinate: coordinate)
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        isLocating = false
        errorMessage = "无法获取当前位置"
    }

    private func requestLocation() {
        isLocating = true
        manager.requestLocation()
    }
}

enum MarkerGeometry {
    static let outerCircleSize: CGFloat = 17
    static let innerCircleSize: CGFloat = 5
    static let innerCircleOffsetX: CGFloat = 4
    static let innerCircleOffsetY: CGFloat = 3
    static let stemWidth: CGFloat = 3
    static let stemHeight: CGFloat = 17
    static let markerOverlap: CGFloat = 2
    static let labelSpacing: CGFloat = 2
    static let markerHeight: CGFloat = outerCircleSize + stemHeight - markerOverlap
    static let labelHeight: CGFloat = 18
    static let labeledHeight: CGFloat = markerHeight + labelSpacing + labelHeight

    static func annotationAnchor(showsLabel: Bool) -> UnitPoint {
        showsLabel ? UnitPoint(x: 0.5, y: markerHeight / labeledHeight) : .bottom
    }
}

enum MapZoomLevel {
    static func value(for region: MKCoordinateRegion) -> Double {
        let delta = max(region.span.longitudeDelta, .leastNonzeroMagnitude)
        return log2(360.0 / delta)
    }
}

enum MapLabelVisibility {
    static let fallbackThreshold = 11

    static func isVisible(zoom: Double, display: MapDisplay?) -> Bool {
        if display?.alwaysShowLabels == true {
            return true
        }
        let threshold = display?.labelHideZoomThreshold ?? fallbackThreshold
        return zoom > Double(threshold)
    }
}

enum MapViewportFilter {
    static let fallbackThreshold = 150
    private static let paddingMultiplier = 1.5

    static func points(_ points: [PointDTO], in region: MKCoordinateRegion?, display: MapDisplay?) -> [PointDTO] {
        let threshold = display?.viewportCullingThreshold ?? fallbackThreshold
        guard points.count > threshold, let region else { return points }

        let halfLatitude = region.span.latitudeDelta * paddingMultiplier / 2
        let halfLongitude = region.span.longitudeDelta * paddingMultiplier / 2
        let minLatitude = region.center.latitude - halfLatitude
        let maxLatitude = region.center.latitude + halfLatitude
        let minLongitude = region.center.longitude - halfLongitude
        let maxLongitude = region.center.longitude + halfLongitude

        return points.filter { point in
            let coordinate = point.coordinate
            return (minLatitude...maxLatitude).contains(coordinate.latitude) &&
                (minLongitude...maxLongitude).contains(coordinate.longitude)
        }
    }
}

enum PointAnnotationTitle {
    static func mapKitTitle(for _: PointDTO) -> String {
        ""
    }
}

struct MapScreen: View {
    @ObservedObject var points: PointsStore
    @ObservedObject var session: SessionStore

    @State private var position: MapCameraPosition = .automatic
    @State private var currentZoom = Double(MapInitialViewport.zoomLevel)
    @State private var isPresentingFilters = false
    @State private var isCreatingPoint = false
    @State private var appliedDefaultRegion: String?
    @State private var visibleRegion: MKCoordinateRegion?
    @StateObject private var locationProvider = MapLocationProvider()
    @FocusState private var isSearchFocused: Bool
    @Namespace private var mapScope

    private var renderedPoints: [PointDTO] {
        MapViewportFilter.points(
            points.visiblePoints,
            in: visibleRegion,
            display: points.bootstrap?.settings.mapDisplay
        )
    }

    private var showsMapLabels: Bool {
        MapLabelVisibility.isVisible(
            zoom: currentZoom,
            display: points.bootstrap?.settings.mapDisplay
        )
    }

    var body: some View {
        Map(position: $position, selection: $points.selectedPointID, scope: mapScope) {
            ForEach(renderedPoints) { point in
                Annotation(
                    PointAnnotationTitle.mapKitTitle(for: point),
                    coordinate: point.coordinate,
                    anchor: MarkerGeometry.annotationAnchor(showsLabel: showsMapLabels)
                ) {
                    PointMarker(
                        point: point,
                        mode: points.mode,
                        colors: points.markerColors,
                        rules: points.bootstrap?.settings.markerRules ?? [],
                        showsLabel: showsMapLabels
                    )
                    .equatable()
                }
                .tag(point.id)
            }
            UserAnnotation()
        }
        .mapStyle(.standard)
        .simultaneousGesture(
            TapGesture().onEnded {
                isSearchFocused = false
            }
        )
        .onMapCameraChange(frequency: .onEnd) { context in
            currentZoom = MapZoomLevel.value(for: context.region)
            visibleRegion = context.region
        }
        .safeAreaInset(edge: .top) {
            PointControlBar(
                points: points,
                canUseAcceptanceMode: session.canUseAcceptanceMode,
                 isSearchFocused: $isSearchFocused
            ) {
                isPresentingFilters = true
            }
        }
        .overlay(alignment: .bottom) {
            if let error = points.errorMessage ?? locationProvider.errorMessage {
                Text(error)
                    .font(.footnote)
                    .foregroundStyle(.white)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 9)
                    .background(.red.opacity(0.9), in: Capsule())
                    .padding(.bottom, 12)
            }
        }
        .overlay(alignment: .bottomTrailing) {
            VStack(spacing: 12) {
                LocationFocusButton(isLocating: locationProvider.isLocating) {
                    isSearchFocused = false
                    locationProvider.focusOnCurrentLocation()
                }
                if session.canCreate(in: points.mode) {
                    Button {
                        isSearchFocused = false
                        isCreatingPoint = true
                    } label: {
                        Image(systemName: "plus")
                            .font(.title2.bold())
                            .foregroundStyle(.white)
                            .frame(width: 54, height: 54)
                            .background(.tint, in: Circle())
                            .shadow(radius: 4, y: 2)
                    }
                    .accessibilityLabel("新增点位")
                }
            }
            .padding(.trailing, 18)
            .padding(.bottom, 22)
        }
        .mapScope(mapScope)
        .sheet(isPresented: $isPresentingFilters) {
            PointFilterSheet(points: points)
                .presentationDetents([.medium, .large])
        }
        .sheet(isPresented: $isCreatingPoint) {
            PointFormView(mode: points.mode, points: points, session: session)
        }
        .onAppear {
            applyInitialViewportIfNeeded(for: session.user?.defaultRegion)
        }
        .onChange(of: session.user?.defaultRegion) {
            applyInitialViewportIfNeeded(for: session.user?.defaultRegion)
        }
        .onChange(of: locationProvider.location) { location in
            guard let location else { return }
            focusMap(on: location.coordinate)
        }
    }

    private func applyInitialViewportIfNeeded(for defaultRegion: String?) {
        let normalizedRegion = defaultRegion?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard appliedDefaultRegion != normalizedRegion else { return }
        let viewport = MapInitialViewport.forDefaultRegion(defaultRegion)
        position = .region(viewport.region)
        visibleRegion = viewport.region
        appliedDefaultRegion = normalizedRegion
    }

    private func focusMap(on coordinate: CLLocationCoordinate2D) {
        let span = visibleRegion?.span ?? MapInitialViewport.forDefaultRegion(session.user?.defaultRegion).region.span
        let region = MKCoordinateRegion(center: coordinate, span: span)
        position = .region(region)
        visibleRegion = region
    }

}

private struct LocationFocusButton: View {
    let isLocating: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Group {
                if isLocating {
                    ProgressView()
                        .controlSize(.small)
                } else {
                    Image(systemName: "location.fill")
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(.blue)
                }
            }
            .frame(width: 44, height: 44)
            .background(.regularMaterial, in: Circle())
            .shadow(radius: 3, y: 1)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("定位到当前位置")
    }
}

struct PointControlBar: View {
    @ObservedObject var points: PointsStore
    let canUseAcceptanceMode: Bool
    let isSearchFocused: FocusState<Bool>.Binding
    let showFilters: () -> Void

    var body: some View {
        VStack(spacing: 8) {
            Picker("模式", selection: $points.mode) {
                Text("施工").tag(ViewMode.construction)
                if canUseAcceptanceMode {
                    Text("验收").tag(ViewMode.acceptance)
                }
            }
            .pickerStyle(.segmented)
            .onChange(of: points.mode) {
                Task { await points.refresh() }
            }
            .simultaneousGesture(
                TapGesture().onEnded {
                    isSearchFocused.wrappedValue = false
                }
            )

            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass")
                    .foregroundStyle(.secondary)
                TextField("搜索点位、上报人或状态", text: $points.searchText)
                    .textFieldStyle(.plain)
                    .focused(isSearchFocused)
                Button {
                    isSearchFocused.wrappedValue = false
                    showFilters()
                } label: {
                    Label("筛选", systemImage: "line.3.horizontal.decrease.circle")
                        .labelStyle(.iconOnly)
                        .overlay(alignment: .topTrailing) {
                            if activeFilterCount > 0 {
                                Text("\(activeFilterCount)")
                                    .font(.caption2.bold())
                                    .foregroundStyle(.white)
                                    .padding(4)
                                    .background(.red, in: Circle())
                                    .offset(x: 7, y: -7)
                            }
                        }
                }
                Button {
                    isSearchFocused.wrappedValue = false
                    Task { await points.refresh() }
                } label: {
                    if points.isLoading {
                        ProgressView()
                    } else {
                        Image(systemName: "arrow.clockwise")
                    }
                }
                .disabled(points.isLoading)
            }
        }
        .padding(10)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
        .padding(.horizontal)
        .padding(.top, 6)
    }

    private var activeFilterCount: Int {
        points.selectedColors.count + points.selectedUrgencies.count
    }
}

struct PointFilterSheet: View {
    @ObservedObject var points: PointsStore
    @Environment(\.dismiss) private var dismiss
    @State private var colors: Set<String>
    @State private var urgencies: Set<String>

    init(points: PointsStore) {
        self.points = points
        _colors = State(initialValue: points.selectedColors)
        _urgencies = State(initialValue: points.selectedUrgencies)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section(points.mode == .construction ? "进度状态" : "验收状态") {
                    ForEach(points.statusKeys, id: \.self) { key in
                        Toggle(points.statusLabel(for: key), isOn: selectionBinding(key, in: $colors))
                    }
                }

                if points.mode == .construction {
                    Section("派单状态") {
                        ForEach(points.urgencyKeys, id: \.self) { key in
                            Toggle(points.urgencyLabel(for: key), isOn: selectionBinding(key, in: $urgencies))
                        }
                    }
                }
            }
            .navigationTitle("筛选")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("清空") {
                        colors.removeAll()
                        urgencies.removeAll()
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("应用") {
                        points.selectedColors = colors
                        points.selectedUrgencies = points.mode == .construction ? urgencies : []
                        Task {
                            await points.refresh()
                            dismiss()
                        }
                    }
                }
            }
        }
    }

    private func selectionBinding(_ key: String, in selection: Binding<Set<String>>) -> Binding<Bool> {
        Binding(
            get: { selection.wrappedValue.contains(key) },
            set: { isSelected in
                if isSelected {
                    selection.wrappedValue.insert(key)
                } else {
                    selection.wrappedValue.remove(key)
                }
            }
        )
    }
}

private struct PointMarker: View, Equatable {
    let point: PointDTO
    let mode: ViewMode
    let colors: [String: MarkerColor]
    let rules: [MarkerRule]
    let showsLabel: Bool

    static func == (lhs: PointMarker, rhs: PointMarker) -> Bool {
        lhs.point.id == rhs.point.id &&
            lhs.point.name == rhs.point.name &&
            lhs.point.color == rhs.point.color &&
            lhs.point.urgency == rhs.point.urgency &&
            lhs.point.acceptanceStatus == rhs.point.acceptanceStatus &&
            lhs.mode == rhs.mode &&
            lhs.colors == rhs.colors &&
            lhs.rules == rhs.rules &&
            lhs.showsLabel == rhs.showsLabel
    }

    var body: some View {
        VStack(spacing: MarkerGeometry.labelSpacing) {
            markerGraphic
            if showsLabel {
                label
            }
        }
        .accessibilityLabel(point.name)
    }

    private var markerGraphic: some View {
        VStack(spacing: -MarkerGeometry.markerOverlap) {
            ZStack(alignment: .topLeading) {
                Circle()
                    .fill(Color(hex: style.outerHex))
                    .frame(width: MarkerGeometry.outerCircleSize, height: MarkerGeometry.outerCircleSize)
                Circle()
                    .fill(Color(hex: style.innerHex).opacity(0.65))
                    .frame(width: MarkerGeometry.innerCircleSize, height: MarkerGeometry.innerCircleSize)
                    .offset(x: MarkerGeometry.innerCircleOffsetX, y: MarkerGeometry.innerCircleOffsetY)
            }
            Capsule()
                .fill(Color(red: 0.24, green: 0.42, blue: 0.47))
                .frame(width: MarkerGeometry.stemWidth, height: MarkerGeometry.stemHeight)
        }
        .shadow(color: .black.opacity(0.22), radius: 3, y: 2)
    }

    @ViewBuilder
    private var label: some View {
        if showsLabel {
            Text(point.name)
                .font(.caption2.weight(.semibold))
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
                .padding(.horizontal, 5)
                .frame(height: MarkerGeometry.labelHeight)
                .background(.regularMaterial, in: Capsule())
        }
    }

    private var style: MarkerStyle {
        let key = MarkerStyle.markerKey(for: point, mode: mode, rules: rules)
        return MarkerStyle.resolve(key: key, colors: colors)
    }
}

extension PointDTO {
    var coordinate: CLLocationCoordinate2D {
        let converted = AMapNavigation.wgs84ToGCJ02(lng: lng, lat: lat)
        return CLLocationCoordinate2D(latitude: converted.lat, longitude: converted.lng)
    }
}

private extension Color {
    init(hex: String) {
        let value = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        guard value.count == 6, let number = UInt64(value, radix: 16) else {
            self = .gray
            return
        }
        self.init(
            .sRGB,
            red: Double((number >> 16) & 0xff) / 255,
            green: Double((number >> 8) & 0xff) / 255,
            blue: Double(number & 0xff) / 255,
            opacity: 1
        )
    }
}
