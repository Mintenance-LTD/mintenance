import { useCallback } from 'react';
import { BackHandler } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { JobOrigin, JobsStackParamList } from './types';
import { goToTab } from './hooks';

// Escrow and Documents are registered in both account and business stacks.
export function accountOrigin(
  state?: { index: number; routes: readonly { name: string }[] },
  fallback: 'BusinessTab' | 'ProfileTab' = 'ProfileTab'
) {
  const tab = state?.routes?.[state.index]?.name;
  return tab === 'BusinessTab' || tab === 'ProfileTab' ? tab : fallback;
}

export function useJobReturn(
  navigation: NativeStackNavigationProp<JobsStackParamList>,
  origin: JobOrigin | undefined,
  fallback: () => void
) {
  const back = useCallback(() => {
    if (!origin) {
      fallback();
      return;
    }
    navigation.popTo('JobsList');
    goToTab(navigation, origin);
  }, [navigation, origin, fallback]);
  useFocusEffect(
    useCallback(() => {
      if (!origin) return;
      const subscription = BackHandler.addEventListener(
        'hardwareBackPress',
        () => {
          back();
          return true;
        }
      );
      return () => subscription.remove();
    }, [origin, back])
  );
  return back;
}
