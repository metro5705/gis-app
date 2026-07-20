const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const iosRoot = path.join(__dirname, '..', 'gis-app-ios', 'HazardManagement');
const mapSource = fs.readFileSync(
  path.join(iosRoot, 'Features', 'Points', 'MapScreen.swift'),
  'utf8'
);
const detailSource = fs.readFileSync(
  path.join(iosRoot, 'Features', 'Points', 'PointDetailSheet.swift'),
  'utf8'
);
const formSource = fs.readFileSync(
  path.join(iosRoot, 'Features', 'Points', 'PointFormView.swift'),
  'utf8'
);
const mediaPickerSource = fs.readFileSync(
  path.join(iosRoot, 'Features', 'Points', 'MediaPicker.swift'),
  'utf8'
);
const infoPlistSource = fs.readFileSync(
  path.join(iosRoot, 'Info.plist'),
  'utf8'
);
const apiModelsSource = fs.readFileSync(
  path.join(iosRoot, 'Models', 'APIModels.swift'),
  'utf8'
);
const rootSource = fs.readFileSync(
  path.join(iosRoot, 'App', 'RootView.swift'),
  'utf8'
);
const pointsStoreSource = fs.readFileSync(
  path.join(iosRoot, 'Features', 'Points', 'PointsStore.swift'),
  'utf8'
);

test('iOS map starts at the signed-in users default region with zoom 12', () => {
  assert.match(mapSource, /struct MapInitialViewport: Equatable/);
  assert.match(mapSource, /static let zoomLevel = 12/);
  assert.match(mapSource, /applyInitialViewportIfNeeded\(for: session\.user\?\.defaultRegion\)/);
  assert.match(mapSource, /let viewport = MapInitialViewport\.forDefaultRegion\(defaultRegion\)/);
  assert.match(mapSource, /position = \.region\(viewport\.region\)/);
  assert.match(mapSource, /"冷水滩": \(111\.592270, 26\.461295\)/u);
});

