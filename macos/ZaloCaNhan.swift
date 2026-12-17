// App Mac "Trợ lý" (cổng Zalo cá nhân + mail, lịch, bộ nhớ…): một cửa sổ riêng bọc trang web local + biểu tượng
// trên thanh menu. App KHÔNG tự chạy cổng — cổng vẫn do launchd giữ
// (scripts/install-service.sh) để còn nghe tin khi đóng cửa sổ. App chỉ:
//   • đánh thức Postgres + cổng nếu đang tắt (giống scripts/mo-app.sh),
//   • hiện trang trong WKWebView, link ra ngoài (Google, Facebook, Meet…) mở bằng trình duyệt,
//   • chấm xanh/đỏ trên thanh menu, khởi động lại, xem log, cập nhật bản chạy.
//
// Build: macos/build-app.sh
import AppKit
import ServiceManagement
import UniformTypeIdentifiers
import WebKit

let LABEL = "vn.personal.zalo-gateway"
let HOME = FileManager.default.homeDirectoryForCurrentUser.path
let RUNTIME = HOME + "/zalo-ca-nhan"
let BREW = "/opt/homebrew/bin/brew"
let PG_ISREADY = "/opt/homebrew/opt/postgresql@16/bin/pg_isready"
// Thư mục mã nguồn lúc build — dùng cho mục "Cập nhật bản chạy". build-app.sh ghi vào Info.plist.
let SOURCE_DIR = Bundle.main.object(forInfoDictionaryKey: "ZaloSourceDir") as? String ?? ""

func readEnv(_ path: String) -> [String: String] {
  guard let text = try? String(contentsOfFile: path, encoding: .utf8) else { return [:] }
  var out: [String: String] = [:]
  for line in text.split(separator: "\n") {
    let s = line.trimmingCharacters(in: .whitespaces)
    if s.hasPrefix("#") { continue }
    guard let eq = s.firstIndex(of: "=") else { continue }
    out[String(s[..<eq])] = String(s[s.index(after: eq)...])
  }
  return out
}

@discardableResult
func run(_ exe: String, _ args: [String]) -> Int32 {
  let p = Process()
  p.executableURL = URL(fileURLWithPath: exe)
  p.arguments = args
  p.standardOutput = FileHandle.nullDevice
  p.standardError = FileHandle.nullDevice
  do { try p.run() } catch { return -1 }
  p.waitUntilExit()
  return p.terminationStatus
}

final class Backend {
  let port: String
  let token: String
  var base: URL { URL(string: "http://127.0.0.1:\(port)")! }
  var pageURL: URL { URL(string: "http://127.0.0.1:\(port)/?token=\(token)")! }

  init() {
    let env = readEnv(RUNTIME + "/.env")
    port = env["PORT"] ?? "8788"
    token = env["GATEWAY_TOKEN"] ?? ""
  }

  var installed: Bool {
    FileManager.default.fileExists(atPath: HOME + "/Library/LaunchAgents/\(LABEL).plist")
      && FileManager.default.fileExists(atPath: RUNTIME + "/.env")
  }

  func healthy() -> Bool {
    var req = URLRequest(url: base.appendingPathComponent("healthz"))
    req.timeoutInterval = 2
    let sem = DispatchSemaphore(value: 0)
    var ok = false
    URLSession.shared.dataTask(with: req) { _, resp, _ in
      ok = (resp as? HTTPURLResponse)?.statusCode == 200
      sem.signal()
    }.resume()
    sem.wait()
    return ok
  }

  /// Kênh đang chạy (Facebook/LinkedIn) hay nil. Gọi ngoài main thread. Cập nhật giữa lượt chạy
  /// sẽ cắt ngang Chrome, nên đợi xong mới cập nhật.
  func busy() -> String? {
    var c = URLComponents(url: base.appendingPathComponent("api/social/li"), resolvingAgainstBaseURL: false)!
    c.queryItems = [URLQueryItem(name: "token", value: token)]
    var req = URLRequest(url: c.url!)
    req.timeoutInterval = 3
    let sem = DispatchSemaphore(value: 0)
    var out: String?
    URLSession.shared.dataTask(with: req) { data, _, _ in
      if let data, let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
        let b = obj["busy"] as? String
      {
        out = b == "fb" ? "Facebook" : "LinkedIn"
      }
      sem.signal()
    }.resume()
    sem.wait()
    return out
  }

