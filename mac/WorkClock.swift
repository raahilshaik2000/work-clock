// Work Clock menu bar app. Runs the local server, shows the timer, and posts the midnight total.
import AppKit
import ServiceManagement
import UserNotifications

struct Running: Decodable { let category_id: Int; let start: Double }
struct Category: Decodable { let id: Int; let name: String; let archived: Int }
struct Today: Decodable { let total: Double }
struct Finished: Decodable { let day: String; let total: Double; let longest: Double; let count: Int }
struct ClockState: Decodable {
    let now: Double
    let running: Running?
    let categories: [Category]
    let recent: [Int]
    let today: Today
    let notify: [Finished]
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate, UNUserNotificationCenterDelegate {
    let port = ProcessInfo.processInfo.environment["WORKCLOCK_PORT"] ?? "3004"
    var base: URL { URL(string: "http://localhost:\(port)")! }
    let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    var server: Process?
    var quitting = false
    var state: ClockState?
    var fetchedAt = Date()
    var notifying = false
    var notificationsOff = false

    func applicationDidFinishLaunching(_ note: Notification) {
        let me = NSRunningApplication.current
        if NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier ?? "").contains(where: { $0 != me }) {
            NSWorkspace.shared.open(base)
            quitting = true
            return NSApp.terminate(nil)
        }
        item.button?.font = .monospacedDigitSystemFont(ofSize: NSFont.systemFontSize, weight: .regular)
        item.button?.title = "Work Clock"
        item.menu = NSMenu()
        item.menu?.delegate = self
        item.menu?.autoenablesItems = false

        startServer()
        let center = UNUserNotificationCenter.current()
        center.delegate = self
        center.requestAuthorization(options: [.alert, .sound]) { ok, error in
            NSLog("Work Clock notifications allowed: \(ok) \(error.map { String(describing: $0) } ?? "")")
            Task { @MainActor in await self.checkNotifications() }
        }
        if !UserDefaults.standard.bool(forKey: "launchedBefore") {
            UserDefaults.standard.set(true, forKey: "launchedBefore")
            try? SMAppService.mainApp.register()
        }

        let poll = Timer(timeInterval: 3, repeats: true) { _ in Task { @MainActor in await self.refresh() } }
        let tick = Timer(timeInterval: 0.5, repeats: true) { _ in Task { @MainActor in self.draw() } }
        for t in [poll, tick] { RunLoop.main.add(t, forMode: .common) }
        NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { _ in
            Task { @MainActor in await self.refresh() }
        }
    }

    func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool {
        NSWorkspace.shared.open(base)
        return false
    }

    func applicationWillTerminate(_ note: Notification) {
        quitting = true
        server?.terminate()
    }

    // MARK: server

