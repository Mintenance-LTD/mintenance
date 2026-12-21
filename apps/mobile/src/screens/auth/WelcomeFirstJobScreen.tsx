/** Homeowner setup lives beside the tabs, so target the nested screens via Main. */
import React from 'react';
import {
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import type { RootStackParamList } from '../../navigation/types';
import { useAuth } from '../../contexts/AuthContext';
import { me } from '../../design-system/mint-editorial';

// Canonical brand mark — same asset used by ResetPassword / Register
// / WelcomeScreen so the brand presence stays consistent throughout
// the auth + onboarding flow.
const appIcon = require('../../../assets/icon.png');

interface WelcomeFirstJobScreenProps {
  /** Called after the user picks their next action — dismisses the parent modal. */
  onComplete: () => void;
}

interface ActionRow {
  screen: 'AISearch' | 'AIAssessment';
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  hint: string;
}

const ACTIONS: readonly ActionRow[] = [
  {
    screen: 'AISearch',
    icon: 'search-outline',
    title: 'Find a contractor',
    hint: 'Search by trade or name',
  },
  {
    screen: 'AIAssessment',
    icon: 'camera-outline',
    title: 'Check a repair photo',
    hint: 'Get a first assessment with Mint AI',
  },
];

export const WelcomeFirstJobScreen: React.FC<WelcomeFirstJobScreenProps> = ({
  onComplete,
}) => {
  // Screen runs as a modal *inside* the main tab navigator (mounted
  // by OnboardingGateStack), so we navigate within Main's tab tree
  // rather than the previous broken `CommonActions.reset({routes:
  // [{name: 'Main'}]})` which targeted a sibling stack from inside
  // AuthNavigator and never fired.
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const { user } = useAuth();
  const firstName = user?.first_name?.trim() || user?.firstName?.trim();
  const handlePostJob = () => {
    onComplete();
    navigation.navigate('Main', {
      screen: 'JobsTab',
      params: { screen: 'JobPosting', initial: false },
    });
  };
  const handleExplore = () => {
    onComplete();
    navigation.navigate('Main', { screen: 'HomeTab' });
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.brandTile}>
          <Image
            source={appIcon}
            style={styles.brandTileImage}
            resizeMode='contain'
            accessible={false}
          />
        </View>

        <Text style={styles.headline} accessibilityRole='header'>
          You're <Text style={styles.headlineAccent}>in</Text>
          {firstName ? `, ${firstName}` : ''}.
        </Text>
        <Text style={styles.subhead}>
          Describe the work and add photos to get bids from local tradespeople.
        </Text>

        <View style={styles.card}>
          <Text style={styles.cardEyebrow}>Other ways to start</Text>
          {ACTIONS.map((row, index) => (
            <TouchableOpacity
              accessibilityRole='button'
              onPress={() => {
                onComplete();
                navigation.navigate('Modal', { screen: row.screen });
              }}
              key={row.title}
              style={[styles.actionRow, index > 0 && styles.actionRowBorder]}
            >
              <View style={styles.actionIcon}>
                <Ionicons name={row.icon} size={14} color={me.brand} />
              </View>
              <View style={styles.actionText}>
                <Text style={styles.actionTitle}>{row.title}</Text>
                <Text style={styles.actionHint}>{row.hint}</Text>
              </View>
              <Ionicons name='arrow-forward' size={14} color={me.ink3} />
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={handlePostJob}
          activeOpacity={0.9}
          accessibilityRole='button'
          accessibilityLabel='Post my first job'
        >
          <Text style={styles.primaryBtnText}>+ Post my first job</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.exploreBtn}
          onPress={handleExplore}
          activeOpacity={0.7}
          accessibilityRole='button'
          accessibilityLabel='Explore the app first'
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        >
          <Text style={styles.exploreBtnText}>Explore the app first</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

export default WelcomeFirstJobScreen;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: me.bg,
  },
  content: {
    flexGrow: 1,
    paddingBottom: 18,
    paddingHorizontal: 22,
    paddingTop: 24,
  },
  brandTile: {
    width: 88,
    height: 88,
    borderRadius: 24,
    backgroundColor: me.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 22,
    overflow: 'hidden',
  },
  brandTileImage: {
    width: 56,
    height: 56,
  },
  headline: {
    fontFamily: me.font.display,
    fontSize: 36,
    lineHeight: 40,
    color: me.ink,
    letterSpacing: me.displayTracking,
    marginBottom: 8,
  },
  headlineAccent: {
    color: me.brand,
    fontStyle: 'italic',
  },
  subhead: {
    fontSize: 14,
    color: me.ink2,
    lineHeight: 21,
    marginBottom: 24,
  },
  card: {
    backgroundColor: me.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: me.line,
    padding: 14,
  },
  cardEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    color: me.ink3,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 10,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
  },
  actionRowBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: me.line2,
  },
  actionIcon: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: me.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: {
    flex: 1,
  },
  actionTitle: {
    fontSize: 13.5,
    fontWeight: '500',
    color: me.ink,
  },
  actionHint: {
    fontSize: 11.5,
    color: me.ink3,
    marginTop: 2,
  },
  footer: {
    paddingHorizontal: 22,
    paddingTop: 12,
    paddingBottom: 16,
  },
  primaryBtn: {
    height: 54,
    borderRadius: 14,
    backgroundColor: me.brand,
    alignItems: 'center',
    justifyContent: 'center',
    ...me.shadow.btn,
  },
  primaryBtnText: {
    color: me.onBrand,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  exploreBtn: {
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 4,
  },
  exploreBtnText: {
    color: me.ink3,
    fontSize: 13,
  },
});
