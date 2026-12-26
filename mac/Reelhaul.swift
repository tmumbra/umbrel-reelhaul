// Reelhaul for the Mac. Everything it needs is inside the app: this file shows the window and starts the rest.
// It adds what a web page cannot do: open every magnet link, choose a folder, show news on the Dock and in notifications, and update itself.
import AppKit
import dnssd
import ServiceManagement
import UserNotifications
import Vision
import WebKit

private let folderKey = "folder"
private let usualPort = 7335  // the page keeps what it remembers only at the same address
private let downloads = "https://github.com/tmumbra/umbrel-reelhaul/releases/latest/download/"

/// The kind of Mac this is, and the kind the programs inside this app are for. There is one app for each.
enum Chip: String {
    case apple = "arm64", intel = "x86_64"

    static let mac: Chip = {
        var apple: Int32 = 0, size = MemoryLayout<Int32>.size
        return sysctlbyname("hw.optional.arm64", &apple, &size, nil, 0) == 0 && apple == 1 ? .apple : .intel
    }()
    static let inside: Chip? = [mac, .apple, .intel].first {
        FileManager.default.fileExists(atPath: Bundle.main.resourceURL!.appendingPathComponent("tools/\($0.rawValue)").path)
    }
    var zip: String { self == .apple ? "Reelhaul-Mac.zip" : "Reelhaul-Mac-Intel.zip" }
    var disk: String { self == .apple ? "Reelhaul-Mac.dmg" : "Reelhaul-Mac-Intel.dmg" }
}
private let latestRelease = URL(string: downloads + Chip.mac.zip)!
private let releasesPage = URL(string: "https://github.com/tmumbra/umbrel-reelhaul/releases/latest")!

/// The page that shows this magnet link. The user still decides there.
func page(for magnet: URL, on address: URL) -> URL? {
    guard magnet.scheme?.lowercased() == "magnet",
          let link = magnet.absoluteString.addingPercentEncoding(withAllowedCharacters: .alphanumerics) else { return nil }
    return URL(string: "#get/" + link, relativeTo: address)?.absoluteURL
}

/// The part of Reelhaul that works: it downloads, sorts and answers the page. It is the same code that runs on an Umbrel.
final class Worker {
    private var process: Process?
    private var lifeline: Pipe?  // it ends itself when this pipe closes, so nothing stays behind after a crash
    /// What the programs inside say when something is wrong. Written again at every start, and only on this Mac.
    static let log = FileManager.default.temporaryDirectory.appendingPathComponent("Reelhaul.log")

    /// The last thing it said, for the window that tells what happened.
    static var lastWords: String {
        let text = (try? String(contentsOf: log, encoding: .utf8)) ?? ""
        return String(text.split(separator: "\n").last ?? "").prefix(300).description
    }

    func start(folder: URL, ready: @escaping (URL) -> Void, stopped: @escaping () -> Void) throws {
        let inside = Bundle.main.resourceURL!, tools = inside.appendingPathComponent("tools")
        let machine = Chip.inside?.rawValue ?? Chip.mac.rawValue
        let process = Process(), output = Pipe(), lifeline = Pipe()
        FileManager.default.createFile(atPath: Self.log.path, contents: nil)
        process.executableURL = tools.appendingPathComponent(machine + "/python/bin/python3")
        process.arguments = ["-E", "-s", "-B", "-u", inside.appendingPathComponent("app/main.py").path]
        process.environment = ["HOME": NSHomeDirectory(), "PATH": "/usr/bin:/bin", "LANG": "en_US.UTF-8", "TMPDIR": NSTemporaryDirectory(),
                               "PORT": String(usualPort), "LIBRARY_DIR": folder.path, "TOOLS_DIR": tools.path, "NOTIFY_COMMAND": ""]
        process.standardInput = lifeline
        process.standardOutput = output
        process.standardError = (try? FileHandle(forWritingTo: Self.log)) ?? FileHandle.nullDevice
        var said = ""
        output.fileHandleForReading.readabilityHandler = { handle in
            let data = handle.availableData
            if data.isEmpty { return handle.readabilityHandler = nil }
            guard said.count < 10_000 else { return }
            said += String(decoding: data, as: UTF8.self)
            guard let line = said.range(of: "Reelhaul listening on [0-9]+\n", options: .regularExpression) else { return }
            let port = said[line].filter(\.isNumber)
            said = String(repeating: " ", count: 10_000)  // once is enough
            DispatchQueue.main.async { ready(URL(string: "http://127.0.0.1:\(port)/")!) }
        }
        process.terminationHandler = { [weak self] ended in
            DispatchQueue.main.async { if self?.process === ended { stopped() } }
        }
        try process.run()
        (self.process, self.lifeline) = (process, lifeline)
    }

    /// Ends it, with the programs it started, and then goes on.
    func stop(then next: @escaping () -> Void) {
        guard let process, process.isRunning else { return next() }
        self.process = nil
        process.terminationHandler = { _ in DispatchQueue.main.async(execute: next) }
        process.terminate()
    }
}

