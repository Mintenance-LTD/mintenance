import React, { forwardRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  TextInputProps,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { me } from '../../design-system/mint-editorial';

type InputVariant = 'default' | 'outline' | 'error' | 'filled' | 'underline';

interface InputProps extends TextInputProps {
  editor?: React.ComponentType<TextInputProps & React.RefAttributes<TextInput>>;
  containerStyle?: ViewStyle | ViewStyle[];
  variant?: InputVariant;
  label?: string;
  leftIcon?: string;
  rightIcon?: string;
  rightIconAccessibilityLabel?: string;
  onRightIconPress?: () => void;
  size?: string;
  fullWidth?: boolean;
  required?: boolean;
  state?: string;
  errorText?: string;
  /**
   * Use the Direction A · Mint Editorial palette. On by default
   * so validation feedback matches the app.
   */
  mint?: boolean;
}

// Mint Editorial field palette — see design-system/mint-editorial.ts.
const MINT_FIELD = {
  borderColor: me.line,
  backgroundColor: me.surface,
  color: me.ink,
  placeholderTextColor: me.ink2,
};
const MINT_FIELD_ERROR = {
  borderColor: me.errFg,
  backgroundColor: me.errBg,
  color: me.ink,
  placeholderTextColor: me.ink2,
};

const VARIANT_STYLES: Record<
  InputVariant,
  {
    borderColor: string;
    backgroundColor: string;
    color: string;
    placeholderTextColor: string;
  }
> = {
  default: {
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.backgroundSecondary,
    color: theme.colors.textPrimary,
    placeholderTextColor: theme.colors.textTertiary,
  },
  outline: {
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
    color: theme.colors.textPrimary,
    placeholderTextColor: theme.colors.textTertiary,
  },
  error: {
    borderColor: theme.colors.error,
    backgroundColor: '#FEF2F2',
    color: theme.colors.textPrimary,
    placeholderTextColor: theme.colors.textTertiary,
  },
  filled: {
    borderColor: 'transparent',
    backgroundColor: theme.colors.backgroundTertiary,
    color: theme.colors.textPrimary,
    placeholderTextColor: theme.colors.textTertiary,
  },
  underline: {
    borderColor: theme.colors.border,
    backgroundColor: 'transparent',
    color: theme.colors.textPrimary,
    placeholderTextColor: theme.colors.textTertiary,
  },
};

export const Input = forwardRef<TextInput, InputProps>(
  (
    {
      editor: Editor = TextInput,
      containerStyle,
      style,
      variant = 'default',
      label,
      leftIcon,
      rightIcon,
      rightIconAccessibilityLabel,
      onRightIconPress,
      size,
      fullWidth,
      required,
      state,
      errorText,
      mint = true,
      ...props
    },
    ref
  ) => {
    const [focused, setFocused] = useState(false);
    const hasError = !!errorText;
    const v = mint
      ? hasError
        ? MINT_FIELD_ERROR
        : MINT_FIELD
      : hasError
        ? VARIANT_STYLES.error
        : (VARIANT_STYLES[variant] ?? VARIANT_STYLES.default);
    const iconColor = hasError
      ? mint
        ? me.errFg
        : theme.colors.error
      : mint
        ? focused
          ? me.brand2
          : me.ink2
        : theme.colors.textTertiary;
    return (
      <View style={containerStyle}>
        <View
          style={[
            styles.container,
            mint && { borderRadius: me.radius.input },
            { borderColor: v.borderColor, backgroundColor: v.backgroundColor },
            focused && mint && !hasError && styles.focused,
          ]}
        >
          {leftIcon ? (
            <Ionicons
              name={leftIcon as keyof typeof Ionicons.glyphMap}
              size={20}
              color={iconColor}
              style={styles.leftIcon}
            />
          ) : null}
          <Editor
            ref={ref}
            accessibilityLabel={label}
            style={[styles.input, { color: v.color }, style]}
            placeholderTextColor={v.placeholderTextColor}
            {...props}
            onFocus={(event) => {
              setFocused(true);
              props.onFocus?.(event);
            }}
            onBlur={(event) => {
              setFocused(false);
              props.onBlur?.(event);
            }}
          />
          {rightIcon ? (
            onRightIconPress ? (
              <TouchableOpacity
                onPress={onRightIconPress}
                style={styles.rightAction}
                accessibilityRole='button'
                accessibilityLabel={
                  rightIconAccessibilityLabel ?? `${rightIcon} button`
                }
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons
                  name={rightIcon as keyof typeof Ionicons.glyphMap}
                  size={20}
                  color={iconColor}
                />
              </TouchableOpacity>
            ) : (
              <Ionicons
                name={rightIcon as keyof typeof Ionicons.glyphMap}
                size={20}
                color={iconColor}
                style={styles.rightIcon}
              />
            )
          ) : null}
        </View>
        {hasError && (
          <Text style={[styles.errorText, mint && { color: me.errFg }]}>
            {errorText}
          </Text>
        )}
      </View>
    );
  }
);

Input.displayName = 'Input';

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 16,
    minHeight: 52,
  },
  focused: { borderColor: me.brand2, backgroundColor: me.bg },
  input: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 12,
  },
  leftIcon: {
    marginRight: 10,
  },
  rightAction: {
    minHeight: 44,
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -10,
  },
  rightIcon: {
    marginLeft: 10,
    padding: 4,
  },
  errorText: {
    fontSize: 12,
    color: theme.colors.error,
    marginTop: 4,
    marginLeft: 4,
  },
});