    func startServer() {
        guard !quitting, let res = Bundle.main.resourceURL else { return }
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
        p.arguments = ["-B", res.appendingPathComponent("server/server.py").path, "--child",
                       "--web", res.appendingPathComponent("web").path]
        let dir = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0].appendingPathComponent("Logs")
        let log = dir.appendingPathComponent("Work Clock.log")
        FileManager.default.createFile(atPath: log.path, contents: nil)
        if let h = try? FileHandle(forWritingTo: log) { p.standardOutput = h; p.standardError = h }
        p.terminationHandler = { _ in
            Task { @MainActor in
                try? await Task.sleep(for: .seconds(2))
                self.startServer()
            }
        }
        do { try p.run(); server = p } catch { NSLog("Work Clock server failed to start: \(error)") }
    }

    func refresh() async {
        if let (data, _) = try? await URLSession.shared.data(from: base.appendingPathComponent("api/state")) { accept(data) }
    }

    func post(_ path: String, _ body: [String: Any] = [:]) async {
        var r = URLRequest(url: base.appendingPathComponent(path))
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try? JSONSerialization.data(withJSONObject: body)
        if let (data, _) = try? await URLSession.shared.data(for: r) { accept(data) }
        await refresh()
    }

    func accept(_ data: Data) {
        guard let s = try? JSONDecoder().decode(ClockState.self, from: data) else { return }
        state = s
        fetchedAt = Date()
        draw()
        if !s.notify.isEmpty && !notifying { announce(s.notify) }
    }

    // MARK: menu bar

    var sinceFetch: Double { Date().timeIntervalSince(fetchedAt) }
    var todayTotal: Double { (state?.today.total ?? 0) + (state?.running == nil ? 0 : sinceFetch) }

    func duration(_ secs: Double) -> String {
        let m = Int(max(0, secs)) / 60
        return m < 60 ? "\(m)m" : String(format: "%dh %02dm", m / 60, m % 60)
    }

    func draw() {
        guard let s = state else { return }
        let title: String
        if let r = s.running {
            // Both clocks are this Mac's, so use it directly; the offset only matters in tests.
            let skew = s.now - fetchedAt.timeIntervalSince1970
            let t = Int(max(0, Date().timeIntervalSince1970 + (abs(skew) < 3 ? 0 : skew) - r.start))
            let name = s.categories.first { $0.id == r.category_id }?.name ?? ""
            title = String(format: "● %d:%02d:%02d %@", t / 3600, t / 60 % 60, t % 60, name)
        } else {
            title = "○ \(duration(todayTotal))"
        }
        guard title != item.button?.title else { return }
        item.button?.title = title
        item.button?.setAccessibilityLabel("Work Clock, \(title)")
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        func add(_ title: String, _ action: Selector?, key: String = "") -> NSMenuItem {
            let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
            i.target = self
            i.isEnabled = action != nil
            menu.addItem(i)
            return i
        }
        if let s = state {
            _ = add("Today: \(duration(todayTotal))", nil)
            menu.addItem(.separator())
            if s.running != nil {
                _ = add("Stop", #selector(stop), key: "s")
                menu.addItem(.separator())
            }
            let rank = Dictionary(uniqueKeysWithValues: s.recent.enumerated().map { ($1, $0) })
            let cats = s.categories.filter { $0.archived == 0 && $0.id != s.running?.category_id }.enumerated()
                .sorted { (rank[$0.element.id] ?? 1000 + $0.offset) < (rank[$1.element.id] ?? 1000 + $1.offset) }
            for (_, c) in cats {
                add("\(s.running == nil ? "Start" : "Switch to") \(c.name)", #selector(choose(_:))).tag = c.id
            }
        } else {
            _ = add("Starting up…", nil)
        }
        menu.addItem(.separator())
        Task { await checkNotifications() }
        if notificationsOff { _ = add("Turn on notifications…", #selector(openNotificationSettings)) }
        _ = add("Open dashboard", #selector(openDashboard), key: "d")
        add("Open at login", #selector(toggleLogin)).state = SMAppService.mainApp.status == .enabled ? .on : .off
        _ = add(state?.running == nil ? "Quit" : "Quit (timer keeps counting)", #selector(quit), key: "q")
    }

    @objc func choose(_ sender: NSMenuItem) {
        let id = sender.tag
        Task { await post("api/switch", ["category_id": id]) }
    }
    @objc func stop() { Task { await post("api/stop") } }
    @objc func openDashboard() { NSWorkspace.shared.open(base) }
    @objc func quit() { NSApp.terminate(nil) }
    @objc func toggleLogin() {
        let s = SMAppService.mainApp
        do { if s.status == .enabled { try s.unregister() } else { try s.register() } } catch {
            SMAppService.openSystemSettingsLoginItems()
        }
    }

    // MARK: midnight

    func checkNotifications() async {
        let status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        notificationsOff = status == .denied || status == .notDetermined
        UserDefaults.standard.set(status.rawValue, forKey: "notificationStatus") // 0 not asked, 1 denied, 2 allowed
    }

    @objc func openNotificationSettings() {
        NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.Notifications-Settings.extension")!)
    }

    func announce(_ days: [Finished]) {
        guard let last = days.last else { return }
        notifying = true
        let c = UNMutableNotificationContent()
        c.sound = .default
        if days.count == 1 {
            let parse = DateFormatter(), show = DateFormatter()
            parse.locale = Locale(identifier: "en_US_POSIX")
            parse.dateFormat = "yyyy-MM-dd"
            show.dateFormat = "EEEE"
            let name = parse.date(from: last.day).map(show.string) ?? last.day
            c.title = "\(name): you worked \(duration(last.total))"
            c.body = "\(last.count) session\(last.count == 1 ? "" : "s"). Longest: \(duration(last.longest))."
        } else {
            c.title = "\(days.count) days logged: \(duration(days.reduce(0) { $0 + $1.total }))"
            c.body = "Most recent day: \(duration(last.total)) across \(last.count) session\(last.count == 1 ? "" : "s")."
        }
        let day = last.day
        Task {
            let center = UNUserNotificationCenter.current()
            let status = await center.notificationSettings().authorizationStatus
            // Wait if the permission question is still on screen; if notifications are off, the dashboard recap covers it.
            if status != .notDetermined {
                if status != .denied { try? await center.add(UNNotificationRequest(identifier: day, content: c, trigger: nil)) }
                await post("api/notified", ["day": day])
            }
            notifying = false
        }
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent n: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive r: UNNotificationResponse) async {
        await MainActor.run { self.openDashboard() }
    }
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    let delegate = AppDelegate()
    app.delegate = delegate
    app.setActivationPolicy(.accessory)
    withExtendedLifetime(delegate) { app.run() }
}