final class App: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, UNUserNotificationCenterDelegate {
    private var window: NSWindow!
    private var web: WKWebView!
    private var waiting: URL?  // a magnet link that came before the page was ready
    private var address: URL?  // where the page is, as soon as it can be shown
    private let worker = Worker()
    private var starts = 0
    private let homeName = HomeName()
    private var colors: NSKeyValueObservation?
    private var fading: Timer?
    private var folder: URL {
        UserDefaults.standard.string(forKey: folderKey).map { URL(fileURLWithPath: $0) } ?? FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0]
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard rightApp() else { return }
        makeMenu()
        makeWindow()
        let actions = ["Watch", "Open"].map { name in
            UNNotificationCategory(identifier: name, actions: [UNNotificationAction(identifier: "open", title: name, options: .foreground),
                                                               UNNotificationAction(identifier: "later", title: "Later")], intentIdentifiers: [])
        }
        UNUserNotificationCenter.current().setNotificationCategories(Set(actions))
        UNUserNotificationCenter.current().delegate = self
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
        start()
    }

    /// The app for the other kind of Mac says so, and gets the right one, instead of just not working.
    private func rightApp() -> Bool {
        guard Chip.inside != Chip.mac else { return true }
        let alert = NSAlert()
        alert.messageText = "Right app, wrong Mac"
        alert.informativeText = Chip.mac == .intel ? "This Reelhaul is for Apple silicon, and your Mac has an Intel processor. Get the Intel one, it feels right at home here."
            : "This Reelhaul is for Intel, and your Mac has Apple silicon. Get the Apple silicon one, it is much faster here."
        alert.addButton(withTitle: "Get the Right One")
        alert.addButton(withTitle: "Quit")
        if alert.runModal() == .alertFirstButtonReturn { NSWorkspace.shared.open(URL(string: downloads + Chip.mac.disk)!) }
        NSApp.terminate(nil)
        return false
    }

    // MARK: the part that works

    private func start() {
        address = nil
        say("Starting Reelhaul", "")
        do {
            try worker.start(folder: folder, ready: { [weak self] address in
                self?.address = address
                self?.load()
            }, stopped: { [weak self] in self?.startAgain() })
        } catch { say("Reelhaul could not start", error.localizedDescription) }
    }

    /// It should never end by itself. If it does, it starts again, but not forever.
    private func startAgain() {
        starts += 1
        guard starts <= 5 else { return say("Reelhaul could not start", "Take a picture of this and send it to whoever gave you Reelhaul. " + Worker.lastWords) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in self?.start() }
    }

    func applicationShouldTerminate(_ app: NSApplication) -> NSApplication.TerminateReply {
        guard window != nil else { return .terminateNow }
        worker.stop { app.reply(toApplicationShouldTerminate: true) }
        return .terminateLater
    }

    @objc private func chooseFolder() {
        let panel = NSOpenPanel()
        panel.message = "Where should Reelhaul save your downloads?"
        panel.prompt = "Use This Folder"
        panel.directoryURL = folder
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.canCreateDirectories = true
        panel.beginSheetModal(for: window) { [weak self] answer in
            guard let self, answer == .OK, let chosen = panel.url, chosen != folder else { return }
            UserDefaults.standard.set(chosen.path, forKey: folderKey)
            worker.stop { self.start() }
        }
    }

    // MARK: the window

    private func makeWindow() {
        let settings = WKWebViewConfiguration()
        settings.userContentController.add(self, name: "reelhaul")
        if #available(macOS 14, *) { settings.preferences.inactiveSchedulingPolicy = .none }  // it keeps looking for news while the window is closed
        settings.allowsAirPlayForMediaPlayback = true
        if #available(macOS 12.3, *) { settings.preferences.isElementFullscreenEnabled = true }  // the player, with its own bar
        settings.mediaTypesRequiringUserActionForPlayback = []  // a film starts when Play is pressed in the page
        web = WKWebView(frame: .zero, configuration: settings)
        web.navigationDelegate = self
        web.uiDelegate = self
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1240, height: 820),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Reelhaul"
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden  // the page has the name already, and here it could lie over the three buttons
        colors = web.observe(\.themeColor, options: [.initial, .new]) { [weak self] _, _ in
            DispatchQueue.main.async { self?.wearPageColors() }
        }
        window.minSize = NSSize(width: 380, height: 480)
        for (name, full) in [(NSWindow.didEnterFullScreenNotification, true), (NSWindow.didExitFullScreenNotification, false)] {
            NotificationCenter.default.addObserver(forName: name, object: window, queue: .main) { [weak self] _ in self?.tellPage(full: full) }
        }
        window.isReleasedWhenClosed = false
        window.contentView = web
        window.center()
        window.setFrameAutosaveName("main")
        let start = UserDefaults.standard.string(forKey: Self.startKey)  // after an update by itself nothing comes to the front
        UserDefaults.standard.removeObject(forKey: Self.startKey)
        if start == nil { show() } else if start == "behind" { window.orderBack(nil) }
    }

    /// The title bar has the color of the page, also when the rest of the Mac is dark.
    private func wearPageColors() {
        let color = (web.themeColor ?? NSColor(red: 0.965, green: 0.918, blue: 0.839, alpha: 1)).usingColorSpace(.sRGB)
        let look = NSAppearance(named: (color?.brightnessComponent ?? 1) < 0.5 ? .darkAqua : .aqua)
        fading?.invalidate()
        guard let color, window.isVisible, let old = window.backgroundColor?.usingColorSpace(.sRGB), old != color else {
            window.backgroundColor = color
            window.appearance = look
            return
        }
        let began = Date()  // as long as the page fades between light and dark, so they arrive together
        fading = Timer.scheduledTimer(withTimeInterval: 1 / 60, repeats: true) { [weak self] timer in
            let part = min(1, Date().timeIntervalSince(began) / 0.28)
            self?.window.backgroundColor = part < 1 ? old.blended(withFraction: part * part * (3 - 2 * part), of: color) : color
            if part >= 0.5, self?.window.appearance?.name != look?.name { self?.window.appearance = look }
            if part >= 1 { timer.invalidate() }
        }
    }

    @objc private func show() {
        guard window != nil else { return }
        window.makeKeyAndOrderFront(nil)
        if #available(macOS 14, *) { NSApp.activate() } else { NSApp.activate(ignoringOtherApps: true) }
    }

    func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool {
        show()
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { false }

    @objc private func load() {
        if let address { web.load(URLRequest(url: address)) }
    }

    private func say(_ title: String, _ text: String) {
        let safe = text.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
        web.loadHTMLString("<meta name=color-scheme content='light'><body style='font:15px -apple-system;background:#fbf5ea;color:#2b241d;display:grid;place-items:center;height:90vh;text-align:center'>"
            + "<div><b>\(title)</b><p>\(safe)</div>", baseURL: nil)
    }

    // MARK: magnet links

    func application(_ app: NSApplication, open urls: [URL]) {
        guard let magnet = urls.first(where: { $0.scheme?.lowercased() == "magnet" }) else { return }
        waiting = magnet
        if window != nil { show() }
        openWaiting()
    }

    /// A page inside Reelhaul that a notification leads to.
    private func open(page place: String) {
        guard let address, ["#play/", "#live/", "#open/", "#download", "#calendar", "#overview"].contains(where: place.hasPrefix),
              let target = URL(string: place, relativeTo: address)?.absoluteURL else { return }
        web.load(URLRequest(url: target))
    }

    private func openWaiting() {
        guard let web, !web.isLoading, let address, belongs(web.url), let magnet = waiting, let target = page(for: magnet, on: address) else { return }
        waiting = nil
        web.load(URLRequest(url: target))  // only the part after # changes, so the page stays
    }

    func webView(_ web: WKWebView, didFinish navigation: WKNavigation!) {
        openWaiting()
        if window.styleMask.contains(.fullScreen) { tellPage(full: true) }
    }

    func webViewWebContentProcessDidTerminate(_ web: WKWebView) { load() }

    // MARK: only Reelhaul lives in this window

    private func belongs(_ url: URL?) -> Bool {
        address != nil && url?.scheme == address?.scheme && url?.host == address?.host && url?.port == address?.port
    }

    func webView(_ web: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if url.scheme == "about" || belongs(url) { return decisionHandler(.allow) }
        if let frame = action.targetFrame, !frame.isMainFrame, action.navigationType != .linkActivated {
            return decisionHandler(url.scheme == "https" ? .allow : .cancel)  // the player of YouTube or Twitch: the page allows no other frames
        }
        if action.navigationType == .linkActivated { openOutside(url) }
        decisionHandler(.cancel)
    }

    /// Lets the person choose a file for the page, such as a saved setup. Without this, macOS shows nothing at all.
    func webView(_ web: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.beginSheetModal(for: window) { answer in completionHandler(answer == .OK ? panel.urls : nil) }
    }

    func webView(_ web: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { openOutside(url) }
        return nil
    }

    private func openOutside(_ url: URL) {
        if ["http", "https"].contains(url.scheme) { NSWorkspace.shared.open(url) }
    }

    /// The page cannot see that the window fills the screen, and its player needs a way out of it.
    private func tellPage(full: Bool) {
        web.evaluateJavaScript("dispatchEvent(new CustomEvent('windowfull', {detail: \(full)})); 0")
    }

    // MARK: the small window of a film

    /// The window as it was, while a film plays in a small one that stays above the others.
    private var large: (frame: NSRect, least: NSSize)?

    private func makeWindow(small: Bool) {
        guard small != (large != nil) else { return }
        if small {
            large = (window.frame, window.minSize)
            window.setFrameAutosaveName("")  // the next start has the large window again
            window.minSize = NSSize(width: 320, height: 180)
            window.styleMask.insert(.fullSizeContentView)
            window.level = .floating
            window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
            let screen = (window.screen ?? NSScreen.main)?.visibleFrame ?? window.frame, size = NSSize(width: 480, height: 270)
            window.setFrame(NSRect(x: screen.maxX - size.width - 20, y: screen.minY + 20, width: size.width, height: size.height), display: true, animate: true)
        } else if let before = large {
            large = nil
            window.level = .normal
            window.collectionBehavior = []
            window.styleMask.remove(.fullSizeContentView)
            window.minSize = before.least
            window.setFrame(before.frame, display: true, animate: true)
            window.setFrameAutosaveName("main")
        }
    }

    /// A small file from the page, saved where the user says.
    private func save(_ text: String, as name: String) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = (name as NSString).lastPathComponent
        panel.beginSheetModal(for: window) { answer in
            guard answer == .OK, let file = panel.url else { return }
            do { try Data(text.utf8).write(to: file) } catch { NSAlert(error: error).runModal() }
        }
    }

    // MARK: notifications

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let origin = message.frameInfo.securityOrigin
        guard let address, origin.host == address.host, origin.port == address.port, let news = message.body as? [String: Any] else { return }
        if news["ask"] as? String == "folder" { return chooseFolder() }
        if let version = news["update"] as? String { return update(to: version, quietly: news["quiet"] as? Bool == true) }
        if news["airplay"] as? Bool == true {  // from here macOS takes it as a press, also when the film needed a moment
            return web.evaluateJavaScript("document.querySelector('#player video')?.webkitShowPlaybackTargetPicker(); 0")
        }
        if news["settings"] as? String == "network" {
            _ = NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_LocalNetwork")!)
            return
        }
        if news["full"] as? Bool == false {
            if window.styleMask.contains(.fullScreen) { window.toggleFullScreen(nil) }
            return
        }
        if let small = news["small"] as? Bool { return makeWindow(small: small) }
        if let file = news["save"] as? [String: String], let name = file["name"], let text = file["text"] { return save(text, as: name) }
        if let name = news["face"] as? String, let picture = (news["picture"] as? String).flatMap(URL.init), belongs(picture) { return findFace(name, on: picture) }
        if let name = news["cast"] as? String, let shots = (news["shots"] as? [String])?.prefix(20).compactMap(URL.init), !shots.isEmpty, shots.allSatisfy(belongs) { return findStar(name, on: shots) }
        if let port = news["share"] as? Int { return homeName.announce(port: port) }
        if let dock = news["dock"] as? [String: Any] { return showOnDock(news: dock["news"] as? Int ?? 0, progress: dock["progress"] as? Double ?? -1) }
        guard let title = news["title"] as? String else { return }
        let content = UNMutableNotificationContent()
        content.title = String(title.prefix(100))
        content.body = String((news["text"] as? String ?? "").prefix(200))
        content.sound = .default
        if let place = news["open"] as? String {
            content.userInfo = ["open": String(place.prefix(2000))]
            content.categoryIdentifier = news["button"] as? String == "Watch" ? "Watch" : "Open"
        }
        if let poster = picture(from: news["picture"] as? String ?? "") { content.attachments = [poster] }
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
    }

    /// Where the face is on a poster, for the hologram behind a film. A poster without one says so.
    private func findFace(_ name: String, on picture: URL) {
        URLSession.shared.dataTask(with: picture) { [weak self] data, _, _ in
            guard let data, let image = NSBitmapImageRep(data: data)?.cgImage else { return }
            self?.tell("face", ["id": name, "at": Eyes.face(image) ?? NSNull()])
        }.resume()
    }

    /// The audition: who among these pictures of a film becomes its hologram. One film at a time, and behind everything else.
    private func findStar(_ name: String, on shots: [URL]) {
        Self.stage.async { [weak self] in
            let pictures = shots.map { url in (try? Data(contentsOf: url)).flatMap { NSBitmapImageRep(data: $0)?.cgImage } }
            guard pictures.allSatisfy({ $0 != nil }) else { return }  // another day
            guard let star = Eyes.star(pictures.compactMap { $0 }) else { return }
            self?.tell("star", ["id": name, "shot": star.shot, "at": star.face])
        }
    }
    private static let stage = DispatchQueue(label: "stage", qos: .background)

    private func tell(_ what: String, _ news: [String: Any]) {
        guard let json = try? JSONSerialization.data(withJSONObject: news), let text = String(data: json, encoding: .utf8) else { return }
        DispatchQueue.main.async { self.web.evaluateJavaScript("dispatchEvent(new CustomEvent('\(what)', {detail: \(text)})); 0") }
    }

    /// The poster that comes with the news. macOS moves the file into its own store.
    private func picture(from text: String) -> UNNotificationAttachment? {
        guard let data = Data(base64Encoded: text), data.count > 100 else { return nil }
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + (data.first == 0x89 ? ".png" : ".jpg"))
        guard (try? data.write(to: file)) != nil else { return nil }
        return try? UNNotificationAttachment(identifier: "poster", url: file)
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
        DispatchQueue.main.async { done(NSApp.isActive && self.window.isVisible ? [] : [.banner, .sound]) }  // the open page tells it already
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
        let content = response.notification.request.content
        if response.actionIdentifier == "later" {  // it comes back once, in three hours
            let again = UNMutableNotificationContent()
            (again.title, again.body, again.sound, again.userInfo, again.categoryIdentifier) = (content.title, content.body, .default, content.userInfo, content.categoryIdentifier)
            center.add(UNNotificationRequest(identifier: UUID().uuidString, content: again, trigger: UNTimeIntervalNotificationTrigger(timeInterval: 3 * 3600, repeats: false))) { _ in done() }
            return
        }
        let place = content.userInfo["open"] as? String
        DispatchQueue.main.async {
            self.show()
            if let place { self.open(page: place) }
            done()
        }
    }

    // MARK: the Dock

    private lazy var dockPicture = DockPicture()

    /// A number for news the user has not seen, and one bar for everything that is downloading.
    private func showOnDock(news: Int, progress: Double) {
        NSApp.dockTile.badgeLabel = news > 0 ? String(min(news, 99)) : nil
        let wanted = progress >= 0 ? dockPicture : nil
        if NSApp.dockTile.contentView !== wanted { NSApp.dockTile.contentView = wanted }
        dockPicture.progress = max(0, min(1, progress))
        NSApp.dockTile.display()
    }

    // MARK: updates

    private static let startKey = "startAs"

    /// Fetches the newest Reelhaul from GitHub, checks that it is Reelhaul at that version, and swaps it in after quitting.
    /// The user's folder, settings and downloads live outside the app and stay as they are.
    /// Quietly: only while nobody has touched this Mac for ten minutes, at most once a day, without a word, and with the window left as it was.
    private func update(to version: String, quietly: Bool = false) {
        let place = Bundle.main.bundleURL
        if quietly {
            let key = "quietUpdate", now = Date().timeIntervalSince1970, anything = CGEventType(rawValue: ~0)!
            guard !NSApp.isActive || !window.isVisible, window.attachedSheet == nil, now - UserDefaults.standard.double(forKey: key) > 86_400,
                  CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: anything) > 600,
                  !place.path.contains("/AppTranslocation/"), FileManager.default.isWritableFile(atPath: place.deletingLastPathComponent().path) else { return }
            UserDefaults.standard.set(now, forKey: key)
        }
        guard !place.path.contains("/AppTranslocation/"), FileManager.default.isWritableFile(atPath: place.deletingLastPathComponent().path) else {
            tell("Move Reelhaul to Applications first", "macOS runs it from a locked place now, so it cannot update itself. Drag it into Applications, open it again, and press Update.")
            return
        }
        URLSession.shared.downloadTask(with: latestRelease) { [weak self] file, response, _ in
            let worked = (response as? HTTPURLResponse)?.statusCode == 200
            let new = worked ? file.flatMap { self?.unpack($0, expecting: version) } : nil
            DispatchQueue.main.async {
                guard let self else { return }
                guard let new else { return quietly ? () : self.updateFailed() }
                if quietly { UserDefaults.standard.set(self.window.isVisible && !self.window.isMiniaturized ? "behind" : "hidden", forKey: Self.startKey) }
                self.swap(place, for: new, quietly: quietly)
            }
        }.resume()
    }

    /// The app inside the download, if it is Reelhaul at the expected version and its seal is whole.
    private func unpack(_ zip: URL, expecting version: String) -> URL? {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("reelhaul-update-" + UUID().uuidString)
        let app = folder.appendingPathComponent("Reelhaul.app")
        guard run("/usr/bin/ditto", "-x", "-k", zip.path, folder.path), let info = Bundle(url: app)?.infoDictionary,
              info["CFBundleIdentifier"] as? String == Bundle.main.bundleIdentifier, info["CFBundleShortVersionString"] as? String == version,
              run("/usr/bin/codesign", "--verify", "--deep", app.path) else { return nil }
        return app
    }

    /// After Reelhaul quits, a small script puts the new app in place of the old one and opens it.
    private func swap(_ place: URL, for new: URL, quietly: Bool) {
        let old = FileManager.default.temporaryDirectory.appendingPathComponent("Reelhaul-previous-" + UUID().uuidString + ".app")
        let script = """
        n=0; while kill -0 "$1" 2>/dev/null; do sleep 0.2; n=$((n + 1)); [ $n = 100 ] && kill "$1"; done
        mv "$2" "$4" && mv "$3" "$2" || { [ -d "$2" ] || mv "$4" "$2"; }
        open $5 "$2"
        """
        let helper = Process()
        helper.executableURL = URL(fileURLWithPath: "/bin/sh")
        helper.arguments = ["-c", script, "reelhaul-update", String(getpid()), place.path, new.path, old.path, quietly ? "-g" : ""]
        guard (try? helper.run()) != nil else { return updateFailed() }
        // Not from here: this runs on the main queue, and quitting waits for an answer that comes on the same queue.
        NSApp.perform(#selector(NSApplication.terminate(_:)), with: nil, afterDelay: 0)
    }

    private func updateFailed() {
        tell("The update did not work", "Nothing changed. You can download the new Reelhaul from GitHub instead.")
        NSWorkspace.shared.open(releasesPage)
        load()
    }

    private func run(_ tool: String, _ arguments: String...) -> Bool {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: tool)
        process.arguments = arguments
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        guard (try? process.run()) != nil else { return false }
        process.waitUntilExit()
        return process.terminationStatus == 0
    }

    // MARK: the menu

    private func makeMenu() {
        let bar = NSMenu()
        func menu(_ title: String, _ items: [NSMenuItem]) {
            let holder = NSMenuItem(), inside = NSMenu(title: title)
            items.forEach(inside.addItem)
            holder.submenu = inside
            bar.addItem(holder)
        }
        func item(_ title: String, _ action: Selector?, _ key: String = "", to target: AnyObject? = nil) -> NSMenuItem {
            let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
            item.target = target
            return item
        }
        let login = item("Open at Login", #selector(switchLogin(_:)), to: self)
        if #available(macOS 13, *) { login.state = SMAppService.mainApp.status == .enabled ? .on : .off } else { login.isHidden = true }
        menu("Reelhaul", [item("About Reelhaul", #selector(about), to: self), .separator(),
                          item("Choose Download Folder…", #selector(chooseFolder), ",", to: self),
                          item("Open Magnet Links with Reelhaul", #selector(takeMagnets), to: self),
                          item("Allow Notifications…", #selector(openNotificationSettings), to: self), login, .separator(),
                          item("Hide Reelhaul", #selector(NSApplication.hide(_:)), "h"), item("Quit Reelhaul", #selector(NSApplication.terminate(_:)), "q")])
        menu("Edit", [item("Undo", Selector(("undo:")), "z"), item("Redo", Selector(("redo:")), "Z"), .separator(), item("Cut", #selector(NSText.cut(_:)), "x"),
                      item("Copy", #selector(NSText.copy(_:)), "c"), item("Paste", #selector(NSText.paste(_:)), "v"),
                      item("Select All", #selector(NSText.selectAll(_:)), "a")])
        menu("View", [item("Reload", #selector(load), "r", to: self), item("Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f")])
        menu("Window", [item("Show Reelhaul", #selector(show), "0", to: self), item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
                        item("Close", #selector(NSWindow.performClose(_:)), "w")])
        NSApp.mainMenu = bar
    }

    /// The name of this version, and its number for whoever has to help.
    @objc private func about() {
        let title = Bundle.main.object(forInfoDictionaryKey: "ReelhaulTitle") as? String
        NSApp.orderFrontStandardAboutPanel(options: title.map { [.applicationVersion: $0] } ?? [:])
        NSApp.activate(ignoringOtherApps: true)
    }

    @objc private func switchLogin(_ item: NSMenuItem) {
        guard #available(macOS 13, *) else { return }
        do {
            if item.state == .on { try SMAppService.mainApp.unregister() } else { try SMAppService.mainApp.register() }
            item.state = SMAppService.mainApp.status == .enabled ? .on : .off
        } catch { tell("That did not work", error.localizedDescription) }
    }

    /// Only the user can allow notifications, and macOS asks just once.
    @objc private func openNotificationSettings() {
        let id = Bundle.main.bundleIdentifier ?? ""
        NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=" + id)!)
    }

    @objc private func takeMagnets() {
        NSWorkspace.shared.setDefaultApplication(at: Bundle.main.bundleURL, toOpenURLsWithScheme: "magnet") { [weak self] error in
            DispatchQueue.main.async {
                if let error { self?.tell("That did not work", error.localizedDescription) } else { self?.tell("Done", "Magnet links open in Reelhaul now.") }
            }
        }
    }

    private func tell(_ title: String, _ text: String) {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = text
        alert.runModal()
    }
}

/// While Share to TV is on, this Mac is also called reelhaul.local at home, so a TV or iPad finds the films by that name.
final class HomeName {
    private var connection: DNSServiceRef?
    private var service: DNSServiceRef?
    private var record: DNSRecordRef?
    private var port = 0
    private var shared = ""
    private var taken = false  // another Mac at home has the name too, so both answer to it
    private var timer: Timer?

    func announce(port: Int) {
        self.port = port
        timer?.invalidate()
        timer = nil
        stop()
        guard port > 0 else { return }
        renew()
        timer = Timer.scheduledTimer(withTimeInterval: 30, repeats: true) { [weak self] _ in self?.renew() }  // the Mac may change its network
    }

    private func renew() {
        guard let (interface, address) = Self.homeAddress() else { return stop() }
        let now = "\(interface) \(address)"
        guard now != shared else { return }
        stop()
        shared = now
        guard DNSServiceCreateConnection(&connection) == kDNSServiceErr_NoError, let connection else { return }
        DNSServiceSetDispatchQueue(connection, .main)
        var bytes = address.bigEndian
        // As the only owner of the name, the Mac may also say that there is no second kind of address (IPv6).
        // Without that answer, every device waits five seconds for it before it opens the page.
        let flags = DNSServiceFlags(taken ? kDNSServiceFlagsShared : kDNSServiceFlagsUnique)
        _ = DNSServiceRegisterRecord(connection, &record, flags, interface, "reelhaul.local.",
                                     UInt16(kDNSServiceType_A), UInt16(kDNSServiceClass_IN), 4, &bytes, 120, { _, _, _, error, home in
            guard error == DNSServiceErrorType(kDNSServiceErr_NameConflict), let home else { return }
            let name = Unmanaged<HomeName>.fromOpaque(home).takeUnretainedValue()
            DispatchQueue.main.async { name.share() }
        }, Unmanaged.passUnretained(self).toOpaque())
        _ = DNSServiceRegister(&service, 0, interface, "Reelhaul", "_http._tcp", nil, "reelhaul.local.", UInt16(port).bigEndian, 0, nil, { _, _, _, _, _, _, _ in }, nil)
        if let service { DNSServiceSetDispatchQueue(service, .main) }
    }

    private func share() {
        guard !taken else { return }
        taken = true
        stop()
        renew()
    }

    private func stop() {
        if let service { DNSServiceRefDeallocate(service) }
        if let connection { DNSServiceRefDeallocate(connection) }
        service = nil
        connection = nil
        record = nil
        shared = ""
    }

    /// The Wi-Fi or cable address of this Mac at home: (interface number, IPv4 address).
    private static func homeAddress() -> (UInt32, UInt32)? {
        var list: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&list) == 0, let first = list else { return nil }
        defer { freeifaddrs(list) }
        for pointer in sequence(first: first, next: { $0.pointee.ifa_next }) {
            let entry = pointer.pointee
            let flags = Int32(entry.ifa_flags), name = String(cString: entry.ifa_name)
            guard let found = entry.ifa_addr, found.pointee.sa_family == UInt8(AF_INET), flags & IFF_UP != 0,
                  flags & IFF_LOOPBACK == 0, name.hasPrefix("en") else { continue }
            let address = found.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { $0.pointee.sin_addr.s_addr }
            return (if_nametoindex(name), UInt32(bigEndian: address))
        }
        return nil
    }
}

/// The app icon with one thin bar under it, drawn on the Dock while something downloads.
final class DockPicture: NSView {
    var progress = 0.0 { didSet { needsDisplay = true } }

    init() { super.init(frame: NSRect(x: 0, y: 0, width: 128, height: 128)) }
    required init?(coder: NSCoder) { nil }

    override func draw(_ dirtyRect: NSRect) {
        NSApp.applicationIconImage.draw(in: bounds)
        let track = NSRect(x: 18, y: 10, width: bounds.width - 36, height: 12)
        NSColor(calibratedRed: 0.98, green: 0.96, blue: 0.92, alpha: 0.95).setFill()
        NSBezierPath(roundedRect: track, xRadius: 4, yRadius: 4).fill()
        NSColor(calibratedRed: 0.81, green: 0.45, blue: 0.25, alpha: 1).setFill()
        let done = NSRect(x: track.minX + 2, y: track.minY + 2, width: max(8, (track.width - 4) * progress), height: track.height - 4)
        NSBezierPath(roundedRect: done, xRadius: 3, yRadius: 3).fill()
    }
}

@main
enum Main {
    static func main() {
        if CommandLine.arguments.contains("--check") { check() }
        let app = NSApplication.shared, delegate = App()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        withExtendedLifetime(delegate) { app.run() }
    }

    /// Reelhaul --check starts what is inside without a window, says if it works, and ends. For building, and for a Mac where it does not open.
    private static func check() -> Never {
        let system = ProcessInfo.processInfo.operatingSystemVersionString
        print("Mac: \(Chip.mac.rawValue), macOS \(system). App: \(Chip.inside?.rawValue ?? "nothing inside")")
        guard Chip.inside == Chip.mac || CommandLine.arguments.contains("--anyway") else { print("This is the app for the other kind of Mac"); exit(1) }
        let worker = Worker(), folder = FileManager.default.temporaryDirectory.appendingPathComponent("reelhaul-check-\(getpid())")
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        func end(_ text: String, _ code: Int32) {
            print(text)
            worker.stop {
                try? FileManager.default.removeItem(at: folder)
                exit(code)
            }
        }
        do {
            try worker.start(folder: folder, ready: { address in
                let page = (try? String(contentsOf: address, encoding: .utf8)) ?? ""
                end(page.contains("Reelhaul") ? "Works" : "The page did not answer", page.contains("Reelhaul") ? 0 : 1)
            }, stopped: { print("Stopped: " + Worker.lastWords); exit(1) })
        } catch { print("Could not start: \(error)"); exit(1) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 60) { end("No answer in a minute: " + Worker.lastWords, 1) }
        dispatchMain()
    }
}

/// Finds the face on a poster, in parts of the whole poster: [middle, from the top, width].
enum Eyes {
    /// The biggest face, or nothing. Then the face comes out of the film itself, see star.
    static func face(_ picture: CGImage) -> [Double]? {
        // a face that touches the edge is only half a face, and is not seen. So the poster is also looked at with a mirror along its edges
        for edge in [0, 0.3] {
            guard let seen = mirrored(picture, edge) else { continue }
            let faces = VNDetectFaceRectanglesRequest()
            try? VNImageRequestHandler(cgImage: seen).perform([faces])
            let all = 1 + 2 * edge, found = (faces.results ?? []).map(\.boundingBox).map { CGRect(x: $0.minX * all - edge, y: $0.minY * all - edge, width: $0.width * all, height: $0.height * all) }
            if let face = found.filter({ $0.width > 0.08 && 0...1 ~= $0.midX && 0...1 ~= $0.midY }).max(by: { $0.width < $1.width }) { return at(face, abs(face.width - 0.45) < 0.001 ? 0.448 : face.width) }
        }
        return nil
    }
    /// The audition: who is the star in a few pictures of a film, and which close-up shows the star best. Whoever keeps coming back is the star.
    /// [middle, from the top, width] on that picture, or -1 when nobody is good enough. Nothing at all when this device cannot judge: then another one does it.
    /// Nothing about anybody is kept: the pictures are only compared with each other.
    static func star(_ shots: [CGImage]) -> (shot: Int, face: [Double])? {
        struct Act { let shot: Int, box: CGRect, good: Double, clear: Double, head: VNFeaturePrintObservation? }
        var all: [Act] = []
        for (i, shot) in shots.enumerated() {
            let look = VNDetectFaceCaptureQualityRequest(), read = VNDetectTextRectanglesRequest()
            let eyes = VNImageRequestHandler(cgImage: shot)
            try? eyes.perform([look]); try? eyes.perform([read])
            guard let faces = look.results, faces.allSatisfy({ 0.001...0.999 ~= $0.faceCaptureQuality ?? 0 }) else { return nil }
            let points = VNDetectFaceLandmarksRequest()
            points.inputFaceObservations = faces
            if !faces.isEmpty { try? eyes.perform([points]) }
            let w = Double(shot.width), h = Double(shot.height), letters = (read.results ?? []).map(\.boundingBox)
            for face in faces where face.boundingBox.height > 0.1 {
                let box = face.boundingBox, high = box.height, turned = abs(face.yaw?.doubleValue ?? 0)
                let part = box.insetBy(dx: -box.width * 0.5, dy: -high * 0.45), words = letters.filter { $0.intersects(part) }.count
                let own = CGRect(x: box.minX * w, y: (1 - box.maxY) * h, width: box.width * w, height: high * h)
                guard let close = shot.cropping(to: own) else { continue }
                // a small, half or turned face still says who is in the film, but it is not shown itself
                let both = points.results?.first { abs($0.boundingBox.midX - box.midX) < 0.01 }?.landmarks.flatMap { marks in marks.leftPupil?.normalizedPoints.first.flatMap { one in marks.rightPupil?.normalizedPoints.first.map { abs($0.x - one.x) > 0.265 } } } ?? false
                let whole = both && high > 0.16 && box.minX > 0.01 && box.maxX < 0.99 && box.minY > 0.01 && box.maxY < 0.99 && turned < 0.9
                let size = min(1, high / 0.42) * (high > 0.75 ? 0.6 : 1), front = 1 - 0.45 * turned, alone = faces.filter { $0.boundingBox.height > high * 0.7 }.count > 1 ? 0.7 : 1
                let (bright, even) = light(close)  // a hologram is made of light: a face in the dark, or half of one, makes a poor one
                let clear = Double(face.faceCaptureQuality ?? 0.2), good = pow(clear, 1.5) * 1.5 * (0.5 + 0.5 * min(1, bright / 0.35)) * (0.3 + 0.7 * even) * (0.45 + 0.55 * size) * front * alone / (1 + 0.3 * Double(min(4, words)))
                all.append(Act(shot: i, box: box, good: whole && good > 0.08 ? good : 0, clear: min(1, clear / 0.35), head: head(shot, own)))
            }
        }
        /// How often somebody like this is in the other pictures.
        func fame(_ one: Act) -> Double {
            Dictionary(grouping: all.filter { $0.shot != one.shot }, by: \.shot).values.reduce(0) { sum, others in sum + (others.map { alike(one.head, $0.head) * $0.clear }.max() ?? 0) }
        }
        let best = all.filter { $0.good > 0 }.map { ($0, $0.good * (1 + 0.6 * min(5, fame($0)))) }.max { $0.1 < $1.1 }?.0
        return best.map { ($0.shot, at($0.box, $0.box.width)) } ?? (-1, [])
    }
    /// The whole head with its hair, always as large, as numbers that can be compared.
    private static func head(_ shot: CGImage, _ face: CGRect) -> VNFeaturePrintObservation? {
        let part = face.insetBy(dx: -face.width * 0.3, dy: -face.height * 0.3).offsetBy(dx: 0, dy: -face.height * 0.12), z = 160 / part.width, w = Double(shot.width), h = Double(shot.height)
        guard let page = CGContext(data: nil, width: 160, height: 160, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        page.interpolationQuality = .high; page.draw(shot, in: CGRect(x: -part.minX * z, y: 160 - (h - part.minY) * z, width: w * z, height: h * z))
        let ask = VNGenerateImageFeaturePrintRequest()
        guard let head = page.makeImage() else { return nil }
        try? VNImageRequestHandler(cgImage: head).perform([ask])
        return ask.results?.first
    }
    /// 1 for the same head, 0 for somebody else.
    private static func alike(_ one: VNFeaturePrintObservation?, _ two: VNFeaturePrintObservation?) -> Double {
        var far: Float = 9
        guard let one, let two, (try? one.computeDistance(&far, to: two)) != nil else { return 0 }
        return Double(max(0, min(1, (0.80 - far) / 0.2)))
    }
    /// How bright a face is, and how much of its darker side can still be seen: both from 0 to 1.
    private static func light(_ face: CGImage) -> (Double, Double) {
        var dots = [UInt8](repeating: 0, count: 64)
        guard let page = CGContext(data: &dots, width: 8, height: 8, bitsPerComponent: 8, bytesPerRow: 8, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return (0, 0) }
        page.interpolationQuality = .medium; page.draw(face, in: CGRect(x: 0, y: 0, width: 8, height: 8))
        let left = (0..<64).filter { $0 % 8 < 4 }.reduce(0.0) { $0 + Double(dots[$1]) }, right = (0..<64).filter { $0 % 8 > 3 }.reduce(0.0) { $0 + Double(dots[$1]) }
        return ((left + right) / 64 / 255, min(left, right) / max(1, left, right))
    }
    private static func at(_ box: CGRect, _ wide: Double) -> [Double] { [box.midX, 1 - box.midY, wide].map { max(0, min(1, ($0 * 1000).rounded() / 1000)) } }
    private static func mirrored(_ picture: CGImage, _ edge: Double) -> CGImage? {
        let z = min(1, 1500 / Double(picture.height)), w = Double(picture.width) * z, h = Double(picture.height) * z, x = (w * edge).rounded(), y = (h * edge).rounded()
        guard let page = CGContext(data: nil, width: Int(w + 2 * x), height: Int(h + 2 * y), bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        page.interpolationQuality = .high
        for i in edge == 0 ? [0] : [-1, 0, 1] {
            for j in edge == 0 ? [0] : [-1, 0, 1] {
                page.saveGState()
                page.translateBy(x: i > 0 ? x + 2 * w : x, y: j > 0 ? y + 2 * h : y)
                page.scaleBy(x: i == 0 ? 1 : -1, y: j == 0 ? 1 : -1)
                page.draw(picture, in: CGRect(x: 0, y: 0, width: w, height: h))
                page.restoreGState()
            }
        }
        return page.makeImage()
    }
}
