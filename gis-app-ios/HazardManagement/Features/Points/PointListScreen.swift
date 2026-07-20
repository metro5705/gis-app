import SwiftUI

struct PointListScreen: View {
    @ObservedObject var points: PointsStore
    @ObservedObject var session: SessionStore
    @State private var isPresentingFilters = false
    @State private var isSearchVisible = true
    @FocusState private var isSearchFocused: Bool

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                if isSearchVisible {
                    PointListControlBar(
                        points: points,
                        session: session,
                        isSearchFocused: $isSearchFocused
                    ) {
                        isSearchFocused = false
                        isPresentingFilters = true
                    }
                        .padding(.horizontal, 20)
                        .padding(.top, 6)
                        .padding(.bottom, 8)
                        .transition(.move(edge: .top).combined(with: .opacity))
                }
                PointListContent(points: points, onTopVisibilityChange: { isAtTop in
                    if !isAtTop {
                        isSearchFocused = false
                    }
                    guard isSearchVisible != isAtTop else { return }
                    withAnimation(.easeInOut(duration: 0.18)) {
                        isSearchVisible = isAtTop
                    }
                })
                .simultaneousGesture(
                    TapGesture().onEnded {
                        isSearchFocused = false
                    }
                )
            }
        }
        .sheet(isPresented: $isPresentingFilters) {
            PointFilterSheet(points: points)
                .presentationDetents([.medium, .large])
        }
    }
}

private struct PointListControlBar: View {
    @ObservedObject var points: PointsStore
    @ObservedObject var session: SessionStore
    let isSearchFocused: FocusState<Bool>.Binding
    let showFilters: () -> Void

    var body: some View {
        VStack(spacing: 8) {
            Picker("模式", selection: $points.mode) {
                Text("施工").tag(ViewMode.construction)
                if session.canUseAcceptanceMode {
                    Text("验收").tag(ViewMode.acceptance)
                }
            }
            .pickerStyle(.segmented)
            .onChange(of: points.mode) {
                isSearchFocused.wrappedValue = false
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
                TextField("名称、上报人、备注或状态", text: $points.searchText)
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
            }
        }
        .padding(10)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
    }

    private var activeFilterCount: Int {
        points.selectedColors.count + points.selectedUrgencies.count
    }
}

private struct PointListContent: View {
    @ObservedObject var points: PointsStore
    let onTopVisibilityChange: (Bool) -> Void
    static let scrollSpaceName = "point-list-scroll"
    static let topVisibilityThreshold: CGFloat = -2

    var body: some View {
        Group {
            if points.visiblePoints.isEmpty, !points.isLoading {
                ContentUnavailableView(
                    points.searchText.isEmpty ? "暂无点位" : "没有匹配的点位",
                    systemImage: "mappin.slash",
                    description: Text("可调整筛选条件或下拉刷新。")
                )
            } else {
                List {
                    ForEach(points.visiblePoints) { point in
                        Button {
                            points.selectedPointID = point.id
                        } label: {
                            PointRow(point: point, points: points)
                        }
                        .buttonStyle(.plain)
                        .background {
                            if point.id == points.visiblePoints.first?.id {
                                GeometryReader { proxy in
                                    Color.clear.preference(
                                        key: PointListScrollOffsetPreferenceKey.self,
                                        value: proxy.frame(in: .named(PointListContent.scrollSpaceName)).minY
                                    )
                                }
                            }
                        }
                    }
                }
                .listStyle(.plain)
                .coordinateSpace(name: PointListContent.scrollSpaceName)
                .onPreferenceChange(PointListScrollOffsetPreferenceKey.self) { minY in
                    let isAtTop = minY >= PointListContent.topVisibilityThreshold
                    onTopVisibilityChange(isAtTop)
                }
                .refreshable {
                    await points.refresh()
                }
            }
        }
    }
}

private struct PointListScrollOffsetPreferenceKey: PreferenceKey {
    static var defaultValue: CGFloat = 0

    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = nextValue()
    }
}

private struct PointRow: View {
    let point: PointDTO
    @ObservedObject var points: PointsStore

    var body: some View {
        HStack(spacing: 12) {
            Circle()
                .fill(statusColor)
                .frame(width: 12, height: 12)

            VStack(alignment: .leading, spacing: 5) {
                Text(point.name)
                    .font(.headline)
                HStack(spacing: 8) {
                    Text(point.statusLabel(mode: points.mode, statuses: points.bootstrap?.statuses ?? .fallback))
                    if points.mode == .construction {
                        Text(points.urgencyLabel(for: point.urgency))
                    }
                }
                .font(.caption)
                .foregroundStyle(.secondary)

                if !point.reporter.isEmpty {
                    Label(point.reporter, systemImage: "person")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            Spacer()
            if point.imageCount > 0 {
                Label("\(point.imageCount)", systemImage: "photo.on.rectangle")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Image(systemName: "chevron.right")
                .font(.caption)
                .foregroundStyle(.tertiary)
        }
        .padding(.vertical, 4)
        .contentShape(Rectangle())
    }

    private var statusColor: Color {
        let rules = points.bootstrap?.settings.markerRules ?? []
        let key = MarkerStyle.markerKey(for: point, mode: points.mode, rules: rules)
        let style = MarkerStyle.resolve(key: key, colors: points.markerColors)
        return Color(hexString: style.outerHex)
    }
}

private extension Color {
    init(hexString: String) {
        let value = hexString.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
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
