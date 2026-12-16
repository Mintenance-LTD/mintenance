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

// The meter changes after every key. Keep that render out of the native
// iPhone editor so that UIKit retains the selection and marked text.
const SecureInput = React.memo(Input);

function useSecureInput(
  value: string,
  onChangeText: (text: string) => void,
  validate: (text?: string) => void,
  next?: React.RefObject<TextInput | null>
): TextInputProps {
  const initial = React.useRef(value);
  const callbacks = React.useRef({ onChangeText, validate });
  React.useLayoutEffect(() => {
    callbacks.current = { onChangeText, validate };
  }, [onChangeText, validate]);

  const nativeInput = React.useMemo<TextInputProps>(() => {
    // Seed a revisited step once. An empty seed should leave the editor
    // completely native on first entry, including during AutoFill.
    let latest = initial.current;
    const commit = (text: string) => {
      if (text === latest) return;
      latest = text;
      callbacks.current.onChangeText(text);
    };
    return {
      defaultValue: initial.current || undefined,
      onChangeText: commit,
      onSubmitEditing: ({ nativeEvent }) => {
        commit(nativeEvent.text);
        next?.current?.focus();
      },
      onEndEditing: ({ nativeEvent: { text } }) => {
        commit(text);
        callbacks.current.validate(text);
      },
    };
  }, [next]);

  if (Platform.OS === 'ios') return nativeInput;
  return {
    value,
    onChangeText,
    onBlur: () => validate(),
    onSubmitEditing: next ? () => next.current?.focus() : undefined,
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
  const passwordRef = React.useRef<TextInput>(null);
  const confirmRef = React.useRef<TextInput>(null);
  const passwordInput = useSecureInput(
    password,
    onChangePassword,
    onBlurPassword,
    confirmRef
  );
  const confirmationInput = useSecureInput(
    confirmPassword,
    onChangeConfirmPassword,
    onBlurConfirmPassword
  );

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

      <SecureInput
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

      <SecureInput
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
