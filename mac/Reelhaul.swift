// Reelhaul for the Mac: the page of your Reelhaul server in its own window.
// It adds what a web page cannot do: open every magnet link, and show notifications while the window is closed.
import AppKit
import ServiceManagement
import UserNotifications
import WebKit

private let addressKey = "address"
private let usualAddress = "http://umbrel.local:7335"

/// An address the user typed, or nil if it is none. "umbrel.local:7335" is enough.
func address(from text: String) -> URL? {
    let typed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    let whole = typed.contains("://") ? typed : "http://" + typed
    guard let url = URL(string: whole), ["http", "https"].contains(url.scheme), let host = url.host, !host.isEmpty else { return nil }
    return url
}

/// The page that shows this magnet link. The user still decides there.
func page(for magnet: URL, on server: URL) -> URL? {
    guard magnet.scheme?.lowercased() == "magnet",
          let link = magnet.absoluteString.addingPercentEncoding(withAllowedCharacters: .alphanumerics) else { return nil }
    return URL(string: "#get/" + link, relativeTo: server)?.absoluteURL
}

/// True for the server itself, and for Umbrel's sign-in page, which has another port.
func belongs(_ url: URL, to server: URL) -> Bool {
    ["http", "https"].contains(url.scheme) && url.host?.lowercased() == server.host?.lowercased()
}

func sameServer(_ url: URL?, _ server: URL) -> Bool {
    url?.host?.lowercased() == server.host?.lowercased() && url?.port == server.port && url?.scheme == server.scheme
}

final class App: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, UNUserNotificationCenterDelegate {
    private var window: NSWindow!
    private var web: WKWebView!
    private var waiting: URL?  // a magnet link that came before the page was ready
    private var retry: Timer?
    private var colors: NSKeyValueObservation?
    private var server: URL { address(from: UserDefaults.standard.string(forKey: addressKey) ?? "") ?? URL(string: usualAddress)! }

    func applicationDidFinishLaunching(_ notification: Notification) {
        makeMenu()
        makeWindow()
        UNUserNotificationCenter.current().delegate = self
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
        if UserDefaults.standard.string(forKey: addressKey) == nil { askAddress() } else { load() }
    }

    // MARK: the window

