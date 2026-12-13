/**
 * Navigation Constants
 *
 * Centralized navigation configuration and constants
 */

import { Ionicons } from '@expo/vector-icons';

export const NAVIGATION_CONSTANTS = {
  TAB_BAR_HEIGHT: 64,
  TAB_BAR_PADDING: 8,
  ICON_SIZE: 22,
  ACTIVE_ICON_SIZE: 24,
};

export const TAB_CONFIG = {
  HomeTab: {
    icon: 'home-outline' as keyof typeof Ionicons.glyphMap,
    activeIcon: 'home' as keyof typeof Ionicons.glyphMap,
    label: 'Home',
  },
  JobsTab: {
    icon: 'clipboard-outline' as keyof typeof Ionicons.glyphMap,
    activeIcon: 'clipboard' as keyof typeof Ionicons.glyphMap,
    label: 'Jobs',
  },
  AddTab: {
    icon: 'add-circle-outline' as keyof typeof Ionicons.glyphMap,
    activeIcon: 'add-circle' as keyof typeof Ionicons.glyphMap,
    label: '',
  },
  MessagingTab: {
    icon: 'chatbubbles-outline' as keyof typeof Ionicons.glyphMap,
    activeIcon: 'chatbubbles' as keyof typeof Ionicons.glyphMap,
    label: 'Messages',
  },
  BusinessTab: {
    icon: 'briefcase-outline' as keyof typeof Ionicons.glyphMap,
    activeIcon: 'briefcase' as keyof typeof Ionicons.glyphMap,
    label: 'Business',
  },
  ProfileTab: {
    icon: 'person-outline' as keyof typeof Ionicons.glyphMap,
    activeIcon: 'person' as keyof typeof Ionicons.glyphMap,
    label: 'Profile',
  },
};
