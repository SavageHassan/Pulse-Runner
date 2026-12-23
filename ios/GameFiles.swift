import WebKit

/// Serves the built game from inside the app. The page cannot be opened as plain
/// files: browsers refuse to load script modules that way.
final class GameFiles: NSObject, WKURLSchemeHandler {
    static let start = URL(string: "game://app/index.html")!
    private static let types = ["html": "text/html; charset=utf-8", "js": "text/javascript", "css": "text/css", "json": "application/json",
                                "webp": "image/webp", "png": "image/png", "jpg": "image/jpeg", "svg": "image/svg+xml",
                                "wasm": "application/wasm", "mp3": "audio/mpeg", "ogg": "audio/ogg", "m4a": "audio/mp4", "woff2": "font/woff2"]
    private let root: URL

    init(root: URL) { self.root = root.standardizedFileURL }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        let file = root.appendingPathComponent(url.path).standardizedFileURL
        let data = file.path.hasPrefix(root.path + "/") ? try? Data(contentsOf: file, options: .mappedIfSafe) : nil
        let type = Self.types[file.pathExtension.lowercased()] ?? "application/octet-stream"
        let headers = ["Content-Type": type, "Content-Length": String(data?.count ?? 0)]
        task.didReceive(HTTPURLResponse(url: url, statusCode: data == nil ? 404 : 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data ?? Data())
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
