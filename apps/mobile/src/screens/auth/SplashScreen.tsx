import React from 'react';
import {
  Image,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StreetScene } from '../../components/shared/StreetScene';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';
import type { AuthStackParamList } from '../../navigation/types';
import { me } from '../../design-system/mint-editorial';

// Canonical brand mark — bundled by Expo at build time. Same asset
// used by ResetPasswordScreen, RegisterScreen and the old
// WelcomeScreen header so the brand presence is consistent across
// the auth stack.
const appIcon = require('../../../assets/logo-mark.png');

type SplashScreenNavigationProp = NativeStackNavigationProp<
  AuthStackParamList,
  'Splash'
>;

export const SplashScreen: React.FC = () => {
  const navigation = useNavigation<SplashScreenNavigationProp>();

  const handleCreateAccount = () => {
    navigation.navigate('Welcome');
  };

  const handleSignIn = () => {
    navigation.navigate('Login');
  };

  return (
    <View style={styles.root}>
      <StatusBar barStyle='light-content' />
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <ScrollView
          contentContainerStyle={styles.contentBlock}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.brandRow}>
            <Image
              source={appIcon}
              style={styles.logoImage}
              resizeMode='contain'
              accessible={false}
            />
            <Text style={styles.wordmark}>Mintenance</Text>
          </View>
          <View style={styles.scene} pointerEvents='none'>
            <StreetScene />
          </View>
          <View style={styles.copy}>
            <Text style={styles.headline} accessibilityRole='header'>
              Property care{'\n'}
              <Text style={{ color: me.mint }}>made simple.</Text>
            </Text>
            <Text style={styles.subhead}>
              Find trusted trades and compare bids. Fund escrow before work
              starts, then release payment once you approve the work.
            </Text>

            <View style={styles.ctaStack}>
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={handleCreateAccount}
                activeOpacity={0.9}
                accessibilityRole='button'
                accessibilityLabel='Create a new Mintenance account'
              >
                <Text style={styles.primaryBtnText}>Create account</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={handleSignIn}
                activeOpacity={0.85}
                accessibilityRole='button'
                accessibilityLabel='Sign in to an existing account'
              >
                <Text style={styles.secondaryBtnText}>Sign in</Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
};

export default SplashScreen;

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: me.forest,
  },
  safe: {
    flex: 1,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 16,
    gap: 8,
  },
  wordmark: {
    fontFamily: me.font.display,
    color: me.onBrand,
    fontSize: 22,
    letterSpacing: -0.8,
  },
  logoImage: { width: 32, height: 32, tintColor: me.mint },
  scene: { minHeight: 158, flexGrow: 1, flexBasis: 0, maxHeight: 340 },
  contentBlock: {
    flexGrow: 1,
    justifyContent: 'space-between',
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  copy: { paddingHorizontal: 24, paddingBottom: 22, paddingTop: 12 },
  headline: {
    fontFamily: me.font.display,
    fontSize: 39,
    lineHeight: 44,
    color: me.onBrand,
    letterSpacing: -1.45,
    marginBottom: 14,
  },
  subhead: {
    fontSize: 15,
    lineHeight: 22,
    color: 'rgba(255,255,255,0.88)',
    marginBottom: 24,
  },
  ctaStack: {
    gap: 10,
  },
  primaryBtn: {
    minHeight: 54,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: me.mint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: me.forest,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  secondaryBtn: {
    minHeight: 54,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    color: me.onBrand,
    fontSize: 15,
    fontWeight: '600',
  },
});
