import ExpoModulesCore
import UIKit

// The registration form needs two independent secure editors. UIKit owns
// selection and text until the step unmounts. Re-rendering the live rules
// must never write an intermediate value back to either editor.
public final class MintenanceSignupModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MintenanceSignup")

    View(SignupEditor.self) {
      Events("onInputValue", "onCommitValue", "onEditorFocus", "onEditorBlur", "onNextField")
      Prop("initialText") { (view: SignupEditor, value: String) in
        view.seed(value)
      }
      Prop("editorID") { (view: SignupEditor, value: String) in
        view.field.accessibilityIdentifier = value
      }
      Prop("fieldTitle") { (view: SignupEditor, value: String) in
        view.field.accessibilityLabel = value
      }
      Prop("hint") { (view: SignupEditor, value: String) in
        view.field.accessibilityHint = value
      }
      Prop("prompt") { (view: SignupEditor, value: String) in
        view.field.placeholder = value
      }
      Prop("ink") { (view: SignupEditor, color: UIColor) in
        view.field.textColor = color
      }
      Prop("masked") { (view: SignupEditor, value: Bool) in
        view.setMasked(value)
      }
      Prop("isConfirmation") { (view: SignupEditor, value: Bool) in
        view.field.returnKeyType = value ? .done : .next
      }
      AsyncFunction("focus") { (view: SignupEditor) in
        _ = view.field.becomeFirstResponder()
      }
    }
  }
}

final class SignupEditor: ExpoView, UITextFieldDelegate {
  let onInputValue = EventDispatcher()
  let onCommitValue = EventDispatcher()
  let onEditorFocus = EventDispatcher()
  let onEditorBlur = EventDispatcher()
  let onNextField = EventDispatcher()
  let field = UITextField()
  private var seeded = false

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    field.delegate = self
    field.isSecureTextEntry = true
    field.textContentType = .newPassword
    field.passwordRules = UITextInputPasswordRules(descriptor:
      "minlength: 8; maxlength: 72; required: upper; required: lower; required: digit; required: [@$!%*?&];")
    field.autocapitalizationType = .none
    field.autocorrectionType = .no
    field.spellCheckingType = .no
    field.smartQuotesType = .no
    field.smartDashesType = .no
    field.clearsOnBeginEditing = false
    field.font = UIFont.preferredFont(forTextStyle: .subheadline)
    field.adjustsFontForContentSizeCategory = true
    field.addTarget(self, action: #selector(edited), for: .editingChanged)
    addSubview(field)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    field.frame = bounds
  }

  func seed(_ value: String) {
    guard !seeded else { return }
    seeded = true
    field.text = value
  }

  func setMasked(_ masked: Bool) {
    guard field.isSecureTextEntry != masked else { return }
    let selection = field.selectedTextRange
    let current = field.text
    field.isSecureTextEntry = masked
    field.text = current
    if let selection { field.selectedTextRange = selection }
  }

  // Keep the keyboard's proposed range and the text used by the live
  // rules in sync. UIKit ranges and cursor offsets are UTF-16. Leave
  // marked text, system replacements, paste and AutoFill to UIKit.
  func textField(_ textField: UITextField, shouldChangeCharactersIn range: NSRange,
                 replacementString replacement: String) -> Bool {
    guard textField.isSecureTextEntry, textField.markedTextRange == nil,
          replacement.count == 1, !replacement.contains("\n"),
          let current = textField.text, let slice = Range(range, in: current)
    else { return true }

    let updated = current.replacingCharacters(in: slice, with: replacement)
    let offset = range.location + replacement.utf16.count
    textField.text = updated
    if let cursor = textField.position(from: textField.beginningOfDocument, offset: offset) {
      textField.selectedTextRange = textField.textRange(from: cursor, to: cursor)
    }
    textField.sendActions(for: .editingChanged)
    return false
  }

  @objc private func edited() {
    #if targetEnvironment(simulator)
    // Only the isolated software-keyboard test requests this signal.
    // No contents, lengths or input events are written to logs.
    if ProcessInfo.processInfo.arguments.contains("-MintSignupKeyboardProbe") {
      field.accessibilityLabel = (field.text ?? "").count >= 8 ? "Format length reached" : "Editing started"
    }
    #endif
    onInputValue(["text": field.text ?? ""])
  }

  func textFieldDidBeginEditing(_ textField: UITextField) {
    onEditorFocus([:])
  }

  func textFieldDidEndEditing(_ textField: UITextField) {
    onCommitValue(["text": textField.text ?? ""])
    onEditorBlur([:])
  }

  func textFieldShouldReturn(_ textField: UITextField) -> Bool {
    if textField.returnKeyType == .next {
      onNextField([:])
    } else {
      textField.resignFirstResponder()
    }
    return false
  }
}
