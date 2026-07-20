import XCTest
@testable import HazardManagement

@MainActor
final class PointFormTests: XCTestCase {
    func testPointDraftRequiresNameAndFiniteInRangeCoordinates() {
        XCTAssertFalse(PointDraft(name: "", lng: 116, lat: 39).isValid)
        XCTAssertFalse(PointDraft(name: "A", lng: .nan, lat: 39).isValid)
        XCTAssertFalse(PointDraft(name: "A", lng: 181, lat: 39).isValid)
        XCTAssertFalse(PointDraft(name: "A", lng: 116, lat: -91).isValid)
        XCTAssertTrue(PointDraft(name: "A", lng: 116.397, lat: 39.908).isValid)
    }

    func testAdvancedAndAdminCanEditButNormalCannot() {
        XCTAssertTrue(UserRole.normal.canCreatePoints)
        XCTAssertFalse(UserRole.normal.canEditPoints)
        XCTAssertTrue(UserRole.advanced.canEditPoints)
        XCTAssertTrue(UserRole.admin.canEditPoints)
    }

    func testDraftBuildsAllMutableAPIFields() throws {
        var draft = PointDraft(name: "隐患 A", lng: 116.397, lat: 39.908)
        draft.color = "yellow"
        draft.urgency = "important"
        draft.reporter = "张工"
        draft.remark = "现场复核"
        draft.acceptanceStatus = "rectification_required"
        draft.visibleInConstruction = true
        draft.visibleInAcceptance = true
        draft.region = "冷水滩"
        draft.acceptanceWorkload = ["pole_raise_count": 2]

        let input = try draft.makeInput()

        XCTAssertEqual(input.name, "隐患 A")
        XCTAssertEqual(input.urgency, "important")
        XCTAssertEqual(input.acceptanceStatus, "rectification_required")
        XCTAssertEqual(input.region, "冷水滩")
        XCTAssertEqual(input.acceptanceWorkload, ["pole_raise_count": 2])
    }

    func testCreateEditAndDeleteRefreshPointCollection() async throws {
        let api = APIClientStub()
        let store = PointsStore(api: api)
        let input = try PointDraft(name: "隐患 A", lng: 116.397, lat: 39.908).makeInput()

        _ = try await store.create(input)
        _ = try await store.update(id: "point-1", input: input)
        try await store.delete(id: "point-1")

        XCTAssertEqual(api.createPointRequests.count, 1)
        XCTAssertEqual(api.updatePointRequests.first?.id, "point-1")
        XCTAssertEqual(api.deletePointRequests.first?.id, "point-1")
        XCTAssertEqual(api.pointsRequests.count, 3)
    }
}
