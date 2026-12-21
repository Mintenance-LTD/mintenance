/**
 * ErrorView Component
 *
 * Consistent error display for all screens.
 *
 * @filesize Target: <80 lines
 * @compliance Single Responsibility - Error state only
 */

import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NavigationContext } from '@react-navigation/native';
import { theme } from '../../theme';

const OptionalNavigation = NavigationContext ?? React.createContext(undefined);
interface ErrorViewProps {
  onBack?: () => void;
  message: string;
  onRetry?: () => void;
  fullScreen?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
}

export const ErrorView: React.FC<ErrorViewProps> = ({
  message,
  onRetry,
  onBack,
  fullScreen = true,
  icon = 'alert-circle-outline',
}) => {
  const navigation = React.useContext(OptionalNavigation);
  const leave =
    onBack ??
    (fullScreen && navigation?.canGoBack?.()
      ? () => navigation.goBack()
      : undefined);
  return (
    <View style={[styles.container, fullScreen && styles.fullScreen]}>
      <Ionicons name={icon} size={64} color={theme.colors.error} />
      <Text accessibilityRole='alert' style={styles.message}>
        {message}
      </Text>
      {onRetry && (
        <TouchableOpacity
          accessibilityRole='button'
          style={styles.retryButton}
          onPress={onRetry}
        >
          <Text style={styles.retryButtonText}>Try Again</Text>
        </TouchableOpacity>
      )}
      {leave && (
        <TouchableOpacity
          accessibilityRole='button'
          style={styles.back}
          onPress={leave}
        >
          <Text
            style={{
              color: theme.colors.textPrimary,
              fontSize: 16,
              fontWeight: '600',
            }}
          >
            Go back
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  fullScreen: {
    flex: 1,
    backgroundColor: theme.colors.backgroundSecondary,
  },
  message: {
    marginTop: 20,
    fontSize: 18,
    color: theme.colors.textPrimary,
    textAlign: 'center',
    maxWidth: 300,
  },
  back: {
    minHeight: 48,
    marginTop: 12,
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  retryButton: {
    marginTop: 24,
    backgroundColor: theme.colors.textPrimary,
    paddingHorizontal: 24,
    paddingVertical: 16,
    borderRadius: 16,
  },
  retryButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: theme.colors.textInverse,
  },
});
