import XCTest

// No account, real password or network submission. Exercise visible software
// keys separately from Detox's text injection and inspect only public rules.
final class RegistrationKeyboard: XCTestCase {
    @MainActor func testSoftwareKeys() {
        continueAfterFailure = false
        let app = XCUIApplication(bundleIdentifier: "com.mintenance.app")
        app.launchArguments.append("-MintSignupKeyboardProbe")
        print("Mint QA launching app")
        app.launch()
        defer { app.terminate() }
        func control(_ id: String) -> XCUIElement {
            app.descendants(matching: .any).matching(identifier: id).firstMatch
        }
        let signIn = control("Sign in to an existing account")
        XCTAssertTrue(signIn.waitForExistence(timeout: 75))
        print("Mint QA welcome visible")
        signIn.tap()
        let registration = control("open-registration")
        XCTAssertTrue(registration.waitForExistence(timeout: 25))
        print("Mint QA login visible")
        if !registration.isHittable { app.swipeUp() }
        registration.tap()
        let field = control("registration-password-input")
        XCTAssertTrue(field.waitForExistence(timeout: 25))
        print("Mint QA registration visible")
        field.tap()
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForExistence(timeout: 8))
        print("Mint QA software keyboard visible")
        // Wait for the public rule count before entering the next character.
        // The last key replaces this element, so never re-read its label.
        func expectProgress(_ step: String, _ count: Int) {
            let expected = "\(count) of 5 password requirements met"
            let predicate = NSPredicate(format: "label BEGINSWITH %@", expected)
            let progress = app.staticTexts.matching(predicate).firstMatch
            XCTAssertTrue(progress.waitForExistence(timeout: 10), "Missing rule count after \(step)")
            print("Mint QA " + step + " rules met " + String(count))
        }
        func press(_ names: [String]) {
            let predicate = NSPredicate(format: "label IN %@ OR identifier IN %@", names, names)
            let key = keyboard.descendants(matching: .any).matching(predicate).firstMatch
            XCTAssertTrue(key.waitForExistence(timeout: 5))
            key.tap()
        }
        if !keyboard.keys["P"].exists { press(["shift", "Shift"]) }
        press(["P"])
        expectProgress("first", 1)
        for letter in "assword" { press([String(letter)]) }
        print("Mint QA letter keys tapped")
        expectProgress("letters", 3)
        press(["more", "123", "numbers", "Numbers"])
        press(["1"])
        expectProgress("number", 4)
        press(["!","exclamation mark"])
        print("Mint QA number and symbol tapped")
        // Check the rendered rule label even if the native identifier
        // remains that of the initial incomplete state. Never read a field.
        let ready = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Format requirements met")).firstMatch
        if !ready.waitForExistence(timeout: 10) {
            for rule in ["8 characters", "uppercase", "lowercase", "number", "symbol"] {
                let missing = NSPredicate(format: "label BEGINSWITH %@ AND label CONTAINS %@", "Still needed", rule)
                if app.staticTexts.matching(missing).firstMatch.exists {
                    print("Mint QA missing rule " + rule)
                }
            }
            XCTFail("Software keyboard did not satisfy format requirements")
            return
        }
        print("Mint QA software keyboard met all five rules")
    }
}
