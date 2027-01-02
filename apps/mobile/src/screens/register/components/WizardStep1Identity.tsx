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
import { SignupEditor } from './SignupEditor';
import { Input } from '../../../components/ui/Input';
import { PasswordStrengthBar } from '../../../components/ui/PasswordStrengthBar';
import { TermsSection } from './TermsSection';
import { me } from '../../../design-system/mint-editorial';

// Use the same controlled editor as sign-in. Keep the form as the only
// owner of the value. A second cached copy can diverge on a focus change.
const signupTraits: TextInputProps = {
  textContentType: 'newPassword',
  autoComplete: 'new-password',
  passwordRules:
    'minlength: 8; required: upper; required: lower; required: digit; required: [@$!%*?&];',
};

function useSecureInput(
  value: string,
  onChangeText: (text: string) => void,
  validate: (text?: string) => void,
  next?: React.RefObject<TextInput | null>
): TextInputProps {
  const change = React.useRef(onChangeText);
  React.useLayoutEffect(() => {
    change.current = onChangeText;
  }, [onChangeText]);
  const handleChange = React.useCallback((text: string) => {
    change.current(text);
  }, []);

  return {
    value,
    onChangeText: handleChange,
    onSubmitEditing: next ? () => next.current?.focus() : undefined,
    ...(Platform.OS === 'ios'
      ? {
          // A paste can finish in the same frame as Next. Reconcile only
          // the final editing event, never an intermediate submit snapshot.
          onEndEditing: ({ nativeEvent: { text } }) => {
            if (value !== text) handleChange(text);
            validate(text);
          },
        }
      : { onBlur: () => validate() }),
  };
}

interface WizardStep1IdentityProps {
  agency?: boolean;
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
  agency,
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
      <Text style={styles.stepHeading}>
        {agency ? 'Work email and password' : 'Account Details'}
      </Text>
      <Text style={styles.stepHint}>
        We’ll send a confirmation link to this address.
      </Text>

      <Input
        mint
        testID='registration-email-input'
        label={agency ? 'Work email' : 'Email'}
        returnKeyType='next'
        submitBehavior='submit'
        onSubmitEditing={() => passwordRef.current?.focus()}
        placeholder={agency ? 'you@youragency.co.uk' : 'you@example.com'}
        value={email}
        onChangeText={onChangeEmail}
        onBlur={onBlurEmail}
        errorText={errors.email}
        leftIcon='mail-outline'
        keyboardType='email-address'
        autoCapitalize='none'
        autoCorrect={false}
        accessibilityHint='Enter the email address on your invitation'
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
        errorText={errors.password}
        leftIcon='lock-closed-outline'
        rightIcon={passwordVisible ? 'eye-off-outline' : 'eye-outline'}
        onRightIconPress={onTogglePasswordVisibility}
        rightIconAccessibilityLabel={
          passwordVisible ? 'Hide password' : 'Show password'
        }
        secureTextEntry={!passwordVisible}
        accessibilityHint='Create a secure password with at least 8 characters'
        editor={SignupEditor}
        {...signupTraits}
        variant='outline'
        size='lg'
        fullWidth
        required
      />
      {/* Keep the meter mounted and the confirmation field stationary from
          the first keystroke while the iOS secure editor has focus. */}
      <PasswordStrengthBar
        password={password}
        showGuidance={Platform.OS === 'ios'}
      />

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
        editor={SignupEditor}
        {...signupTraits}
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
