import XCTest

/// Vaqtinchalik: klaviatura ochilganda oyna qayerda turishi. VARIANTS: "buy:Ansel Buy,a:Ansel A"
final class Klaviatura: XCTestCase {
    private let folder = ProcessInfo.processInfo.environment["SHOTS"] ?? "/tmp/shots"
    private let list = ProcessInfo.processInfo.environment["VARIANTS"] ?? "buy:Ansel Buy"
    private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    private let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    private let app = XCUIApplication(bundleIdentifier: "com.apple.webapp")

    override func setUp() { continueAfterFailure = true }

    private func shot(_ name: String, _ owner: XCUIApplication? = nil) {
        sleep(2)
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(folder)/\(name).png"))
        if let owner = owner { try? owner.debugDescription.write(toFile: "\(folder)/\(name).txt", atomically: true, encoding: .utf8) }
    }
    private func any(_ text: String, _ owner: XCUIApplication, _ seconds: TimeInterval = 30) -> XCUIElement? {
        let found = owner.descendants(matching: .any).matching(NSPredicate(format: "label == %@ OR label BEGINSWITH %@", text, text + " ")).firstMatch
        if found.waitForExistence(timeout: seconds) { return found }
        print("YO'Q  \(text)"); shot("yoq-\(text)", owner)
        return nil
    }
    private func share(_ name: String) {
        let label = NSPredicate(format: "label == %@", name)
        let cell = safari.cells.matching(label).firstMatch, button = safari.buttons.matching(label).firstMatch
        let more = safari.cells.matching(NSPredicate(format: "identifier == 'actionGroupCell' AND (label == 'More' OR label == 'View More')")).firstMatch
        for _ in 0..<6 {
            if cell.exists && cell.isHittable { cell.tap(); return }
            if button.exists && button.isHittable { button.tap(); return }
            if more.exists && more.isHittable { more.tap() } else { safari.swipeUp() }
            sleep(2)
        }
        print("YO'Q  \(name)")
    }
    private func key(_ name: String) -> Bool {
        for owner in [app.toolbars.buttons[name], app.keyboards.buttons[name], app.buttons[name]] where owner.exists && owner.isHittable { owner.tap(); return true }
        print("YO'Q  tugma \(name)")
        return false
    }

    func testKlaviatura() throws {
        for pair in list.split(separator: ",") {
            let part = pair.split(separator: ":").map(String.init), name = part[0], title = part[1]
            safari.launch()
            safari.open(URL(string: "http://localhost:8080/\(name)/")!)
            guard any("iPhone'ga o'rnatish", safari, 60) != nil else { continue }
            let button = safari.buttons["ShareButton"]
            if button.waitForExistence(timeout: 3) { button.tap() } else {
                safari.buttons.matching(NSPredicate(format: "label == 'More'")).firstMatch.tap(); sleep(1)
                safari.buttons.matching(NSPredicate(format: "label == 'Share'")).firstMatch.tap()
            }
            sleep(2)
            share("Add to Home Screen")
            sleep(2)
            safari.buttons.matching(NSPredicate(format: "label == 'Add'")).firstMatch.tap()
            sleep(3)
            app.terminate()
            XCUIDevice.shared.press(.home); sleep(1)
            let icon = home.icons[title]
            guard icon.waitForExistence(timeout: 30) else { print("YO'Q  belgi \(title)"); continue }
            for _ in 0..<4 where !icon.isHittable { home.swipeLeft(); sleep(1) }
            icon.tap()
            any("Ishni boshlash", app, 60)?.tap(); sleep(1)
            let tab = app.links.matching(NSPredicate(format: "label BEGINSWITH 'Katalog'")).firstMatch
            _ = tab.waitForExistence(timeout: 20); tab.tap(); sleep(1)
            any("Yangi tovar", app)?.tap(); sleep(3)
            if app.buttons["Continue"].exists { app.buttons["Continue"].tap() }
            shot("\(name)-1-ochildi", app)
            app.typeText("Stul Milano")
            shot("\(name)-2-yozildi")
            _ = key("Next"); shot("\(name)-3-keyingi")
            _ = key("Next"); app.typeText("420000"); shot("\(name)-4-narx")
            _ = key("Next"); shot("\(name)-5-qoldiq")
            if !key("Done") { _ = key("Close") }
            shot("\(name)-6-yopildi", app)
            any("Saqlash", app, 5)?.tap()
            shot("\(name)-7-saqlandi")
            let sale = app.links.matching(NSPredicate(format: "label BEGINSWITH 'Sotuv'")).firstMatch
            if sale.exists { sale.tap(); sleep(1) }
            let search = app.descendants(matching: .any).matching(NSPredicate(format: "placeholderValue BEGINSWITH 'Tovar nomi'")).firstMatch
            if search.waitForExistence(timeout: 5) { search.tap(); shot("\(name)-8-qidiruv"); _ = key("Done"); shot("\(name)-9-qidiruvdan-keyin") }
            app.terminate()
            print("TAMOM \(name)")
        }
    }
}
