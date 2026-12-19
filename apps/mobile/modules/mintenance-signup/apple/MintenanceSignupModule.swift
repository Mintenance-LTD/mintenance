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

  @objc private func edited() {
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
