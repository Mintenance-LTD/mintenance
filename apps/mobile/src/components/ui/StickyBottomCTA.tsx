/**
 * StickyBottomCTA - Sticky bottom bar with price and action button
 * Airbnb-style bottom CTA bar for detail screens.
 */
import React, { memo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Platform,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '../../theme';
import { me } from '../../design-system/mint-editorial';

interface StickyBottomCTAProps {
  price?: number;
  priceLabel?: string;
  buttonText: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  secondaryText?: string;
  secondaryAction?: { label: string; onPress: () => void };
  style?: ViewStyle;
  testID?: string;
}

export const StickyBottomCTA: React.FC<StickyBottomCTAProps> = memo(
  ({
    price,
    priceLabel,
    buttonText,
    onPress,
    loading = false,
    disabled = false,
    secondaryText,
    secondaryAction,
    style,
    testID,
  }) => {
    const insets = useSafeAreaInsets();
    const bottomPadding = Math.max(insets.bottom, 20);

    return (
      <View
        style={[styles.container, { paddingBottom: bottomPadding }, style]}
        testID={testID}
      >
        {price !== undefined && (
          <View style={styles.priceSection}>
            <Text style={styles.priceText}>
              {'\u00A3'}
              {price.toLocaleString('en-GB', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </Text>
            {priceLabel && <Text style={styles.priceLabel}>{priceLabel}</Text>}
          </View>
        )}

        <View
          style={price !== undefined ? styles.buttonHalf : styles.buttonFull}
        >
          <TouchableOpacity
            style={[styles.button, disabled && styles.buttonDisabled]}
            onPress={onPress}
            disabled={disabled || loading}
            activeOpacity={0.8}
            accessibilityRole='button'
            accessibilityLabel={buttonText}
            accessibilityState={{
              disabled: disabled || loading,
              busy: loading,
            }}
            accessibilityHint={secondaryText}
            testID={testID ? `${testID}-button` : undefined}
          >
            {loading ? (
              <ActivityIndicator size='small' color={me.onBrand} />
            ) : (
              <Text style={styles.buttonText}>{buttonText}</Text>
            )}
          </TouchableOpacity>
          {secondaryAction && (
            <TouchableOpacity
              accessibilityRole='button'
              onPress={secondaryAction.onPress}
              disabled={disabled || loading}
              style={{
                paddingVertical: 10,
                minHeight: 44,
                justifyContent: 'center',
                alignItems: 'center',
                borderRadius: 12,
                backgroundColor: me.brandSoft,
                marginTop: 8,
              }}
            >
              <Text
                style={{ color: me.brand2, fontWeight: '700', fontSize: 14 }}
              >
                {secondaryAction.label}
              </Text>
            </TouchableOpacity>
          )}
          {secondaryText && (
            <Text style={styles.secondaryText}>{secondaryText}</Text>
          )}
        </View>
      </View>
    );
  }
);

StickyBottomCTA.displayName = 'StickyBottomCTA';

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: theme.colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingTop: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.colors.border,
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: -2 },
        shadowOpacity: 0.06,
        shadowRadius: 10,
      },
      android: { elevation: 4 },
    }),
  },
  priceSection: {
    flex: 1,
  },
  priceText: {
    fontSize: 20,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  priceLabel: {
    fontSize: 13,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  buttonHalf: {
    flex: 1,
    alignItems: 'flex-end',
  },
  buttonFull: {
    flex: 1,
  },
  button: {
    // 2026-07-20 redesign: the primary CTA was near-black, which fought the
    // Mint Editorial brand on every job-detail screen. Mint reads as the
    // product's own action colour; trust is carried by `secondaryText`.
    backgroundColor: me.brand2,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    width: '100%',
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  buttonText: {
    textAlign: 'center',
    color: me.onBrand,
    fontSize: 16,
    fontWeight: '600',
  },
  secondaryText: {
    fontSize: 12,
    color: theme.colors.textSecondary,
    textAlign: 'center',
    marginTop: 4,
  },
});
