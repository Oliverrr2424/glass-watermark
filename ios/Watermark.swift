import UIKit
import PhotosUI
import UniformTypeIdentifiers
import WebKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(name: nil, sessionRole: session.role)
        configuration.delegateClass = SceneDelegate.self
        return configuration
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = Editor()
        window.makeKeyAndVisible()
        self.window = window
    }
}

final class Editor: UIViewController, WKUIDelegate, WKNavigationDelegate, PHPickerViewControllerDelegate {
    private var selection: (([URL]?) -> Void)?
    private let directory = FileManager.default.temporaryDirectory.appendingPathComponent("Inputs")
    private var current: URL?
    private var web: WKWebView!

    override func viewDidLoad() {
        super.viewDidLoad()
        // The input File objects may live until the next selection or export.
        try? FileManager.default.removeItem(at: directory)
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.userContentController.addScriptMessageHandler(PhotoWriter(), contentWorld: .page, name: "photos")
        web = WKWebView(frame: .zero, configuration: config)
        web.uiDelegate = self
        web.navigationDelegate = self
        web.translatesAutoresizingMaskIntoConstraints = false
        view.backgroundColor = .systemBackground
        view.addSubview(web)
        let bounds = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: bounds.topAnchor), web.bottomAnchor.constraint(equalTo: bounds.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: bounds.leadingAnchor), web.trailingAnchor.constraint(equalTo: bounds.trailingAnchor)
        ])
        let root = Bundle.main.resourceURL!.appendingPathComponent("Editor")
        web.loadFileURL(root.appendingPathComponent("playground/watermark/index.html"), allowingReadAccessTo: root)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.isFileURL == true ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard frame.isMainFrame, selection == nil else { completionHandler(nil); return }
        var config = PHPickerConfiguration()
        config.selectionLimit = 1
        config.filter = parameters.allowsMultipleSelection ? .images : .videos
        config.preferredAssetRepresentationMode = .current
        let picker = PHPickerViewController(configuration: config)
        picker.delegate = self
        selection = completionHandler
        present(picker, animated: true)
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        guard let finish = selection else { return }
        selection = nil
        guard let provider = results.first?.itemProvider else {
            picker.dismiss(animated: true)
            finish(nil)
            return
        }
        let spinner = UIActivityIndicatorView(style: .large)
        spinner.center = picker.view.center
        spinner.startAnimating()
        picker.view.addSubview(spinner)
        picker.view.isUserInteractionEnabled = false
        let folder = directory.appendingPathComponent(UUID().uuidString)
        Task {
            do {
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                let urls = try await Self.resources(provider, in: folder)
                picker.dismiss(animated: true)
                finish(urls)
                // A replacement can fail validation in the editor. Keep the
                // previous successful selection available until the next pick.
                current = folder
            } catch {
                try? FileManager.default.removeItem(at: folder)
                picker.dismiss(animated: true) {
                    let alert = UIAlertController(title: nil, message: error.localizedDescription, preferredStyle: .alert)
                    alert.addAction(UIAlertAction(title: "OK", style: .default))
                    self.present(alert, animated: true)
                }
                finish(nil)
            }
        }
    }

    static func resources(_ provider: NSItemProvider, in folder: URL) async throws -> [URL] {
        if provider.canLoadObject(ofClass: PHLivePhoto.self) {
            let live: PHLivePhoto = try await withCheckedThrowingContinuation { continuation in
                provider.loadObject(ofClass: PHLivePhoto.self) { object, error in
                    if let live = object as? PHLivePhoto { continuation.resume(returning: live) }
                    else { continuation.resume(throwing: error ?? CocoaError(.fileReadCorruptFile)) }
                }
            }
            let resources = PHAssetResource.assetResources(for: live)
            func pair(_ photo: PHAssetResourceType, _ movie: PHAssetResourceType) -> [PHAssetResource]? {
                guard let still = resources.first(where: { $0.type == photo }),
                      let clip = resources.first(where: { $0.type == movie }) else { return nil }
                return [still, clip]
            }
            guard let pair = pair(.fullSizePhoto, .fullSizePairedVideo) ?? pair(.photo, .pairedVideo)
                else { throw CocoaError(.fileReadCorruptFile) }
            let options = PHAssetResourceRequestOptions()
            options.isNetworkAccessAllowed = true
            var urls: [URL] = []
            for resource in pair {
                let url = folder.appendingPathComponent((resource.originalFilename as NSString).lastPathComponent)
                try await PHAssetResourceManager.default().writeData(for: resource, toFile: url, options: options)
                urls.append(url)
            }
            return urls
        }
        let type: UTType = provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) ? .image : .movie
        return try await withCheckedThrowingContinuation { continuation in
            provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, error in
                // Picker-managed URLs expire when this callback returns.
                do {
                    guard let url else { throw error ?? CocoaError(.fileReadUnknown) }
                    let copy = folder.appendingPathComponent(url.lastPathComponent)
                    try FileManager.default.copyItem(at: url, to: copy)
                    continuation.resume(returning: [copy])
                } catch { continuation.resume(throwing: error) }
            }
        }
    }
}