test('iOS map avoids duplicate system and custom point labels', () => {
  assert.match(mapSource, /enum PointAnnotationTitle/);
  assert.match(
    mapSource,
    /Annotation\(\s*PointAnnotationTitle\.mapKitTitle\(for: point\),\s*coordinate: point\.coordinate,\s*anchor: MarkerGeometry\.annotationAnchor\(showsLabel: showsMapLabels\)\s*\)/
  );
  assert.doesNotMatch(mapSource, /Annotation\(point\.name, coordinate:/);
});

test('iOS point detail media supports full-screen preview and explicit close', () => {
  assert.match(detailSource, /struct MediaPreviewSession: Identifiable, Equatable/);
  assert.match(detailSource, /fullScreenCover\(item: \$previewSession\)/);
  assert.match(detailSource, /struct FullScreenMediaPreview: View/);
  assert.match(detailSource, /TabView\(selection: \$selectedID\)/);
  assert.match(detailSource, /\.tabViewStyle\(\.page/);
  assert.match(detailSource, /DragGesture\(minimumDistance: 30\)/);
  assert.match(detailSource, /value\.translation\.height > 80/);
  assert.match(detailSource, /Color\.clear\s*\.contentShape\(Rectangle\(\)\)\s*\.onTapGesture\(perform: onClose\)/);
  assert.match(detailSource, /struct ZoomableRemoteImage: View/);
  assert.match(detailSource, /@State private var isImageZoomed = false/);
  assert.match(detailSource, /ZoomableRemoteImage\(url: item\.url, isZoomed: \$isImageZoomed\)/);
  assert.match(detailSource, /guard !isImageZoomed else \{ return \}/);
  assert.match(detailSource, /@Binding var isZoomed: Bool/);
  assert.match(detailSource, /@State private var dragOffset: CGSize = \.zero/);
  assert.match(detailSource, /@State private var lastDragOffset: CGSize = \.zero/);
  assert.match(detailSource, /MagnificationGesture/);
  assert.match(detailSource, /\.scaleEffect\(scale\)/);
  assert.match(detailSource, /\.offset\(dragOffset\)/);
  assert.match(detailSource, /\.highPriorityGesture\(dragGesture\(imageSize: size, containerSize: proxy\.size\)\)/);
  assert.match(detailSource, /private func dragGesture\(imageSize: CGSize, containerSize: CGSize\) -> some Gesture/);
  assert.match(detailSource, /lastDragOffset\.width \+ value\.translation\.width/);
  assert.match(detailSource, /lastDragOffset = dragOffset/);
  assert.match(detailSource, /private func clampedOffset/);
  assert.match(detailSource, /isZoomed = scale > 1\.01/);
  assert.match(detailSource, /RemoteVideoView\(url: url\)\s*\.allowsHitTesting\(false\)/);
  assert.match(detailSource, /\.onTapGesture\(perform: onClose\)/);
  assert.match(detailSource, /Button\(action: onClose\)/);
});

test('iOS map labels follow the configurable zoom threshold', () => {
  assert.match(mapSource, /@State private var currentZoom = Double\(MapInitialViewport\.zoomLevel\)/);
  assert.match(mapSource, /\.onMapCameraChange\(frequency: \.onEnd\)/);
  assert.doesNotMatch(mapSource, /\.onMapCameraChange\(frequency: \.continuous\)/);
  assert.match(mapSource, /currentZoom = MapZoomLevel\.value\(for: context\.region\)/);
  assert.match(
    mapSource,
    /MapLabelVisibility\.isVisible\(\s*zoom: currentZoom,\s*display: points\.bootstrap\?\.settings\.mapDisplay\s*\)/
  );
  assert.match(mapSource, /labelHideZoomThreshold/);
  assert.match(mapSource, /zoom > Double\(threshold\)/);
  assert.doesNotMatch(mapSource, /points\.mode == \.construction\s*\{\s*return true\s*\}/);
});

test('iOS map display settings come from the web server bootstrap', () => {
  assert.match(apiModelsSource, /case labelHideZoomThreshold = "label_hide_zoom_threshold"/);
  assert.match(apiModelsSource, /case alwaysShowLabels = "always_show_labels"/);
  assert.match(rootSource, /let bootstrap = try await apiClient\.bootstrap\(\)[\s\S]*points\.configure\(with: bootstrap\)/);
  assert.match(rootSource, /bootstrapLoader: \{ \[apiClient\] in[\s\S]*try await apiClient\.bootstrap\(\)/);
  assert.match(pointsStoreSource, /private let bootstrapLoader: \(\) async throws -> BootstrapResponse/);
  assert.match(pointsStoreSource, /try await bootstrapLoader\(\)/);
  assert.match(mapSource, /display\?\.labelHideZoomThreshold/);
  assert.match(mapSource, /if display\?\.alwaysShowLabels == true \{[\s\S]*return true/);
});

test('iOS current-location button requests permission and centers the map', () => {
  assert.match(mapSource, /import CoreLocation/);
  assert.match(mapSource, /final class MapLocationProvider: NSObject, ObservableObject, CLLocationManagerDelegate/);
  assert.match(mapSource, /requestWhenInUseAuthorization\(\)/);
  assert.match(mapSource, /requestLocation\(\)/);
  assert.match(mapSource, /LocationFocusButton/);
  assert.match(mapSource, /locationProvider\.focusOnCurrentLocation\(\)/);
  assert.match(mapSource, /focusMap\(on: location\.coordinate\)/);
  assert.doesNotMatch(mapSource, /MapUserLocationButton\(\)/);
  assert.match(infoPlistSource, /NSLocationWhenInUseUsageDescription/);
});

test('iOS map shows a native compass bound to the actual rotating MKMapView', () => {
  assert.match(mapSource, /Map\(position: \$position, selection: \$points\.selectedPointID, scope: mapScope\)/);
  assert.match(mapSource, /\.mapControls\s*\{\s*\}/);
  assert.match(
    mapSource,
    /VStack\(spacing: 12\) \{[\s\S]*LocationFocusButton[\s\S]*NativeMapCompassButton\(\)/
  );
  assert.match(mapSource, /private struct NativeMapCompassButton: UIViewRepresentable/);
  assert.match(mapSource, /let compass = MKCompassButton\(mapView: nil\)/);
  assert.match(mapSource, /compass\.compassVisibility = \.visible/);
  assert.match(mapSource, /CompassMapViewResolver\.bind\(compass\)/);
  assert.match(mapSource, /private enum CompassMapViewResolver/);
  assert.match(mapSource, /static func bind\(_ compass: MKCompassButton, attemptsRemaining: Int = 10\)/);
  assert.match(mapSource, /compass\.mapView = mapView/);
  assert.match(mapSource, /guard attemptsRemaining > 0 else \{ return \}/);
  assert.match(mapSource, /DispatchQueue\.main\.asyncAfter\(deadline: \.now\(\) \+ 0\.05\)/);
  assert.match(mapSource, /static func findMapView\(from view: UIView\) -> MKMapView\?/);
  assert.match(mapSource, /window\.firstSubview\(of: MKMapView\.self\)/);
  assert.match(mapSource, /private extension UIView/);
  assert.match(mapSource, /func firstSubview<T: UIView>\(of type: T\.Type\) -> T\?/);
  assert.doesNotMatch(mapSource, /MapCompass\(scope:/);
  assert.doesNotMatch(mapSource, /private func resetMapHeading\(\)/);
  assert.doesNotMatch(mapSource, /private struct CompassResetButton: View/);
  assert.doesNotMatch(mapSource, /Image\(systemName: "location\.north\.fill"\)/);
});

test('iOS map marker rendering avoids continuous state churn with many points', () => {
  assert.match(mapSource, /private struct PointMarker: View, Equatable/);
  assert.match(mapSource, /\)\s*\.equatable\(\)/);
  assert.match(mapSource, /static func == \(lhs: PointMarker, rhs: PointMarker\) -> Bool/);
  assert.doesNotMatch(mapSource, /lhs\.point == rhs\.point/);
});

test('iOS point labels render below markers without changing the annotation anchor size', () => {
  assert.match(mapSource, /static let markerOverlap: CGFloat = 2/);
  assert.match(mapSource, /static let labelHeight: CGFloat = 18/);
  assert.match(mapSource, /static let labeledHeight: CGFloat = markerHeight \+ labelSpacing \+ labelHeight/);
  assert.match(mapSource, /static func annotationAnchor\(showsLabel: Bool\) -> UnitPoint/);
  assert.match(mapSource, /showsLabel \? UnitPoint\(x: 0\.5, y: markerHeight \/ labeledHeight\) : \.bottom/);
  assert.match(mapSource, /anchor: MarkerGeometry\.annotationAnchor\(showsLabel: showsMapLabels\)/);
  assert.match(mapSource, /private var markerGraphic: some View/);
  assert.match(mapSource, /VStack\(spacing: MarkerGeometry\.labelSpacing\) \{[\s\S]*markerGraphic[\s\S]*if showsLabel \{[\s\S]*label/);
  assert.match(mapSource, /Text\(point\.name\)[\s\S]*\.fixedSize\(horizontal: true, vertical: false\)/);
  assert.match(mapSource, /Text\(point\.name\)[\s\S]*\.frame\(height: MarkerGeometry\.labelHeight\)/);
  assert.doesNotMatch(mapSource, /markerGraphic\s*\.overlay\(alignment: \.top\)/);
  assert.doesNotMatch(mapSource, /\.offset\(y: MarkerGeometry\.labelTopOffsetY\)/);
});

test('iOS map culls off-screen markers when point count is high', () => {
  assert.match(mapSource, /enum MapViewportFilter/);
  assert.match(mapSource, /viewportCullingThreshold/);
  assert.match(mapSource, /@State private var visibleRegion: MKCoordinateRegion\?/);
  assert.match(mapSource, /ForEach\(renderedPoints\)/);
  assert.match(mapSource, /visibleRegion = context\.region/);
});

test('iOS point markers use smaller circles and a thinner stem', () => {
  assert.match(mapSource, /enum MarkerGeometry/);
  assert.match(mapSource, /static let outerCircleSize: CGFloat = 17/);
  assert.match(mapSource, /static let innerCircleSize: CGFloat = 5/);
  assert.match(mapSource, /static let stemWidth: CGFloat = 3/);
  assert.match(mapSource, /\.frame\(width: MarkerGeometry\.outerCircleSize, height: MarkerGeometry\.outerCircleSize\)/);
  assert.match(mapSource, /\.frame\(width: MarkerGeometry\.innerCircleSize, height: MarkerGeometry\.innerCircleSize\)/);
  assert.match(mapSource, /\.frame\(width: MarkerGeometry\.stemWidth, height: MarkerGeometry\.stemHeight\)/);
});

test('iOS point detail opens the Amap app for navigation using converted coordinates', () => {
  assert.match(detailSource, /enum AMapNavigation/);
  assert.match(detailSource, /components\.scheme = "iosamap"/);
  assert.match(detailSource, /components\.host = "navi"/);
  assert.match(detailSource, /wgs84ToGCJ02\(lng: point\.lng, lat: point\.lat\)/);
  assert.match(detailSource, /URLQueryItem\(name: "lat", value: String\(format: "%\.6f", converted\.lat\)\)/);
  assert.match(detailSource, /URLQueryItem\(name: "lon", value: String\(format: "%\.6f", converted\.lng\)\)/);
  assert.match(detailSource, /URLQueryItem\(name: "dev", value: "0"\)/);
  assert.match(detailSource, /UIApplication\.shared\.open\(url\)/);
  assert.doesNotMatch(detailSource, /uri\.amap\.com\/navigation/);
  assert.match(infoPlistSource, /LSApplicationQueriesSchemes[\s\S]*iosamap/);
});

test('iOS new point form has separate photo source buttons and default region', () => {
  const mediaSection = formSource.slice(
    formSource.indexOf('private var newPointMediaSection'),
    formSource.indexOf('@ViewBuilder', formSource.indexOf('private var newPointMediaSection') + 1)
  );

  assert.match(formSource, /initial\.region = session\.user\?\.defaultRegion \?\? ""/);
  assert.match(formSource, /@State private var pendingBeforeMedia: \[MediaPayload\] = \[\]/);
  assert.match(
    mediaSection,
    /HStack\(spacing: 10\) \{[\s\S]*title: "水印照片添加"[\s\S]*title: "图库照片添加"[\s\S]*title: "拍照添加"/
  );
  assert.match(formSource, /title: "水印照片添加"/);
  assert.match(formSource, /title: "图库照片添加"/);
  assert.match(formSource, /cameraTitle: "拍照添加"/);
  assert.match(formSource, /appendBeforeMedia/);
  assert.match(formSource, /uploadPendingBeforeMedia/);
  assert.match(formSource, /stage: \.before/);
  assert.match(formSource, /showsLibrary: false/);
  assert.match(formSource, /showsCamera: true/);
  assert.match(formSource, /compressesImages: true/);
  assert.match(mediaPickerSource, /let showsLibrary: Bool/);
  assert.match(mediaPickerSource, /let showsCamera: Bool/);
  assert.match(mediaPickerSource, /let cameraTitle: String/);
  assert.match(mediaPickerSource, /let compressesImages: Bool/);
  assert.match(mediaPickerSource, /if showsLibrary\s*\{/);
  assert.match(mediaPickerSource, /if showsCamera\s*\{/);
  assert.match(mediaPickerSource, /CameraPicker\(\s*allowsVideos: allowsVideos,\s*compressesImages: compressesImages/);
  assert.match(mediaPickerSource, /preparedImageData/);
  assert.match(mediaPickerSource, /jpegData\(compressionQuality:/);
});

test('iOS new point form can toggle GCJ-02 coordinates into WGS84 and restore them', () => {
  assert.match(formSource, /struct CoordinateText: Equatable/);
  assert.match(formSource, /enum CoordinateTransform/);
  assert.match(formSource, /static func gcj02ToWGS84\(lng: Double, lat: Double\)/);
  assert.match(formSource, /@State private var convertsGCJToWGS84 = false/);
  assert.match(formSource, /@State private var gcjOriginalCoordinateText: CoordinateText\?/);
  assert.match(formSource, /Toggle\("GCJ-02 转 WGS84", isOn: Binding/);
  assert.match(formSource, /setGCJConversionEnabled/);
  assert.match(formSource, /CoordinateTransform\.gcj02ToWGS84\(lng: lng, lat: lat\)/);
  assert.match(formSource, /gcjOriginalCoordinateText = CoordinateText\(longitude: longitudeText, latitude: latitudeText\)/);
  assert.match(formSource, /longitudeText = original\.longitude[\s\S]*latitudeText = original\.latitude/);
});

test('iOS new point form can fill coordinates from current phone location', () => {
  assert.match(formSource, /import CoreLocation/);
  assert.match(formSource, /@StateObject private var locationProvider = MapLocationProvider\(\)/);
  assert.match(formSource, /if existingPoint == nil \{[\s\S]*CurrentLocationFillButton/);
  assert.match(formSource, /locationProvider\.focusOnCurrentLocation\(\)/);
  assert.match(formSource, /\.onChange\(of: locationProvider\.location\) \{ location in[\s\S]*fillCoordinates\(with: location\.coordinate\)/);
  assert.match(formSource, /private func fillCoordinates\(with coordinate: CLLocationCoordinate2D\)/);
  assert.match(formSource, /longitudeText = formatCoordinate\(coordinate\.longitude\)/);
  assert.match(formSource, /latitudeText = formatCoordinate\(coordinate\.latitude\)/);
  assert.match(formSource, /draft\.lng = Double\(longitudeText\)/);
  assert.match(formSource, /draft\.lat = Double\(latitudeText\)/);
  assert.match(formSource, /String\(format: "%\.6f", value\)/);
  assert.match(formSource, /private struct CurrentLocationFillButton: View/);
});
