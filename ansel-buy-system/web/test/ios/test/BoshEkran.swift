import XCTest

/// iPhone simulyatorida odam qiladigan yo'l: Safari'da ochish, bosh ekranga qo'shish, o'sha yerdan ochib ishlash,
/// internetsiz qayta ochish. Har qadamda ekran rasmi SHOTS papkasiga tushadi. Bir qadam yiqilsa, qolgani baribir sinaladi.
final class BoshEkran: XCTestCase {
    private let folder = ProcessInfo.processInfo.environment["SHOTS"] ?? "/tmp/shots"
    private let site = ProcessInfo.processInfo.environment["SITE"] ?? "http://localhost:8080"
    private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    private let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    private let app = XCUIApplication(bundleIdentifier: "com.apple.webapp")
    private var number = 0
    private var stopped = false

    private struct Missing: Error { let what: String }

    override func setUp() { continueAfterFailure = true }

    /// Klaviatura ustidagi qatorning tugmasi: "Done" klaviaturani yopadi. Klaviatura ochiqligida maydonlarning
    /// joyi noto'g'ri aytiladi (sahifa surilgan bo'ladi), shuning uchun keyingisini bosishdan oldin u yopiladi
    private func bar(_ name: String) throws {
        let button = app.buttons.matching(NSPredicate(format: "label ==[c] %@ OR identifier ==[c] %@", name, name)).firstMatch
        try wait(button, "klaviatura ustidagi \(name)", 5).tap()
        sleep(1)
    }

    // MARK: - Yordamchilar

