import XCTest

/// iPhone simulyatorida odam qiladigan yo'l: Safari'da ochish, bosh ekranga qo'shish, o'sha yerdan ochib ishlash,
/// internetsiz qayta ochish. Har qadamda ekran rasmi SHOTS papkasiga tushadi.
final class BoshEkran: XCTestCase {
    private let folder = ProcessInfo.processInfo.environment["SHOTS"] ?? "/tmp/shots"
    private let site = ProcessInfo.processInfo.environment["SITE"] ?? "http://localhost:8080"
    private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    private let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    private let app = XCUIApplication(bundleIdentifier: "com.apple.webapp")
    private var number = 0

    override func setUp() { continueAfterFailure = false }

    // MARK: - Yordamchilar

    private func shot(_ name: String) {
        number += 1
        sleep(1)
        let file = String(format: "%@/%02d-%@.png", folder, number, name)
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: file))
    }

    /// Topilmasa, ekran rasmi va undagi hamma narsaning ro'yxati saqlanadi
    @discardableResult private func wait(_ element: XCUIElement, _ what: String, in owner: XCUIApplication, _ seconds: TimeInterval = 20) -> XCUIElement {
        if !element.waitForExistence(timeout: seconds) {
            shot("XATO")
            try? owner.debugDescription.write(toFile: "\(folder)/XATO-\(owner == safari ? "safari" : owner == home ? "home" : "app").txt", atomically: true, encoding: .utf8)
            XCTFail("topilmadi: \(what)")
        }
        return element
    }

    private func named(_ text: String, in owner: XCUIApplication) -> XCUIElement {
        owner.descendants(matching: .any).matching(NSPredicate(format: "label == %@ OR label BEGINSWITH %@", text, text)).firstMatch
    }

    private func tap(_ text: String, in owner: XCUIApplication, _ seconds: TimeInterval = 20) {
        wait(named(text, in: owner), text, in: owner, seconds).tap()
    }

    private func field(_ label: String) -> XCUIElement {
        app.textFields.matching(NSPredicate(format: "label BEGINSWITH %@", label)).firstMatch
    }

    // MARK: - Sinov

    func testBoshEkrandanIshlaydi() throws {
        safari.launch()
        safari.open(URL(string: "\(site)/buy/")!)
        wait(named("iPhone'ga o'rnatish", in: safari), "o'rnatish ko'rsatmasi", in: safari, 40)
        shot("safari-korsatma")

        // Ulashish: iOS 26 da "•••" ichida
        let share = safari.buttons["ShareButton"].exists ? safari.buttons["ShareButton"] : safari.buttons["Share"]
        if !share.exists {
            let more = safari.buttons.matching(NSPredicate(format: "identifier CONTAINS[c] 'more' OR label == 'More' OR label == 'Page Menu'")).firstMatch
            wait(more, "••• tugmasi", in: safari).tap()
            shot("safari-menyu")
            tap("Share", in: safari)
        } else {
            share.tap()
        }
        sleep(2)
        shot("safari-ulashish")
        let add = named("Add to Home Screen", in: safari)
        for _ in 0..<4 where !(add.exists && add.isHittable) {
            let all = named("View More", in: safari)
            if all.exists && all.isHittable { all.tap() } else { safari.swipeUp() }
            sleep(1)
        }
        wait(add, "Add to Home Screen", in: safari).tap()
        sleep(2)
        shot("safari-qoshish")
        wait(safari.buttons["Add"], "Add", in: safari).tap()

        // Bosh ekrandagi belgi
        let mark = home.icons["Ansel Buy"]
        wait(mark, "bosh ekrandagi belgi", in: home, 30)
        shot("bosh-ekran")
        mark.tap()
        wait(named("Ishni boshlash", in: app), "ilova ochilishi", in: app, 30)
        shot("ilova-ochildi")
        tap("Ishni boshlash", in: app)
        wait(named("Bosh sahifa", in: app), "bosh sahifa", in: app)
        shot("bosh-sahifa")

        // Tovar qo'shish: klaviatura oynaning tugmasini yopib qo'ymasin
        tap("Katalog", in: app)
        tap("Yangi tovar", in: app)
        let name = wait(field("Nomi"), "Nomi maydoni", in: app)
        name.tap()
        name.typeText("Stul Milano")
        shot("klaviatura")
        for (label, value) in [("Sotuv narxi", "420000"), ("Hozir nechta bor", "10")] {
            let input = field(label)
            if input.exists { input.tap(); input.typeText(value) }
        }
        shot("tovar-toldirildi")
        tap("Saqlash", in: app)
        wait(named("Stul Milano", in: app), "tovar ro'yxatda", in: app)
        shot("katalog")

        // Sotuv
        tap("Sotuv", in: app)
        tap("Stul Milano", in: app)
        shot("sotuv")
        tap("1 xil tovar", in: app)
        shot("chek")
        tap("To'lovga o'tish", in: app)
        sleep(1)
        shot("tolov")
        tap("Sotuvni yakunlash", in: app)
        sleep(2)
        shot("sotildi")
        tap("Chek chiqarish", in: app)
        sleep(4)
        shot("chop-etish")
        tap("Cancel", in: app, 5)
        tap("Yangi sotuv", in: app)

        // Zaxira: iPhone'ning o'z oynasi orqali Fayllarga saqlanadi
        tap("Menyu", in: app)
        tap("Zaxira olish", in: app)
        tap("Saqlash yoki yuborish", in: app)
        sleep(3)
        shot("zaxira-yuborish")
        tap("Save to Files", in: app, 5)
        sleep(3)
        shot("fayllarga-saqlash")
        tap("Save", in: app, 5)
        sleep(2)
        shot("zaxira-saqlandi")

        // Internet yo'q, ilova butunlay yopilib qayta ochildi: hammasi joyida
        FileManager.default.createFile(atPath: "\(folder)/internet-yoq", contents: nil)
        app.terminate()
        home.activate()
        XCUIDevice.shared.press(.home)
        wait(mark, "bosh ekrandagi belgi", in: home).tap()
        tap("Katalog", in: app, 30)
        wait(named("Stul Milano", in: app), "internetsiz ochilganda tovar", in: app)
        shot("internetsiz")
    }
}
