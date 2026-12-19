import XCTest

// No account, real password or network submission. Exercise visible software
// keys separately from Detox's text injection and inspect only public rules.
final class RegistrationKeyboard: XCTestCase {
    @MainActor func testSoftwareKeys() {
        continueAfterFailure = false
        let app = XCUIApplication(bundleIdentifier: "com.mintenance.app")
        app.launchArguments.append("-MintSignupKeyboardProbe")
        app.launch()
        defer { app.terminate() }
        func control(_ id: String) -> XCUIElement {
            app.descendants(matching: .any).matching(identifier: id).firstMatch
        }
        let signIn = control("Sign in to an existing account")
        XCTAssertTrue(signIn.waitForExistence(timeout: 75))
        signIn.tap()
        let registration = control("open-registration")
        XCTAssertTrue(registration.waitForExistence(timeout: 25))
        if !registration.isHittable { app.swipeUp() }
        registration.tap()
        let field = control("registration-password-input")
        XCTAssertTrue(field.waitForExistence(timeout: 25))
        field.tap()
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForExistence(timeout: 8))
        print("Mint QA software keyboard visible")
        // Classify only the public strength text at each stage. Never
        // inspect the secure field or export screenshots from the simulator.
        func reportProgress(_ step: String) {
            let prefix = NSPredicate(format: "label CONTAINS %@", "of 5 password requirements met")
            let progress = app.staticTexts.matching(prefix).firstMatch
            if progress.exists, let count = progress.label.first, "012345".contains(count) {
                print("Mint QA " + step + " rules met " + String(count))
            }
        }
        func press(_ names: [String]) {
            let predicate = NSPredicate(format: "label IN %@ OR identifier IN %@", names, names)
            let key = keyboard.descendants(matching: .any).matching(predicate).firstMatch
            XCTAssertTrue(key.waitForExistence(timeout: 5))
            key.tap()
        }
        if !keyboard.keys["P"].exists { press(["shift", "Shift"]) }
        press(["P"])
        reportProgress("first")
        for letter in "assword" { press([String(letter)]) }
        print("Mint QA letter keys tapped")
        reportProgress("letters")
        press(["more", "123", "numbers", "Numbers"])
        press(["1"])
        press(["!","exclamation mark"])
        print("Mint QA number and symbol tapped")
        reportProgress("final")
        if field.label == "Format length reached" {
            print("Mint QA native editor reached minimum")
        } else if field.label == "Editing started" {
            print("Mint QA native editor below minimum")
        } else {
            print("Mint QA native signal absent")
        }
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
