import React from 'react';
import {
  TouchableOpacity,
  StyleSheet,
  Platform,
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
  const compact =
    (width - insets.left - insets.right) / state.routes.length < 66 * fontScale;
  const active = me.brand2;
  const secondary = me.ink3;
  const contractor = user?.role === 'contractor';

  return (
    <View
      testID='primary-tab-bar'
      style={[
        styles.tabBar,
        {
          paddingBottom: Math.max(insets.bottom, 4),
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      <View style={styles.topBorder} />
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
                  isFocused && styles.selected,
                  isAddTab && styles.addButton,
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
  tabBar: {
    backgroundColor: '#FFFFFF',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: -1 },
        shadowOpacity: 0.04,
        shadowRadius: 8,
      },
      android: {
        elevation: 8,
      },
    }),
  },
  topBorder: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#EBEBEB',
  },
  tabRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'space-around',
    paddingTop: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 2,
    paddingBottom: 2,
    minHeight: 52,
  },
  selected: { backgroundColor: me.brandSoft },
  iconContainer: {
    width: 46,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 11,
    textAlign: 'center',
    fontWeight: '500',
    marginTop: 2,
    letterSpacing: 0.1,
  },
  tabLabelActive: {
    fontWeight: '600',
  },
  badgeContainer: {
    position: 'absolute',
    top: -5,
    right: -6,
    backgroundColor: '#BC3C36',
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    lineHeight: 12,
    textAlign: 'center',
  },
  badgeDot: {
    position: 'absolute',
    top: -2,
    right: -4,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#BC3C36',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  addButton: {
    width: 46,
    height: 34,
    borderRadius: 14,
    backgroundColor: me.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