    /// owner berilsa, undagi hamma narsaning ro'yxati ham yoziladi
    private func shot(_ name: String, _ owner: XCUIApplication? = nil) {
        number += 1
        sleep(1)
        let file = String(format: "%@/%02d-%@", folder, number, name)
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: file + ".png"))
        if let owner = owner, owner.state == .runningForeground {
            try? owner.debugDescription.write(toFile: file + ".txt", atomically: true, encoding: .utf8)
        }
    }

    private func step(_ name: String, needed: Bool = false, _ work: () throws -> Void) {
        if stopped { return }
        do {
            try work()
            print("OK    \(name)")
        } catch {
            let what = (error as? Missing).map { "topilmadi: \($0.what)" } ?? "\(error)"
            print("XATO  \(name) — \(what)")
            shot("XATO", app.state == .runningForeground ? app : safari)
            XCTFail("\(name) — \(what)")
            if needed { stopped = true } else { try? reopen() }
        }
    }

    @discardableResult private func wait(_ element: XCUIElement, _ what: String, _ seconds: TimeInterval = 20) throws -> XCUIElement {
        guard element.waitForExistence(timeout: seconds) else { throw Missing(what: what) }
        return element
    }

    /// Yozuvi aynan shunday bo'lgani, u bo'lmasa shunday boshlanadigani
    @discardableResult private func find(_ text: String, in owner: XCUIApplication, _ seconds: TimeInterval = 20) throws -> XCUIElement {
        let same = owner.descendants(matching: .any).matching(NSPredicate(format: "label == %@", text)).firstMatch
        let begins = owner.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", text)).firstMatch
        let end = Date().addingTimeInterval(seconds)
        repeat {
            if same.exists { return same }
            if begins.exists { return begins }
            usleep(400_000)
        } while Date() < end
        throw Missing(what: text)
    }

    private func tab(_ name: String) throws {
        try wait(app.links.matching(NSPredicate(format: "label == %@ OR label BEGINSWITH %@", name, name + " ")).firstMatch, "pastdagi \(name)").tap()
        sleep(1)
    }

    private func field(_ label: String) throws -> XCUIElement {
        try wait(app.textFields.matching(NSPredicate(format: "label BEGINSWITH %@", label)).firstMatch, "\(label) maydoni")
    }

    /// Ulashish oynasidagi amal. iOS 26 da ko'pi "More" ichida, eskisida pastroqda turadi. Sahifaning o'zidagi yozuv
    /// bilan adashmaslik uchun faqat katak va tugmalar qaraladi
    private func share(_ name: String, in owner: XCUIApplication) throws {
        let label = NSPredicate(format: "label == %@", name)
        let cell = owner.cells.matching(label).firstMatch
        let button = owner.buttons.matching(label).firstMatch
        let more = owner.cells.matching(NSPredicate(format: "identifier == 'actionGroupCell' AND (label == 'More' OR label == 'View More')")).firstMatch
        for _ in 0..<6 {
            if cell.exists && cell.isHittable { cell.tap(); return }
            if button.exists && button.isHittable { button.tap(); return }
            if more.exists && more.isHittable { more.tap() } else { owner.swipeUp() }
            sleep(2)
        }
        throw Missing(what: "ulashish oynasida \(name)")
    }

    private var mark: XCUIElement { home.icons["Ansel Buy"] }

    private func openFromHome() throws {
        try wait(mark, "bosh ekrandagi belgi", 90)
        for _ in 0..<4 where !mark.isHittable { home.swipeLeft(); sleep(1) }
        mark.tap()
    }

    private func reopen() throws {
        app.terminate()
        XCUIDevice.shared.press(.home)
        sleep(1)
        try openFromHome()
        try wait(app.links["Katalog"], "ilova qayta ochilishi", 30)
    }

    // MARK: - Sinov

    func testBoshEkrandanIshlaydi() throws {
        step("Safari'da ochiladi, qo'llanma ko'rinadi", needed: true) {
            safari.launch()
            safari.open(URL(string: "\(site)/buy/")!)
            try find("iPhone'ga o'rnatish", in: safari, 60)
            shot("safari-qollanma", safari)
        }
        step("bosh ekranga qo'shiladi", needed: true) {
            let button = safari.buttons["ShareButton"] // iOS 26 da "•••" ichida
            if button.waitForExistence(timeout: 3) {
                button.tap()
            } else {
                try wait(safari.buttons.matching(NSPredicate(format: "label == 'More'")).firstMatch, "••• tugmasi").tap()
                shot("safari-menyu")
                try wait(safari.buttons.matching(NSPredicate(format: "label == 'Share'")).firstMatch, "Share").tap()
            }
            sleep(2)
            shot("safari-ulashish")
            try share("Add to Home Screen", in: safari)
            sleep(2)
            shot("safari-qoshish", safari)
            try wait(safari.buttons.matching(NSPredicate(format: "label == 'Add'")).firstMatch, "Add").tap()
            sleep(3)
            if safari.state == .runningForeground { XCUIDevice.shared.press(.home); sleep(1) }
            try wait(mark, "bosh ekrandagi belgi", 90)
            for _ in 0..<4 where !mark.isHittable { home.swipeLeft(); sleep(1) }
            shot("bosh-ekran", home)
        }
        step("bosh ekrandan ochiladi", needed: true) {
            try openFromHome()
            try find("Ishni boshlash", in: app, 60)
            shot("ilova-ochildi", app)
            try find("Ishni boshlash", in: app).tap()
            try find("Bosh sahifa", in: app)
            shot("bosh-sahifa")
        }
        step("tovar qo'shiladi, klaviatura oynani buzmaydi") {
            try tab("Katalog")
            try find("Yangi tovar", in: app).tap()
            _ = try field("Nomi") // kursor unda turadi, klaviatura o'zi ochiladi
            sleep(2)
            let tip = app.buttons["Continue"] // klaviaturaning birinchi ochilishdagi maslahati
            if tip.exists { tip.tap() }
            app.typeText("Stul Milano")
            shot("klaviatura", app)
            let next = app.buttons.matching(NSPredicate(format: "label == 'Next'")).firstMatch
            if next.exists { next.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap(); sleep(1); shot("keyingi-maydon") }
            try bar("Done")
            for (label, value) in [("Kelish narxi", "290000"), ("Sotuv narxi", "420000"), ("Hozir nechta bor", "10")] {
                try field(label).tap()
                sleep(2)
                app.typeText(value)
                shot("klaviatura-\(label.prefix(5))")
                try bar("Done")
            }
            shot("tovar-toldirildi", app)
            try find("Saqlash", in: app).tap()
            sleep(2)
            try find("Stul Milano", in: app)
            shot("katalog")
        }
        step("sotuv") {
            try tab("Sotuv")
            try find("Stul Milano", in: app).tap()
            shot("sotuv")
            try find("1 xil tovar", in: app).tap()
            sleep(1)
            shot("savat")
            try find("To'lovga o'tish", in: app).tap()
            sleep(1)
            shot("tolov", app)
            try find("Sotuvni yakunlash", in: app).tap()
            try find("Chek chiqarish", in: app)
            shot("sotildi")
        }
        step("chek chop etish oynasi") {
            try find("Chek chiqarish", in: app).tap()
            sleep(5)
            shot("chop-etish", app)
            let cancel = app.buttons.matching(NSPredicate(format: "label IN {'Cancel', 'Close', 'close'}")).firstMatch
            try wait(cancel, "chop etish oynasining Cancel tugmasi", 40).tap()
            sleep(1)
            try find("Yangi sotuv", in: app).tap()
        }
        step("zaxira Fayllar ilovasiga saqlanadi") {
            try tab("Menyu")
            try find("Zaxira olish", in: app).tap()
            try find("Saqlash yoki yuborish", in: app).tap()
            sleep(3)
            shot("zaxira-yuborish", app)
            try share("Save to Files", in: app)
            sleep(4)
            shot("fayllarga-saqlash", app)
            try wait(app.buttons.matching(NSPredicate(format: "label == 'Save'")).firstMatch, "Save", 60).tap()
            sleep(3)
            shot("zaxira-saqlandi", app)
        }
        step("butunlay yopilib, internetsiz ochilganda yozuvlar joyida") {
            FileManager.default.createFile(atPath: "\(folder)/internet-yoq", contents: nil)
            try reopen()
            shot("internetsiz-bosh", app)
            try tab("Katalog")
            try find("Stul Milano", in: app)
            shot("internetsiz-katalog")
        }
    }
}
