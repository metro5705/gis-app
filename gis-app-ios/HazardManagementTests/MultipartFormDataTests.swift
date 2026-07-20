import XCTest
@testable import HazardManagement

@MainActor
final class MultipartFormDataTests: XCTestCase {
    func testRetryOnlyRequeuesFailedUpload() async {
        let first = MediaPayload(
            id: UUID(), data: Data([1]), filename: "1.jpg", mimeType: "image/jpeg"
        )
        let second = MediaPayload(
            id: UUID(), data: Data([2]), filename: "2.jpg", mimeType: "image/jpeg"
        )
        let api = APIClientStub()
        var secondAttempts = 0
        api.uploadMediaHandler = { _, _, payload, _ in
            if payload.id == second.id {
                secondAttempts += 1
                if secondAttempts == 1 {
                    return .failure(APIError.transport("上传中断"))
                }
            }
            return .success(PointMedia(id: payload.id.uuidString, filename: payload.filename, stage: .before))
        }
        let queue = MediaUploadQueue(api: api, mode: .construction)

        await queue.upload([first, second], pointID: "point-1", stage: .before)
        XCTAssertEqual(queue.items.map(\.state), [.succeeded, .failed("上传中断")])

        await queue.retryFailed()

        XCTAssertEqual(queue.items.map(\.state), [.succeeded, .succeeded])
        XCTAssertEqual(api.uploadedPayloadIDs, [first.id, second.id, second.id])
    }

    func testMediaValidationUsesTypeSizeAndStageCountLimits() {
        let limits = BootstrapLimits(
            imageMB: 1,
            videoMB: 2,
            mediaStageCounts: ["before": 3, "after": 3, "acceptance": 9]
        )
        let oversizedImage = MediaPayload(
            id: UUID(),
            data: Data(count: 1 * 1_024 * 1_024 + 1),
            filename: "large.jpg",
            mimeType: "image/jpeg"
        )
        let oversizedVideo = MediaPayload(
            id: UUID(),
            data: Data(count: 2 * 1_024 * 1_024 + 1),
            filename: "large.mov",
            mimeType: "video/quicktime"
        )

        XCTAssertEqual(
            MediaValidator.validate(oversizedImage, stage: .before, existingCount: 0, limits: limits),
            .fileTooLarge(maxMB: 1)
        )
        XCTAssertEqual(
            MediaValidator.validate(oversizedVideo, stage: .before, existingCount: 0, limits: limits),
            .fileTooLarge(maxMB: 2)
        )
        XCTAssertEqual(
            MediaValidator.validate(.fixtureImage, stage: .before, existingCount: 3, limits: limits),
            .stageLimitReached(maxCount: 3)
        )
        XCTAssertNil(
            MediaValidator.validate(.fixtureImage, stage: .acceptance, existingCount: 8, limits: limits)
        )
    }
}

private extension MediaPayload {
    static let fixtureImage = MediaPayload(
        id: UUID(), data: Data([1, 2, 3]), filename: "photo.jpg", mimeType: "image/jpeg"
    )
}
