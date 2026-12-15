import React from 'react';
import {
  TouchableOpacity,
  StyleSheet,
  useWindowDimensions,
  View,
  Text,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { StackActions } from '@react-navigation/native';
import { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { TAB_CONFIG } from '../constants';
import { useAuth } from '../../contexts/AuthContext';

import { me } from '../../design-system/mint-editorial';
import { useTheme } from '../../design-system/theme';

const TabBadge: React.FC<{ badge: number | string | boolean | undefined }> = ({
  badge,
}) => {
  if (badge === undefined || badge === false || badge === 0 || badge === '') {
    return null;
  }

  if (badge === true) {
    return <View style={styles.badgeDot} />;
  }

  const numericValue = typeof badge === 'string' ? parseInt(badge, 10) : badge;
  if (typeof numericValue === 'number' && numericValue <= 0) {
    return null;
  }

  const displayText =
    typeof numericValue === 'number' && numericValue > 99
      ? '99+'
      : String(badge);

  return (
    <View style={styles.badgeContainer}>
      <Text maxFontSizeMultiplier={1.2} style={styles.badgeText}>
        {displayText}
      </Text>
    </View>
  );
};

export const CustomTabBar: React.FC<BottomTabBarProps> = ({
  state,
  descriptors,
  navigation,
}) => {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { width, fontScale } = useWindowDimensions();
  const { colorScheme, theme } = useTheme();
  const dark = colorScheme === 'dark';
  const compact =
    (width - insets.left - insets.right) / state.routes.length < 66 * fontScale;
  const active = dark ? me.brandSoft : me.brand2;
  const secondary = dark ? theme.colors.text.secondary : me.ink2;
  const contractor = user?.role === 'contractor';

  return (
    <View
      style={[
        styles.tabBar,
        {
          paddingBottom: Math.max(insets.bottom, 4),
          paddingLeft: insets.left,
          paddingRight: insets.right,
          backgroundColor: dark ? theme.colors.surface.primary : me.surface,
          borderTopColor: dark ? theme.colors.border.primary : me.line,
        },
      ]}
    >
      <View style={styles.tabRow}>
        {state.routes.map((route, index) => {
          const descriptor = descriptors[route.key];
          if (!descriptor) return null;
          const { options } = descriptor;
          const config = TAB_CONFIG[route.name as keyof typeof TAB_CONFIG];
          const label =
            typeof options.tabBarLabel === 'string'
              ? options.tabBarLabel
              : (options.title ?? config?.label ?? route.name);
          const isFocused = state.index === index;
          const isAddTab = route.name === 'AddTab';
          const badge = options.tabBarBadge;

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });

            if (!event.defaultPrevented) {
              // A Jobs tab press always returns to the existing list. Target
              // its stack so React Navigation 7 does not push another list
              // above the detail screen and leave a misleading back history.
              const nested = route.state;
              if (
                !isAddTab &&
                (isFocused || route.name === 'JobsTab') &&
                nested?.key &&
                ((nested.index ?? 0) > 0 ||
                  (route.name === 'JobsTab' &&
                    nested.routes?.[0]?.name !== 'JobsList'))
              ) {
                navigation.dispatch({
                  ...(route.name === 'JobsTab'
                    ? StackActions.popTo('JobsList')
                    : StackActions.popToTop()),
                  target: nested.key,
                });
              }
              if (!isFocused) navigation.navigate(route.name);
            }
          };

          const icon = isAddTab
            ? contractor
              ? 'search'
              : 'add'
            : isFocused
              ? config?.activeIcon
              : config?.icon;
          const title = isAddTab
            ? contractor
              ? compact
                ? 'Find'
                : 'Find jobs'
              : compact
                ? 'Post'
                : 'Post job'
            : compact && route.name === 'MessagingTab'
              ? 'Inbox'
              : compact && route.name === 'BusinessTab'
                ? 'Tools'
                : label;
          const color = isFocused || isAddTab ? active : secondary;
          const count = Number(badge);
          return (
            <TouchableOpacity
              key={route.key}
              accessibilityRole={isAddTab && !contractor ? 'button' : 'tab'}
              accessibilityState={isFocused ? { selected: true } : {}}
              accessibilityLabel={
                isAddTab
                  ? contractor
                    ? 'Find jobs'
                    : 'Post a job'
                  : (options.tabBarAccessibilityLabel ?? label)
              }
              accessibilityValue={
                count > 0 ? { text: `${count} unread` } : undefined
              }
              testID={
                options.tabBarButtonTestID ??
                (options as { tabBarTestID?: string }).tabBarTestID ??
                (isAddTab ? 'tab-primary-action' : undefined)
              }
              onPress={onPress}
              onLongPress={() =>
                navigation.emit({ type: 'tabLongPress', target: route.key })
              }
              style={styles.tabItem}
              activeOpacity={0.7}
            >
              <View
                style={[
                  styles.iconContainer,
                  isFocused && {
                    backgroundColor: dark ? me.brand2 : me.brandSoft,
                  },
                  isAddTab && styles.action,
                  isAddTab && isFocused && styles.selectedAction,
                ]}
              >
                <Ionicons
                  accessible={false}
                  name={icon ?? 'help-outline'}
                  size={isAddTab && !contractor ? 26 : 22}
                  color={isAddTab ? me.onBrand : color}
                />
                <TabBadge badge={badge} />
              </View>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.85}
                maxFontSizeMultiplier={1.35}
                style={[
                  styles.tabLabel,
                  { color },
                  (isFocused || isAddTab) && styles.tabLabelActive,
                ]}
              >
                {title}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  tabBar: { borderTopWidth: StyleSheet.hairlineWidth },
  tabRow: { flexDirection: 'row', alignItems: 'stretch' },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 7,
    paddingBottom: 4,
    minHeight: 60,
    gap: 3,
  },
  iconContainer: {
    width: 44,
    height: 30,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  action: { backgroundColor: me.brand2 },
  selectedAction: {
    backgroundColor: me.okFg,
    borderWidth: 2,
    borderColor: me.brandSoft,
  },
  tabLabel: { fontSize: 11, fontWeight: '500', textAlign: 'center' },
  tabLabelActive: { fontWeight: '700' },
  badgeContainer: {
    position: 'absolute',
    right: -3,
    top: -4,
    backgroundColor: me.errFg,
    borderRadius: 10,
    minWidth: 18,
    minHeight: 18,
    paddingHorizontal: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  badgeText: { fontSize: 10, fontWeight: '700', color: me.onBrand },
  badgeDot: {
    position: 'absolute',
    top: 0,
    right: 4,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: me.errFg,
  },
});
