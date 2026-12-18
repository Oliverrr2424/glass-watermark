import Photos
import WebKit

// The only page allowed to write is the bundled editor's top-level document.
// No file paths come from the web view, and no photo library read access is needed.
@MainActor
final class PhotoWriter: NSObject, WKScriptMessageHandlerWithReply {
    private let directory = FileManager.default.temporaryDirectory.appendingPathComponent("Output")
    private var still: URL?
    private var movie: URL?

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.isFileURL == true,
              let body = message.body as? [String: Any], let action = body["action"] as? String
            else { return replyHandler(nil, "Invalid message") }
        do {
            switch action {
            case "begin":
                clear()
                let gif = body["type"] as? String == "image/gif"
                try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
                still = directory.appendingPathComponent(gif ? "Glass.gif" : "Glass.jpg")
                if body["live"] as? Bool == true { movie = directory.appendingPathComponent("Glass.mov") }
            case "write":
                guard let url = body["movie"] as? Bool == true ? movie : still,
                      let chunk = body["data"] as? String, let data = Data(base64Encoded: chunk)
                    else { throw CocoaError(.fileWriteUnknown) }
                if !FileManager.default.fileExists(atPath: url.path) { try data.write(to: url) }
                else {
                    let file = try FileHandle(forWritingTo: url)
                    defer { try? file.close() }
                    try file.seekToEnd()
                    try file.write(contentsOf: data)
                }
            case "save":
                guard let still else { throw CocoaError(.fileReadNoSuchFile) }
                Task { [movie] in
                    let permission = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
                    guard permission == .authorized || permission == .limited else {
                        return replyHandler(nil, "denied")
                    }
                    do {
                        try await PHPhotoLibrary.shared().performChanges {
                            let request = PHAssetCreationRequest.forAsset()
                            request.addResource(with: .photo, fileURL: still, options: nil)
                            if let movie {
                                request.addResource(with: .pairedVideo, fileURL: movie, options: nil)
                            }
                        }
                        replyHandler(true, nil)
                    } catch { replyHandler(nil, error.localizedDescription) }
                }
                return
            case "clear": clear()
            default: throw CocoaError(.fileWriteUnknown)
            }
            replyHandler(true, nil)
        } catch { replyHandler(nil, error.localizedDescription) }
    }

    private func clear() {
        still = nil
        movie = nil
        try? FileManager.default.removeItem(at: directory)
    }
}
