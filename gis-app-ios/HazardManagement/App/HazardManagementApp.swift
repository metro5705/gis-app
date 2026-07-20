import SwiftUI

@main
struct HazardManagementApp: App {
    @StateObject private var flow = RootFlowModel()

    var body: some Scene {
        WindowGroup {
            RootView(flow: flow)
        }
    }
}
