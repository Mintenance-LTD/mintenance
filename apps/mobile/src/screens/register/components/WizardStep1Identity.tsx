/**
 * Phase 2 wizard — Step 1: Identity.
 *
 * Per PDF §5.1 the minimal step-1 surface is email + password + terms
 * (3 taps). This implementation adds confirmPassword as a fourth tap
 * to match the current safety posture + existing test coverage; a
 * follow-up commit can drop it with a coordinated test update.
 */

import React from 'react';
import {
  Platform,
  Text,
  View,
  StyleSheet,
  type TextInput,
  type TextInputProps,
} from 'react-native';
import { Input } from '../../../components/ui/Input';
import { PasswordStrengthBar } from '../../../components/ui/PasswordStrengthBar';
import { TermsSection } from './TermsSection';
import { me } from '../../../design-system/mint-editorial';

// Keep AutoFill's suggestion compatible with our symbol requirement.
const passwordRules =
  'minlength: 8; required: upper; required: lower; required: digit; required: [@$!%*?&];';

// Let UIKit own the text while editing. Updating a controlled secure
// field on every keystroke can overwrite newer native input. The form
// still receives every change and seeds both fields on a step revisit.
function useSecureInput(
  value: string,
  onChangeText: (text: string) => void,
  validate: (text?: string) => void
): TextInputProps {
  const initial = React.useRef(value);
  // Secure fields can receive multiple native events in one render.
  // Use the event's value even when a later edit matches the previous render.
  const latest = React.useRef(value);
  const commit = (text: string) => {
    if (text !== latest.current) {
      latest.current = text;
      onChangeText(text);
    }
  };
  if (Platform.OS !== 'ios') {
    return { value, onChangeText, onBlur: () => validate() };
  }
  return {
    defaultValue: initial.current,
    onChangeText: commit,
    onSubmitEditing: ({ nativeEvent }) => commit(nativeEvent.text),
    // The final UIKit editing event carries the committed text even if
    // intermediate change events were batched. Never infer it from blur.
    onEndEditing: ({ nativeEvent: { text } }) => {
      commit(text);
      validate(text);
    },
  };
}

interface WizardStep1IdentityProps {
  email: string;
  password: string;
  confirmPassword: string;
  passwordVisible: boolean;
  termsAccepted: boolean;
  errors: {
    email?: string;
    password?: string;
    confirmPassword?: string;
  };
  onChangeEmail: (value: string) => void;
  onChangePassword: (value: string) => void;
  onChangeConfirmPassword: (value: string) => void;
  onBlurEmail: () => void;
  onBlurPassword: (text?: string) => void;
  onBlurConfirmPassword: (text?: string) => void;
  onTogglePasswordVisibility: () => void;
  onToggleTerms: () => void;
  onShowTerms: () => void;
  onShowPrivacy: () => void;
}

export const WizardStep1Identity: React.FC<WizardStep1IdentityProps> = ({
  email,
  password,
  confirmPassword,
  passwordVisible,
  termsAccepted,
  errors,
  onChangeEmail,
  onChangePassword,
  onChangeConfirmPassword,
  onBlurEmail,
  onBlurPassword,
  onBlurConfirmPassword,
  onTogglePasswordVisibility,
  onToggleTerms,
  onShowTerms,
  onShowPrivacy,
}) => {
  const passwordInput = useSecureInput(
    password,
    onChangePassword,
    onBlurPassword
  );
  const confirmationInput = useSecureInput(
    confirmPassword,
    onChangeConfirmPassword,
    onBlurConfirmPassword
  );
  const passwordRef = React.useRef<TextInput>(null);
  const confirmRef = React.useRef<TextInput>(null);
  return (
    <View>
      <Text style={styles.stepHeading}>Account Details</Text>
      <Text style={styles.stepHint}>
        Use an email you check regularly — we&apos;ll send a confirmation link.
      </Text>

      <Input
        mint
        testID='registration-email-input'
        label='Email'
        returnKeyType='next'
        submitBehavior='submit'
        onSubmitEditing={() => passwordRef.current?.focus()}
        placeholder='you@example.com'
        value={email}
        onChangeText={onChangeEmail}
        onBlur={onBlurEmail}
        errorText={errors.email}
        leftIcon='mail-outline'
        keyboardType='email-address'
        autoCapitalize='none'
        autoCorrect={false}
        accessibilityHint='Enter your email address for account creation'
        textContentType={Platform.OS === 'ios' ? 'username' : 'emailAddress'}
        autoComplete='email'
        variant='outline'
        size='lg'
        fullWidth
        required
        containerStyle={styles.fieldSpacing}
      />

      <Input
        mint
        testID='registration-password-input'
        ref={passwordRef}
        label='Password'
        autoCapitalize='none'
        autoCorrect={false}
        spellCheck={false}
        returnKeyType='next'
        submitBehavior='submit'
        placeholder='Create a password'
        {...passwordInput}
        onSubmitEditing={(event) => {
          passwordInput.onSubmitEditing?.(event);
          confirmRef.current?.focus();
        }}
        errorText={errors.password}
        leftIcon='lock-closed-outline'
        rightIcon={passwordVisible ? 'eye-off-outline' : 'eye-outline'}
        onRightIconPress={onTogglePasswordVisibility}
        rightIconAccessibilityLabel={
          passwordVisible ? 'Hide password' : 'Show password'
        }
        secureTextEntry={!passwordVisible}
        accessibilityHint='Create a secure password with at least 8 characters'
        textContentType='newPassword'
        passwordRules={passwordRules}
        autoComplete='new-password'
        variant='outline'
        size='lg'
        fullWidth
        required
      />
      {/* Keep the confirmation field stationary as the first key arrives.
          Moving the next secure input can interrupt the iOS keyboard. */}
      {Platform.OS === 'ios' ? (
        <View style={{ minHeight: 84, justifyContent: 'center' }}>
          {password ? (
            <PasswordStrengthBar password={password} />
          ) : (
            <Text style={styles.rules}>
              Use 8 or more characters with upper and lower case letters, a
              number and a symbol from @$!%*?&.
            </Text>
          )}
        </View>
      ) : (
        <PasswordStrengthBar password={password} />
      )}

      <Input
        mint
        testID='confirm-password-input'
        ref={confirmRef}
        label='Confirm Password'
        autoCapitalize='none'
        autoCorrect={false}
        spellCheck={false}
        returnKeyType='done'
        submitBehavior='blurAndSubmit'
        placeholder='Re-enter password'
        {...confirmationInput}
        errorText={errors.confirmPassword}
        leftIcon='lock-closed-outline'
        secureTextEntry
        accessibilityHint='Re-enter your password to confirm it matches'
        textContentType='newPassword'
        passwordRules={passwordRules}
        autoComplete='new-password'
        variant='outline'
        size='lg'
        fullWidth
        required
        containerStyle={styles.confirmSpacing}
      />

      <TermsSection
        termsAccepted={termsAccepted}
        onToggleTerms={onToggleTerms}
        onShowTerms={onShowTerms}
        onShowPrivacy={onShowPrivacy}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  rules: { color: me.ink2, fontSize: 13, lineHeight: 19 },
  stepHeading: {
    fontFamily: me.font.display,
    fontSize: 20,
    color: me.ink,
    marginBottom: 6,
    letterSpacing: me.displayTracking,
  },
  stepHint: {
    fontSize: 13,
    color: me.ink2,
    marginBottom: 16,
    lineHeight: 18,
  },
  fieldSpacing: {
    marginBottom: 16,
  },
  confirmSpacing: {
    marginTop: 16,
    marginBottom: 16,
  },
});