  /// Gọi ngoài main thread. Trả về true khi cổng đã trả lời /healthz.
  func ensureRunning(restart: Bool = false) -> Bool {
    if !restart && healthy() { return true }
    if run(PG_ISREADY, ["-q"]) != 0 {
      run(BREW, ["services", "start", "postgresql@16"])
      for _ in 0..<20 where run(PG_ISREADY, ["-q"]) != 0 { Thread.sleep(forTimeInterval: 0.5) }
    }
    run("/bin/launchctl", ["kickstart", "-k", "gui/\(getuid())/\(LABEL)"])
    if restart { Thread.sleep(forTimeInterval: 1.5) }
    for _ in 0..<60 {
      if healthy() { return true }
      Thread.sleep(forTimeInterval: 0.5)
    }
    return false
  }

  func ingestCall(_ out: CallRecorder.Output, completion: @escaping (Result<Int, Error>) -> Void) {
    var req = URLRequest(url: base.appendingPathComponent("api/calls/ingest"))
    req.httpMethod = "POST"
    req.timeoutInterval = 15
    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    var body: [String: Any] = [
      "channel": "zalo-mac",
      "durationSec": out.durationSec,
      "customerHint": out.hint.customerHint,
      "threadId": out.hint.threadId,
    ]
    if let mic = out.micPath { body["micPath"] = mic }
    if let sys = out.sysPath { body["sysPath"] = sys }
    if let acc = out.hint.accountId { body["accountId"] = acc }
    req.httpBody = try? JSONSerialization.data(withJSONObject: body)
    URLSession.shared.dataTask(with: req) { data, resp, err in
      if let err {
        DispatchQueue.main.async { completion(.failure(err)) }
        return
      }
      let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
      if let data,
         let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
         obj["ok"] as? Bool == true,
         let call = obj["call"] as? [String: Any],
         let id = call["id"] as? Int
      {
        DispatchQueue.main.async { completion(.success(id)) }
      } else {
        let msg = (data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }?["error"] as? String) ?? "HTTP \(code)"
        DispatchQueue.main.async {
          completion(.failure(NSError(domain: "Backend", code: code, userInfo: [NSLocalizedDescriptionKey: msg])))
        }
      }
    }.resume()
  }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate,
  WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandler, NSMenuDelegate
{
  let backend = Backend()
  let recorder = CallRecorder()
  let hotKey = GlobalHotKey()
  var window: NSWindow!
  var web: WKWebView!
  var status: NSStatusItem!
  var statusLine: NSMenuItem!
  var recMenuItem: NSMenuItem!
  var loginItem: NSMenuItem!
  var isUp = false
  var timer: Timer?
  // Bản mới: mã nguồn khác bản đang chạy (~/zalo-ca-nhan).
  var outdated = false
  var changes: [String] = []
  var updateBar: NSTitlebarAccessoryViewController!
  var updateButton: NSButton!
  var updateTop: NSMenuItem!
  var pendingUpdate = false  // Trí đã bấm cập nhật nhưng đang có lượt FB/LI chạy
  var recBar: NSTitlebarAccessoryViewController!
  var recButton: NSButton!
  var warnedScreenPerm = false

  func applicationDidFinishLaunching(_ note: Notification) {
    buildMainMenu()
    buildStatusItem()
    buildWindow()
    setupRecorder()
    guard backend.installed else {
      showMessage(
        "Chưa cài dịch vụ nền",
        "Chạy một lần trong Terminal:\n\nbash \"\(SOURCE_DIR)/scripts/install-service.sh\"\n\nrồi mở lại app.")
      return
    }
    boot(restart: false)
    checkUpdate()
    timer = Timer.scheduledTimer(withTimeInterval: 30, repeats: true) { [weak self] _ in
      self?.poll()
      self?.checkUpdate()
    }
  }

  func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool {
    showWindow()
    return true
  }

  // Đóng cửa sổ không thoát app: chấm trên thanh menu vẫn còn, cổng vẫn chạy nền.
  func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { false }

  // MARK: cổng

  func boot(restart: Bool) {
    setStatus(nil)
    web.loadHTMLString(Self.splash(restart ? "Đang khởi động lại…" : "Đang mở…"), baseURL: nil)
    DispatchQueue.global().async {
      let ok = self.backend.ensureRunning(restart: restart)
      DispatchQueue.main.async {
        self.setStatus(ok)
        if ok {
          self.web.load(URLRequest(url: self.backend.pageURL))
        } else {
          self.web.loadHTMLString(
            Self.splash("Cổng không khởi động được.<br><small>Xem log: menu ● → Xem log</small>"),
            baseURL: nil)
        }
      }
    }
  }

  func poll() {
    DispatchQueue.global().async {
      let ok = self.backend.healthy()
      DispatchQueue.main.async {
        let wasUp = self.isUp
        self.setStatus(ok)
        // Cổng vừa sống lại (launchd tự bật) → nạp lại trang đang hiện báo lỗi.
        if ok && !wasUp && self.web.url?.host != "127.0.0.1" {
          self.web.load(URLRequest(url: self.backend.pageURL))
        }
      }
    }
  }

  func setStatus(_ ok: Bool?) {
    isUp = ok == true
    let dot: NSColor, text: String
    switch ok {
    case .some(true): (dot, text) = (.systemGreen, "Cổng đang chạy · cổng \(backend.port)")
    case .some(false): (dot, text) = (.systemRed, "Cổng không trả lời")
    case .none: (dot, text) = (.systemOrange, "Đang khởi động…")
    }
    statusLine.title = text
    if !recorder.isRecording {
      status.button?.image = Self.dotImage(dot)
    }
  }

  static func dotImage(_ color: NSColor) -> NSImage {
    let img = NSImage(size: NSSize(width: 18, height: 18), flipped: false) { r in
      // Ngôi sao 4 cánh giống icon app.
      let c = NSPoint(x: 8, y: 10), r: CGFloat = 7.5
      let tips = [NSPoint(x: c.x, y: c.y + r), NSPoint(x: c.x + r, y: c.y),
                  NSPoint(x: c.x, y: c.y - r), NSPoint(x: c.x - r, y: c.y)]
      let star = NSBezierPath()
      star.move(to: tips[0])
      for i in 0..<4 {
        let a = tips[i], b = tips[(i + 1) % 4]
        let k = NSPoint(x: c.x + (a.x + b.x - 2 * c.x) * 0.16, y: c.y + (a.y + b.y - 2 * c.y) * 0.16)
        star.curve(to: b, controlPoint1: k, controlPoint2: k)
      }
      star.close()
      NSColor.black.setFill()
      star.fill()
      color.setFill()
      NSBezierPath(ovalIn: NSRect(x: 11, y: 0.5, width: 6.5, height: 6.5)).fill()
      return true
    }
    return img
  }

  static func splash(_ msg: String) -> String {
    """
    <html><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;
    font:15px -apple-system;color:#555;background:#f5f6f8">
    <style>@media (prefers-color-scheme: dark){body{background:#1e1f22!important;color:#aaa!important}}</style>
    <div style="text-align:center">\(msg)</div></body></html>
    """
  }

  // MARK: cửa sổ

  func buildWindow() {
    let cfg = WKWebViewConfiguration()
    cfg.websiteDataStore = .default()  // giữ cookie gw_token giữa các lần mở
    cfg.preferences.setValue(true, forKey: "developerExtrasEnabled")  // chuột phải → Inspect
    cfg.userContentController.add(self, name: "callRecorder")
    web = WKWebView(frame: .zero, configuration: cfg)
    web.navigationDelegate = self
    web.uiDelegate = self
    web.allowsBackForwardNavigationGestures = true
    web.allowsMagnification = true

    window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1320, height: 860),
      styleMask: [.titled, .closable, .miniaturizable, .resizable],
      backing: .buffered, defer: false)
    window.title = "Trợ lý"
    window.contentView = web
    window.isReleasedWhenClosed = false
    window.delegate = self
    window.minSize = NSSize(width: 720, height: 480)
    window.center()
    window.setFrameAutosaveName("MainWindow")
    buildUpdateBar()
    buildRecBar()
    window.makeKeyAndOrderFront(nil)
  }

  @objc func showWindow() {
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
  }

  // MARK: điều hướng — chỉ trang local ở trong app, còn lại mở trình duyệt

  func isLocal(_ url: URL?) -> Bool {
    guard let url else { return true }
    if url.scheme == "about" || url.scheme == "blob" || url.scheme == "data" { return true }
    return (url.host == "127.0.0.1" || url.host == "localhost") && url.port.map(String.init) == backend.port
  }

  func webView(
    _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    if isLocal(action.request.url) {
      decisionHandler(action.shouldPerformDownload ? .download : .allow)
    } else {
      if let u = action.request.url { NSWorkspace.shared.open(u) }
      decisionHandler(.cancel)
    }
  }

  func webView(
    _ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
    decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
  ) {
    let attach = (response.response as? HTTPURLResponse)?
      .value(forHTTPHeaderField: "Content-Disposition")?.lowercased().hasPrefix("attachment") == true
    decisionHandler(attach || !response.canShowMIMEType ? .download : .allow)
  }

  // target="_blank" / window.open
  func webView(
    _ webView: WKWebView, createWebViewWith cfg: WKWebViewConfiguration,
    for action: WKNavigationAction, windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    if let u = action.request.url {
      if isLocal(u) { webView.load(action.request) } else { NSWorkspace.shared.open(u) }
    }
    return nil
  }

  func webView(_ webView: WKWebView, didFail nav: WKNavigation!, withError error: Error) { poll() }
  func webView(_ webView: WKWebView, didFailProvisionalNavigation nav: WKNavigation!, withError error: Error) {
    if (error as NSError).code == NSURLErrorCancelled { return }
    poll()
  }
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

  // MARK: alert / confirm / prompt / chọn file

  func webView(
    _ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void
  ) {
    let a = NSAlert()
    a.messageText = message
    a.addButton(withTitle: "OK")
    a.beginSheetModal(for: window) { _ in completionHandler() }
  }

  func webView(
    _ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void
  ) {
    let a = NSAlert()
    a.messageText = message
    a.addButton(withTitle: "Đồng ý")
    a.addButton(withTitle: "Huỷ")
    a.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn) }
  }

  func webView(
    _ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
    defaultText: String?, initiatedByFrame frame: WKFrameInfo,
    completionHandler: @escaping (String?) -> Void
  ) {
    let a = NSAlert()
    a.messageText = prompt
    let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 320, height: 24))
    field.stringValue = defaultText ?? ""
    a.accessoryView = field
    a.addButton(withTitle: "OK")
    a.addButton(withTitle: "Huỷ")
    a.window.initialFirstResponder = field
    a.beginSheetModal(for: window) {
      completionHandler($0 == .alertFirstButtonReturn ? field.stringValue : nil)
    }
  }

  func webView(
    _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void
  ) {
    let p = NSOpenPanel()
    p.canChooseFiles = true
    p.canChooseDirectories = parameters.allowsDirectories
    p.allowsMultipleSelection = parameters.allowsMultipleSelection
    p.beginSheetModal(for: window) { completionHandler($0 == .OK ? p.urls : nil) }
  }

  // MARK: tải file về ~/Downloads

  func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
    download.delegate = self
  }
  func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
    download.delegate = self
  }

  func download(
    _ download: WKDownload, decideDestinationUsing response: URLResponse,
    suggestedFilename: String, completionHandler: @escaping (URL?) -> Void
  ) {
    let dir = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0]
    var dest = dir.appendingPathComponent(suggestedFilename)
    let stem = dest.deletingPathExtension().lastPathComponent, ext = dest.pathExtension
    var i = 1
    while FileManager.default.fileExists(atPath: dest.path) {
      dest = dir.appendingPathComponent("\(stem) (\(i))" + (ext.isEmpty ? "" : ".\(ext)"))
      i += 1
    }
    completionHandler(dest)
  }

  func downloadDidFinish(_ download: WKDownload) {
    NSWorkspace.shared.activateFileViewerSelecting(
      [FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0]])
  }

  // MARK: menu

  func buildMainMenu() {
    let main = NSMenu()

    let appMenu = NSMenu()
    appMenu.addItem(withTitle: "Giới thiệu Trợ lý", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
    appMenu.addItem(.separator())
    appMenu.addItem(withTitle: "Cập nhật bản chạy…", action: #selector(updateRuntime), keyEquivalent: "u")
    appMenu.addItem(.separator())
    appMenu.addItem(withTitle: "Ẩn", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    appMenu.addItem(withTitle: "Thoát (cổng vẫn chạy nền)", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    main.addItem(withTitle: "", action: nil, keyEquivalent: "").submenu = appMenu

    // Không có menu Sửa thì ⌘C / ⌘V / ⌘A không chạy trong WKWebView.
    let edit = NSMenu(title: "Sửa")
    edit.addItem(withTitle: "Hoàn tác", action: Selector(("undo:")), keyEquivalent: "z")
    edit.addItem(withTitle: "Làm lại", action: Selector(("redo:")), keyEquivalent: "Z")
    edit.addItem(.separator())
    edit.addItem(withTitle: "Cắt", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
    edit.addItem(withTitle: "Sao chép", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
    edit.addItem(withTitle: "Dán", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
    edit.addItem(withTitle: "Chọn tất cả", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
    main.addItem(withTitle: "Sửa", action: nil, keyEquivalent: "").submenu = edit

    let view = NSMenu(title: "Xem")
    view.addItem(withTitle: "Tải lại", action: #selector(reload), keyEquivalent: "r")
    view.addItem(withTitle: "Quay lại", action: #selector(goBack), keyEquivalent: "[")
    view.addItem(.separator())
    view.addItem(withTitle: "Phóng to", action: #selector(zoomIn), keyEquivalent: "+")
    view.addItem(withTitle: "Thu nhỏ", action: #selector(zoomOut), keyEquivalent: "-")
    view.addItem(withTitle: "Cỡ gốc", action: #selector(zoomReset), keyEquivalent: "0")
    main.addItem(withTitle: "Xem", action: nil, keyEquivalent: "").submenu = view

    let win = NSMenu(title: "Cửa sổ")
    win.addItem(withTitle: "Thu nhỏ", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    win.addItem(withTitle: "Đóng", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    win.addItem(withTitle: "Trợ lý", action: #selector(showWindow), keyEquivalent: "1")
    main.addItem(withTitle: "Cửa sổ", action: nil, keyEquivalent: "").submenu = win
    NSApp.windowsMenu = win

    NSApp.mainMenu = main
  }

  func buildStatusItem() {
    status = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    status.button?.image = Self.dotImage(.systemOrange)
    status.button?.toolTip = "Trợ lý"
    let m = NSMenu()
    m.delegate = self
    statusLine = m.addItem(withTitle: "Đang khởi động…", action: nil, keyEquivalent: "")
    statusLine.isEnabled = false
    updateTop = m.addItem(withTitle: "⬆ Có bản mới — cập nhật…", action: #selector(updateRuntime), keyEquivalent: "")
    updateTop.isHidden = true
    m.addItem(.separator())
    recMenuItem = m.addItem(withTitle: "🎙️ Ghi cuộc gọi (⌥⌘R)", action: #selector(toggleRecordingAction), keyEquivalent: "")
    m.addItem(.separator())
    m.addItem(withTitle: "Mở cửa sổ", action: #selector(showWindow), keyEquivalent: "")
    m.addItem(withTitle: "Mở trong trình duyệt", action: #selector(openInBrowser), keyEquivalent: "")
    m.addItem(.separator())
    m.addItem(withTitle: "Khởi động lại cổng", action: #selector(restartGateway), keyEquivalent: "")
    m.addItem(withTitle: "Xem log", action: #selector(openLog), keyEquivalent: "")
    m.addItem(withTitle: "Mở thư mục chạy", action: #selector(openRuntime), keyEquivalent: "")
    m.addItem(withTitle: "Cập nhật bản chạy từ mã nguồn…", action: #selector(updateRuntime), keyEquivalent: "")
    m.addItem(.separator())
    loginItem = m.addItem(withTitle: "Hiện chấm này khi đăng nhập Mac", action: #selector(toggleLogin), keyEquivalent: "")
    m.addItem(.separator())
    m.addItem(withTitle: "Thoát app (cổng vẫn chạy nền)", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "")
    for item in m.items where item.action != nil && item.target == nil
      && item.action != #selector(NSApplication.terminate(_:))
    {
      item.target = self
    }
    status.menu = m
  }

  func menuWillOpen(_ menu: NSMenu) {
    loginItem.state = SMAppService.mainApp.status == .enabled ? .on : .off
    poll()
  }

  @objc func reload() {
    if web.url?.host == "127.0.0.1" { web.reload() } else { boot(restart: false) }
  }
  @objc func goBack() { web.goBack() }
  @objc func zoomIn() { web.pageZoom = min(web.pageZoom + 0.1, 3) }
  @objc func zoomOut() { web.pageZoom = max(web.pageZoom - 0.1, 0.5) }
  @objc func zoomReset() { web.pageZoom = 1 }
  @objc func openInBrowser() { NSWorkspace.shared.open(backend.pageURL) }
  @objc func restartGateway() { showWindow(); boot(restart: true) }
  @objc func openRuntime() { NSWorkspace.shared.open(URL(fileURLWithPath: RUNTIME)) }

  @objc func openLog() {
    let log = URL(fileURLWithPath: RUNTIME + "/logs/gateway.log")
    let console = URL(fileURLWithPath: "/System/Applications/Utilities/Console.app")
    NSWorkspace.shared.open([log], withApplicationAt: console, configuration: NSWorkspace.OpenConfiguration())
  }

  // MARK: bản mới

  /// Viên nhỏ màu cam cạnh 3 nút đóng/thu nhỏ (góc trái thanh tiêu đề), chỉ hiện khi có bản mới.
  func buildUpdateBar() {
    updateButton = NSButton(title: "", target: self, action: #selector(updateRuntime))
    updateButton.isBordered = false
    updateButton.wantsLayer = true
    updateButton.layer?.cornerRadius = 10
    updateButton.layer?.backgroundColor = NSColor.systemOrange.withAlphaComponent(0.16).cgColor
    updateButton.image = NSImage(systemSymbolName: "arrow.down.circle.fill", accessibilityDescription: nil)?
      .withSymbolConfiguration(.init(pointSize: 11, weight: .semibold))
    updateButton.imagePosition = .imageLeading
    updateButton.contentTintColor = .systemOrange
    updateButton.toolTip = "Cập nhật bản chạy (⌘U)"
    let box = NSView(frame: NSRect(x: 0, y: 0, width: 160, height: 28))
    box.addSubview(updateButton)
    updateBar = NSTitlebarAccessoryViewController()
    updateBar.view = box
    updateBar.layoutAttribute = .leading
    window.addTitlebarAccessoryViewController(updateBar)
    showUpdateBar(false)
    setUpdateTitle("Bản mới")
  }

  // isHidden của accessory ở góc trái không ăn → ẩn luôn view + nút.
  func showUpdateBar(_ on: Bool) {
    updateBar.isHidden = !on
    updateBar.view.isHidden = !on
    updateButton.isHidden = !on
  }

  func setUpdateTitle(_ text: String) {
    updateButton.attributedTitle = NSAttributedString(
      string: " " + text,
      attributes: [.foregroundColor: NSColor.systemOrange, .font: NSFont.systemFont(ofSize: 12, weight: .semibold)])
    updateButton.sizeToFit()
    let w = updateButton.frame.width + 16
    updateButton.frame = NSRect(x: 6, y: 4, width: w, height: 20)
    updateBar.view.frame.size.width = w + 12
  }

  /// So mã nguồn với bản chạy (src/, scripts/) + đọc THAY-DOI.md xem dòng nào chưa có ở bản chạy.
  func checkUpdate() {
    guard !SOURCE_DIR.isEmpty, FileManager.default.fileExists(atPath: SOURCE_DIR + "/src") else { return }
    DispatchQueue.global().async {
      let differ = ["src", "scripts"].contains {
        run("/usr/bin/diff", ["-rq", SOURCE_DIR + "/" + $0, RUNTIME + "/" + $0]) == 1
      }
      let news = Self.newChanges()
      let busy = (self.pendingUpdate && differ) ? self.backend.busy() : nil
      DispatchQueue.main.async {
        self.outdated = differ
        self.changes = news
        self.refreshUpdateUI()
        if self.pendingUpdate {
          if !differ { self.pendingUpdate = false } else if busy == nil { self.pendingUpdate = false; self.runUpdate() }
          return
        }
        self.maybeRemind()
      }
    }
  }

  static func bullets(_ path: String) -> [String] {
    guard let text = try? String(contentsOfFile: path, encoding: .utf8) else { return [] }
    return text.split(separator: "\n").map(String.init).filter { $0.hasPrefix("- ") }
      .map { String($0.dropFirst(2)) }
  }

  static func newChanges() -> [String] {
    let have = Set(bullets(RUNTIME + "/THAY-DOI.md"))
    return bullets(SOURCE_DIR + "/THAY-DOI.md").filter { !have.contains($0) }
  }

  func refreshUpdateUI() {
    let n = changes.count
    updateTop.isHidden = !outdated
    updateTop.title = pendingUpdate ? "⏳ Sẽ cập nhật khi lượt chạy xong" : "⬆ Có bản mới\(n > 0 ? " (\(n) thay đổi)" : "") — cập nhật…"
    showUpdateBar(outdated)
    setUpdateTitle(pendingUpdate ? "Cập nhật khi chạy xong" : "Bản mới\(n > 0 ? " · \(n) thay đổi" : "")")
    // Chữ cạnh ngôi sao trên thanh menu để dễ thấy.
    status.button?.imagePosition = .imageLeft
    if !recorder.isRecording {
      status.button?.title = outdated ? " Cập nhật" : ""
    }
  }

  /// Mỗi ngày nhắc một lần (từ 7h) khi có bản mới.
  func maybeRemind() {
    guard outdated else { return }
    let f = DateFormatter()
    f.dateFormat = "yyyy-MM-dd"
    let today = f.string(from: Date())
    let d = UserDefaults.standard
    guard d.string(forKey: "remindedUpdate") != today, Calendar.current.component(.hour, from: Date()) >= 7 else { return }
    d.set(today, forKey: "remindedUpdate")
    showWindow()
    updateRuntime()
  }

  @objc func updateRuntime() {
    let script = SOURCE_DIR + "/scripts/install-service.sh"
    guard FileManager.default.fileExists(atPath: script) else {
      showMessage("Không thấy mã nguồn", "Không có \(script).")
      return
    }
    let a = NSAlert()
    a.messageText = outdated ? "Có bản mới cho Trợ lý" : "Bản chạy đã mới nhất"
    let list = changes.prefix(12).map { "• " + $0 }.joined(separator: "\n")
    let more = changes.count > 12 ? "\n… và \(changes.count - 12) thay đổi nữa" : ""
    a.informativeText =
      (list.isEmpty ? (outdated ? "Có sửa nhỏ trong mã." : "Không có gì mới — cập nhật lại cũng được.") : "Có gì mới:\n\(list)\(more)")
      + "\n\nCổng tắt ~5 giây rồi bật lại. Phiên Zalo, .env, dữ liệu giữ nguyên."
    a.addButton(withTitle: "Cập nhật ngay")
    a.addButton(withTitle: "Để sau")
    guard a.runModal() == .alertFirstButtonReturn else { return }
    DispatchQueue.global().async {
      let busy = self.backend.busy()
      DispatchQueue.main.async {
        if let busy {
          self.pendingUpdate = true
          self.refreshUpdateUI()
          self.showMessage("\(busy) đang chạy", "Cập nhật lúc này sẽ cắt ngang lượt chạy. App sẽ tự cập nhật ngay khi \(busy) chạy xong.")
        } else {
          self.runUpdate()
        }
      }
    }
  }

  // Chạy install-service.sh trong Terminal để Trí thấy từng bước (đồng bộ mã, giữ data/.env).
  func runUpdate() {
    let script = SOURCE_DIR + "/scripts/install-service.sh"
    let quoted = script.replacingOccurrences(of: "'", with: "'\\''")
    let cmd = "bash '\(quoted)'".replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"")
    let osa = "tell application \"Terminal\" to do script \"\(cmd)\"\ntell application \"Terminal\" to activate"
    var err: NSDictionary?
    NSAppleScript(source: osa)?.executeAndReturnError(&err)
    // Terminal bị chặn (macOS chưa cho app điều khiển Terminal): trước đây lỗi bị nuốt, bấm như không.
    // Giờ chạy thẳng script ở nền, ghi log để xem lại.
    if err != nil {
      let log = RUNTIME + "/logs/cap-nhat.log"
      DispatchQueue.global().async {
        let code = run("/bin/bash", ["-c", "bash '\(quoted)' > '\(log)' 2>&1"])
        if code != 0 {
          DispatchQueue.main.async { self.showMessage("Cập nhật lỗi", "Script cập nhật thoát mã \(code). Xem \(log).") }
        }
      }
    }
    // Cổng sẽ tắt rồi bật lại: chờ rồi nạp lại trang, xem lại còn bản mới không.
    DispatchQueue.main.asyncAfter(deadline: .now() + 8) { self.boot(restart: false) }
    DispatchQueue.main.asyncAfter(deadline: .now() + 20) { self.checkUpdate() }
  }

  @objc func toggleLogin() {
    do {
      if SMAppService.mainApp.status == .enabled {
        try SMAppService.mainApp.unregister()
      } else {
        try SMAppService.mainApp.register()
      }
    } catch {
      showMessage("Không đổi được", error.localizedDescription)
    }
  }

  func showMessage(_ title: String, _ body: String) {
    let a = NSAlert()
    a.messageText = title
    a.informativeText = body
    a.runModal()
  }

  // MARK: ghi âm cuộc gọi (2 chiều Mic + Loa hệ thống)

  func setupRecorder() {
    recorder.onTick = { [weak self] on, sec in
      self?.refreshRecordingUI(on: on, sec: sec)
    }
    recorder.onWarning = { [weak self] title, body, prefsURL in
      guard let self, !self.warnedScreenPerm else { return }
      self.warnedScreenPerm = true
      let a = NSAlert()
      a.messageText = title
      a.informativeText = body
      if prefsURL != nil { a.addButton(withTitle: "Mở Cài đặt hệ thống") }
      a.addButton(withTitle: "Để sau")
      if a.runModal() == .alertFirstButtonReturn, let prefsURL {
        NSWorkspace.shared.open(prefsURL)
      }
    }
    hotKey.register { [weak self] in
      self?.toggleRecordingAction()
    }
  }

  func buildRecBar() {
    recButton = NSButton(title: "", target: self, action: #selector(toggleRecordingAction))
    recButton.isBordered = false
    recButton.wantsLayer = true
    recButton.layer?.cornerRadius = 10
    recButton.imagePosition = .imageLeading
    recButton.toolTip = "Ghi âm 2 chiều cuộc gọi Zalo/Meet trên Mac (⌥⌘R)"
    let box = NSView(frame: NSRect(x: 0, y: 0, width: 130, height: 28))
    box.addSubview(recButton)
    recBar = NSTitlebarAccessoryViewController()
    recBar.view = box
    recBar.layoutAttribute = .trailing
    window.addTitlebarAccessoryViewController(recBar)
    refreshRecordingUI(on: false, sec: 0)
  }

  static func fmtDur(_ sec: Int) -> String {
    String(format: "%02d:%02d", sec / 60, sec % 60)
  }

  func refreshRecordingUI(on: Bool, sec: Int) {
    let dur = Self.fmtDur(sec)
    if on {
      recMenuItem.title = "⏹ Dừng ghi & tự note (\(dur)) (⌥⌘R)"
      status.button?.image = Self.dotImage(.systemRed)
      status.button?.imagePosition = .imageLeft
      status.button?.title = " ● \(dur)"
      recButton.layer?.backgroundColor = NSColor.systemRed.cgColor
      recButton.image = NSImage(systemSymbolName: "stop.circle.fill", accessibilityDescription: nil)?
        .withSymbolConfiguration(.init(pointSize: 11, weight: .semibold))
      recButton.contentTintColor = .white
      recButton.attributedTitle = NSAttributedString(
        string: " Dừng \(dur)",
        attributes: [.foregroundColor: NSColor.white, .font: NSFont.monospacedDigitSystemFont(ofSize: 12, weight: .semibold)])
    } else {
      recMenuItem.title = "🎙️ Ghi cuộc gọi (⌥⌘R)"
      status.button?.image = Self.dotImage(isUp ? .systemGreen : .systemRed)
      status.button?.title = outdated ? " Cập nhật" : ""
      recButton.layer?.backgroundColor = NSColor.systemRed.withAlphaComponent(0.12).cgColor
      recButton.image = NSImage(systemSymbolName: "mic.fill", accessibilityDescription: nil)?
        .withSymbolConfiguration(.init(pointSize: 11, weight: .semibold))
      recButton.contentTintColor = .systemRed
      recButton.attributedTitle = NSAttributedString(
        string: " Ghi cuộc gọi",
        attributes: [.foregroundColor: NSColor.systemRed, .font: NSFont.systemFont(ofSize: 12, weight: .semibold)])
    }
    recButton.sizeToFit()
    let w = recButton.frame.width + 16
    recButton.frame = NSRect(x: 4, y: 4, width: w, height: 20)
    recBar.view.frame.size.width = w + 12
    web?.evaluateJavaScript("window.__setMacRecState && window.__setMacRecState(\(on ? "true" : "false"), \(sec))", completionHandler: nil)
  }

  func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
    guard message.name == "callRecorder", let dict = message.body as? [String: Any] else { return }
    let action = dict["action"] as? String ?? "toggle"
    var hint = CallRecorder.Hint()
    hint.customerHint = dict["customerHint"] as? String ?? ""
    if let acc = dict["accountId"] as? Int { hint.accountId = acc }
    hint.threadId = dict["threadId"] as? String ?? ""
    if action == "toggle" {
      toggleRecording(hint: hint)
    }
  }

  @objc func toggleRecordingAction() {
    if recorder.isRecording {
      toggleRecording(hint: .init())
      return
    }
    guard let web else {
      toggleRecording(hint: .init())
      return
    }
    let js = "(function(){var inp=document.getElementById('call-hint');var h=(inp&&inp.value.trim())||(window.currentData&&window.currentData.thread&&window.currentData.thread.name)||'';return {hint:h,acc:(window.current&&window.current.acc)||0,tid:(window.current&&window.current.tid)||''};})()"
    web.evaluateJavaScript(js) { [weak self] val, _ in
      var hint = CallRecorder.Hint()
      if let d = val as? [String: Any] {
        hint.customerHint = d["hint"] as? String ?? ""
        if let acc = d["acc"] as? Int, acc > 0 { hint.accountId = acc }
        hint.threadId = d["tid"] as? String ?? ""
      }
      self?.toggleRecording(hint: hint)
    }
  }

  func toggleRecording(hint: CallRecorder.Hint) {
    if recorder.isRecording {
      NSSound(named: "Pop")?.play()
      recorder.stop { [weak self] out in
        guard let self else { return }
        if out.micPath == nil && out.sysPath == nil {
          self.showMessage("Không có dữ liệu âm thanh", "Cuộc gọi quá ngắn hoặc chưa thu được âm thanh.")
          return
        }
        self.backend.ingestCall(out) { res in
          switch res {
          case .success(let callId):
            self.showWindow()
            self.web.evaluateJavaScript("window.__onMacCallIngested && window.__onMacCallIngested(\(callId))", completionHandler: nil)
          case .failure(let err):
            self.showMessage("Không gửi bản ghi về cổng được", err.localizedDescription)
          }
        }
      }
    } else {
      recorder.start(hint: hint) { [weak self] res in
        switch res {
        case .success:
          NSSound(named: "Tink")?.play()
        case .failure(let err):
          self?.showMessage("Chưa ghi âm được", err.localizedDescription)
        }
      }
    }
  }
}

@main
enum TroLyMain {
  static func main() {
    let app = NSApplication.shared
    let delegate = AppDelegate()
    app.delegate = delegate
    app.setActivationPolicy(.regular)
    app.run()
  }
}