    private func makeWindow() {
        let settings = WKWebViewConfiguration()
        settings.userContentController.add(self, name: "reelhaul")
        settings.preferences.inactiveSchedulingPolicy = .none  // it keeps looking for news while the window is closed
        web = WKWebView(frame: .zero, configuration: settings)
        web.navigationDelegate = self
        web.uiDelegate = self
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1240, height: 820),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Reelhaul"
        window.titlebarAppearsTransparent = true
        colors = web.observe(\.themeColor, options: [.initial, .new]) { [weak self] _, _ in
            DispatchQueue.main.async { self?.wearPageColors() }
        }
        window.minSize = NSSize(width: 380, height: 480)
        window.isReleasedWhenClosed = false
        window.contentView = web
        window.center()
        window.setFrameAutosaveName("main")
        show()
    }

    /// The title bar has the color of the page, also when the rest of the Mac is dark.
    private func wearPageColors() {
        let color = (web.themeColor ?? NSColor(red: 0.965, green: 0.918, blue: 0.839, alpha: 1)).usingColorSpace(.sRGB)
        window.backgroundColor = color
        window.appearance = NSAppearance(named: (color?.brightnessComponent ?? 1) < 0.5 ? .darkAqua : .aqua)
    }

    @objc private func show() {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate()
    }

    func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool {
        show()
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { false }

    @objc private func load() {
        retry?.invalidate()
        web.load(URLRequest(url: server))
    }

    // MARK: magnet links

    func application(_ app: NSApplication, open urls: [URL]) {
        guard let magnet = urls.first(where: { $0.scheme?.lowercased() == "magnet" }) else { return }
        waiting = magnet
        if window != nil { show() }
        openWaiting()
    }

    private func openWaiting() {
        guard let web, !web.isLoading, sameServer(web.url, server), let magnet = waiting, let target = page(for: magnet, on: server) else { return }
        waiting = nil
        web.load(URLRequest(url: target))  // only the part after # changes, so the page stays
    }

    func webView(_ web: WKWebView, didFinish navigation: WKNavigation!) { openWaiting() }

    func webView(_ web: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let code = (error as NSError).code
        guard code != NSURLErrorCancelled, code != 102 else { return }  // 102: opened somewhere else on purpose
        let text = "<meta name=color-scheme content='light'><body style='font:15px -apple-system;background:#f6ead6;color:#2b241d;display:grid;place-items:center;height:90vh;text-align:center'>"
            + "<div><b>Cannot reach your server</b><p>Trying again every 10 seconds.<p>The address is in the Reelhaul menu.</div>"
        web.loadHTMLString(text, baseURL: nil)
        retry?.invalidate()
        retry = Timer.scheduledTimer(withTimeInterval: 10, repeats: false) { [weak self] _ in self?.load() }
    }

    func webViewWebContentProcessDidTerminate(_ web: WKWebView) { load() }

    // MARK: only the server lives in this window

    func webView(_ web: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if url.scheme == "about" || belongs(url, to: server) { return decisionHandler(.allow) }
        if action.navigationType == .linkActivated { openOutside(url) }
        decisionHandler(.cancel)
    }

    func webView(_ web: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { openOutside(url) }
        return nil
    }

    private func openOutside(_ url: URL) {
        if ["http", "https"].contains(url.scheme) { NSWorkspace.shared.open(url) }
    }

    // MARK: notifications

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let origin = message.frameInfo.securityOrigin
        guard origin.host.lowercased() == server.host?.lowercased(), origin.port == (server.port ?? 0),
              let news = message.body as? [String: String], let title = news["title"] else { return }
        let content = UNMutableNotificationContent()
        content.title = String(title.prefix(100))
        content.body = String((news["text"] ?? "").prefix(200))
        content.sound = .default
        if let poster = picture(from: news["picture"] ?? "") { content.attachments = [poster] }
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
    }

    /// The poster that comes with the news. macOS moves the file into its own store.
    private func picture(from text: String) -> UNNotificationAttachment? {
        guard let data = Data(base64Encoded: text), data.count > 100 else { return nil }
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + (data.first == 0x89 ? ".png" : ".jpg"))
        guard (try? data.write(to: file)) != nil else { return nil }
        return try? UNNotificationAttachment(identifier: "poster", url: file)
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        await MainActor.run { NSApp.isActive && window.isVisible } ? [] : [.banner, .sound]  // the open page tells it already
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        await MainActor.run { show() }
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
        login.state = SMAppService.mainApp.status == .enabled ? .on : .off
        menu("Reelhaul", [item("About Reelhaul", #selector(NSApplication.orderFrontStandardAboutPanel(_:))), .separator(),
                          item("Server Address…", #selector(askAddress), ",", to: self),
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

    @objc private func switchLogin(_ item: NSMenuItem) {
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

    @objc private func askAddress() {
        let alert = NSAlert(), field = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24))
        alert.messageText = "Where is your Reelhaul?"
        alert.informativeText = "On an Umbrel, this address is usually right."
        field.stringValue = server.absoluteString
        alert.accessoryView = field
        alert.addButton(withTitle: "Connect")
        alert.addButton(withTitle: "Cancel")
        alert.window.initialFirstResponder = field
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        guard let url = address(from: field.stringValue) else {
            tell("That is not an address", "Example: \(usualAddress)")
            return askAddress()
        }
        UserDefaults.standard.set(url.absoluteString, forKey: addressKey)
        load()
    }

    private func tell(_ title: String, _ text: String) {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = text
        alert.runModal()
    }
}

@main
enum Main {
    static func main() {
        let app = NSApplication.shared, delegate = App()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        withExtendedLifetime(delegate) { app.run() }
    }
}
