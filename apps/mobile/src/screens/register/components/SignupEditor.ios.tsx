import React, { forwardRef, useRef } from 'react';
import { requireNativeView, requireOptionalNativeModule } from 'expo';
import { StyleSheet, type TextInput, type TextInputProps } from 'react-native';
import { me } from '../../../design-system/mint-editorial';

interface EditorProps {
  ref?: React.Ref<TextInput>;
  editorID?: string;
  initialText: string;
  fieldTitle?: string;
  hint?: string;
  prompt?: string;
  ink: string;
  masked: boolean;
  isConfirmation: boolean;
  style: TextInputProps['style'];
  onEditorFocus: TextInputProps['onFocus'];
  onEditorBlur: TextInputProps['onBlur'];
  onCommitValue: TextInputProps['onEndEditing'];
  onNextField: TextInputProps['onSubmitEditing'];
  onInputValue: (event: { nativeEvent: { text: string } }) => void;
}

// Bundles running on a previously installed binary have no local view.
// Leave its standard TextInput available for the compatibility window.
const NativeEditor = requireOptionalNativeModule?.('MintenanceSignup')
  ? requireNativeView<EditorProps>('MintenanceSignup')
  : null;

const Editor = forwardRef<TextInput, TextInputProps>((props, ref) => {
  const initial = useRef(props.value ?? '');
  if (!NativeEditor) return null;
  return (
    <NativeEditor
      ref={ref}
      editorID={props.testID}
      initialText={initial.current}
      fieldTitle={props.accessibilityLabel}
      hint={props.accessibilityHint}
      prompt={props.placeholder}
      ink={me.ink}
      masked={props.secureTextEntry !== false}
      isConfirmation={props.returnKeyType === 'done'}
      style={styles.field}
      onEditorFocus={props.onFocus}
      onCommitValue={props.onEndEditing}
      onEditorBlur={props.onBlur}
      onNextField={props.onSubmitEditing}
      onInputValue={({ nativeEvent }) => props.onChangeText?.(nativeEvent.text)}
    />
  );
});
Editor.displayName = 'SignupEditor';
const styles = StyleSheet.create({ field: { flex: 1, minHeight: 50 } });
export const SignupEditor = NativeEditor ? Editor : undefined;
