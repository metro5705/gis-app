import MapKit
import XCTest
@testable import HazardManagement

final class PointPresentationTests: XCTestCase {
    func testMarkerStyleUsesBootstrapColorAndStableFallback() {
        let colors = ["yellow": MarkerColor(outer: "#F0C830", inner: "#F5DC60")]

        XCTAssertEqual(
            MarkerStyle.resolve(key: "yellow", colors: colors),
            MarkerStyle(outerHex: "#F0C830", innerHex: "#F5DC60")
        )
        XCTAssertEqual(
            MarkerStyle.resolve(key: "unknown", colors: [:]),
            MarkerStyle(outerHex: "#6B7280", innerHex: "#D1D5DB")
        )
    }

    func testDefaultMarkerKeyMatchesWebFallbackRules() {
        XCTAssertEqual(MarkerStyle.markerKey(for: .fixture(color: "green"), mode: .construction, rules: []), "green")
        XCTAssertEqual(
            MarkerStyle.markerKey(for: .fixture(color: "yellow", urgency: "important"), mode: .construction, rules: []),
            "orange"
        )
        XCTAssertEqual(
            MarkerStyle.markerKey(for: .fixture(acceptanceStatus: "rectification_required"), mode: .acceptance, rules: []),
            "orange"
        )
    }

    func testInitialViewportUsesUsersDefaultRegionAtZoomTwelve() {
        let viewport = MapInitialViewport.forDefaultRegion("冷水滩")

        XCTAssertEqual(viewport.longitude, 111.592270, accuracy: 0.000001)
        XCTAssertEqual(viewport.latitude, 26.461295, accuracy: 0.000001)
        XCTAssertEqual(viewport.zoom, 12)
        XCTAssertEqual(MapInitialViewport.zoomLevel, 12)
    }

    func testInitialViewportFallsBackForUnknownRegion() {
        let viewport = MapInitialViewport.forDefaultRegion("未知区域")

        XCTAssertEqual(viewport.longitude, MapInitialViewport.fallbackLongitude, accuracy: 0.000001)
        XCTAssertEqual(viewport.latitude, MapInitialViewport.fallbackLatitude, accuracy: 0.000001)
    }

    func testMapKitAnnotationTitleIsEmptySoOnlyCustomLabelRenders() {
        XCTAssertEqual(PointAnnotationTitle.mapKitTitle(for: .fixture(name: "点位 A")), "")
    }

    func testPointCoordinateUsesGCJProjectionForStoredWGS84Point() {
        let coordinate = PointDTO.fixture().coordinate

        XCTAssertEqual(coordinate.latitude, 39.909403, accuracy: 0.000001)
        XCTAssertEqual(coordinate.longitude, 116.403243, accuracy: 0.000001)
    }

    func testMapLabelVisibilityUsesConfigurableZoomThreshold() {
        var display = MapDisplay()
        display.labelHideZoomThreshold = 11

        XCTAssertFalse(MapLabelVisibility.isVisible(zoom: 11, display: display))
        XCTAssertTrue(MapLabelVisibility.isVisible(zoom: 11.1, display: display))

        display.labelHideZoomThreshold = 13
        XCTAssertFalse(MapLabelVisibility.isVisible(zoom: 13, display: display))
        XCTAssertTrue(MapLabelVisibility.isVisible(zoom: 13.1, display: display))
    }

    func testMapViewportFilterCullsOnlyWhenPointCountExceedsThreshold() {
        var display = MapDisplay()
        display.viewportCullingThreshold = 2
        let region = MKCoordinateRegion(
            center: CLLocationCoordinate2D(latitude: 26, longitude: 111),
            span: MKCoordinateSpan(latitudeDelta: 1, longitudeDelta: 1)
        )
        let inside = PointDTO.fixture(id: "inside", lng: 111.1, lat: 26.1)
        let alsoInside = PointDTO.fixture(id: "also-inside", lng: 110.9, lat: 25.9)
        let outside = PointDTO.fixture(id: "outside", lng: 120, lat: 35)

        XCTAssertEqual(
            MapViewportFilter.points([inside, outside], in: region, display: display).map(\.id),
            ["inside", "outside"]
        )
        XCTAssertEqual(
            MapViewportFilter.points([inside, alsoInside, outside], in: region, display: display).map(\.id),
            ["inside", "also-inside"]
        )
    }

    func testMapViewportFilterUsesProjectedMapCoordinates() {
        var display = MapDisplay()
        display.viewportCullingThreshold = 0
        let point = PointDTO.fixture()
        let region = MKCoordinateRegion(
            center: CLLocationCoordinate2D(latitude: 39.909403, longitude: 116.403243),
            span: MKCoordinateSpan(latitudeDelta: 0.001, longitudeDelta: 0.001)
        )

        XCTAssertEqual(
            MapViewportFilter.points([point], in: region, display: display).map(\.id),
            [point.id]
        )
    }

    func testAmapNavigationURLUsesGCJCoordinates() throws {
        let point = PointDTO.fixture(name: "导航点")
        let url = try XCTUnwrap(AMapNavigation.url(for: point))

        XCTAssertEqual(url.scheme, "iosamap")
        XCTAssertEqual(url.host, "navi")

        let components = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false))
        let query = Dictionary(uniqueKeysWithValues: (components.queryItems ?? []).map {
            ($0.name, $0.value ?? "")
        })
        XCTAssertEqual(query["sourceApplication"], "HazardManagement")
        XCTAssertEqual(query["poiname"], "导航点")
        XCTAssertEqual(query["lat"], "39.909403")
        XCTAssertEqual(query["lon"], "116.403243")
        XCTAssertEqual(query["dev"], "0")
        XCTAssertEqual(query["style"], "2")
    }

    func testMediaURLCannotEscapeConfiguredServer() {
        let baseURL = URL(string: "http://192.168.1.20:3000")!
        let builder = MediaURLBuilder(baseURL: baseURL)

        XCTAssertEqual(
            builder.url(filename: "现场 photo.jpg")?.absoluteString,
            "http://192.168.1.20:3000/uploads/%E7%8E%B0%E5%9C%BA%20photo.jpg"
        )
        for unsafe in ["../secret", "folder/file.jpg", #"folder\file.jpg"#, "%2Fetc%2Fpasswd", ""] {
            XCTAssertNil(builder.url(filename: unsafe), unsafe)
        }
    }
}
