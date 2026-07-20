import XCTest
@testable import HazardManagement

@MainActor
final class PointsStoreTests: XCTestCase {
    func testSearchMatchesNameReporterRemarkProgressAndDispatchStatus() async {
        let api = APIClientStub()
        api.pointsResult = .success([
            .fixture(
                name: "东区井盖",
                reporter: "张工",
                remark: "需要现场复核",
                color: "yellow",
                urgency: "important"
            )
        ])
        let store = PointsStore(api: api)
        store.configure(with: .fixture)
        await store.refresh()

        for term in ["东区", "张工", "现场复核", "待割接", "维护派单"] {
            store.searchText = term
            XCTAssertEqual(store.visiblePoints.map(\.id), ["point-1"], "term: \(term)")
        }
    }

    func testRefreshForwardsModeAndFilters() async {
        let api = APIClientStub()
        let store = PointsStore(api: api)
        store.mode = .acceptance
        store.selectedColors = ["accepted", "pending_acceptance"]
        store.selectedUrgencies = ["urgent"]

        await store.refresh()

        XCTAssertEqual(api.pointsRequests.count, 1)
        XCTAssertEqual(api.pointsRequests[0].mode, .acceptance)
        XCTAssertEqual(api.pointsRequests[0].colors, ["accepted", "pending_acceptance"])
        XCTAssertEqual(api.pointsRequests[0].urgencies, ["urgent"])
    }

    func testRefreshFailureKeepsPreviousPoints() async {
        let api = APIClientStub()
        api.pointsResult = .success([.fixture()])
        let store = PointsStore(api: api)
        await store.refresh()

        api.pointsResult = .failure(APIError.transport("网络不可用"))
        await store.refresh()

        XCTAssertEqual(store.points, [.fixture()])
        XCTAssertEqual(store.errorMessage, "网络不可用")
    }

    func testUnauthorizedInvokesSessionHandlerAndKeepsOldPoints() async {
        let api = APIClientStub()
        api.pointsResult = .success([.fixture()])
        var authorizationFailed = false
        let store = PointsStore(api: api) {
            authorizationFailed = true
        }
        await store.refresh()
        api.pointsResult = .failure(APIError.unauthorized)

        await store.refresh()

        XCTAssertTrue(authorizationFailed)
        XCTAssertEqual(store.points, [.fixture()])
    }

    func testLoadDetailUsesCurrentMode() async throws {
        let api = APIClientStub()
        let store = PointsStore(api: api)
        store.mode = .acceptance

        _ = try await store.loadDetail(id: "point-7")

        XCTAssertEqual(api.pointRequests.first?.id, "point-7")
        XCTAssertEqual(api.pointRequests.first?.mode, .acceptance)
    }
}
