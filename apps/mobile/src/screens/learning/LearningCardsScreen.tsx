import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../contexts/AuthContext';
import { me } from '../../design-system/mint-editorial';
import { MintScreenBackBar } from '../../components/shared';

interface Guide {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  steps: string[];
}
const homeowner: Guide[] = [
  {
    icon: 'home-outline',
    title: 'Post a repair',
    steps: [
      'Open Post Job and select the property that needs work.',
      'Choose a trade and describe the problem. Include a close photo and a wider shot if you can.',
      'Check the address and timing before posting. You can follow the job in Jobs.',
    ],
  },
  {
    icon: 'documents-outline',
    title: 'Compare bids',
    steps: [
      'Open the posted job in Jobs and look at its bids.',
      'Compare what each price covers, including materials and when the contractor can start.',
      'Check the contractor’s profile and reviews. Confirm anything missing before accepting a bid.',
    ],
  },
  {
    icon: 'images-outline',
    title: 'Review finished work',
    steps: [
      'Open the job to see the contractor’s completion photos.',
      'Compare the photos with the work you agreed. If anything is missing, describe what needs to change.',
      'Check the amount and the work before approving payment.',
    ],
  },
];
const contractor: Guide[] = [
  {
    icon: 'map-outline',
    title: 'Find work near your next stop',
    steps: [
      'Open Find Jobs. Search by keyword or choose your trade.',
      'Move the map and tap Search this area to look around your next stop.',
      'Select a marker and check the budget, distance and scope. Open Details before preparing a bid.',
    ],
  },
  {
    icon: 'camera-outline',
    title: 'Document the work',
    steps: [
      'Open the assigned job in Jobs and check the photo requirements before you start.',
      'Take a clear wide shot and a close-up of the problem in good light. Keep personal details out of the frame.',
      'Take the after photos from the same angles. Check the uploads before marking the work complete.',
    ],
  },
  {
    icon: 'wallet-outline',
    title: 'Check a payout',
    steps: [
      'Open Escrow to see which payments are still held and which need attention.',
      'In Business, open Payouts to check released earnings and transfer status.',
      'Open the Stripe dashboard from Payouts to check bank details or outstanding setup steps.',
    ],
  },
];
export const LearningCardsScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const isTrade = user?.role === 'contractor';
  const [open, setOpen] = useState<number | null>(0);
  return (
    <View style={s.screen}>
      <MintScreenBackBar fallbackScreen='HelpCenter' />
      <ScrollView
        contentContainerStyle={[
          s.content,
          { paddingBottom: insets.bottom + 32 },
        ]}
      >
        <Text style={s.eyebrow}>
          {isTrade ? 'FOR CONTRACTORS' : 'FOR HOMEOWNERS'}
        </Text>
        <Text style={s.heading} accessibilityRole='header'>
          Quick guides
        </Text>
        {(isTrade ? contractor : homeowner).map((guide, i) => (
          <View key={guide.title} style={s.card}>
            <TouchableOpacity
              style={s.row}
              accessibilityRole='button'
              accessibilityState={{ expanded: open === i }}
              onPress={() => setOpen(open === i ? null : i)}
            >
              <View style={s.icon}>
                <Ionicons name={guide.icon} size={21} color={me.forest} />
              </View>
              <Text style={s.title}>{guide.title}</Text>
              <Ionicons
                name={open === i ? 'chevron-up' : 'chevron-down'}
                size={18}
                color={me.ink2}
              />
            </TouchableOpacity>
            {open === i &&
              guide.steps.map((step, n) => (
                <View key={step} style={s.step}>
                  <Text style={s.num}>{n + 1}</Text>
                  <Text style={s.body}>{step}</Text>
                </View>
              ))}
          </View>
        ))}
      </ScrollView>
    </View>
  );
};
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: me.bg },
  content: { padding: 18, gap: 12 },
  eyebrow: {
    letterSpacing: 1.2,
    fontWeight: '700',
    fontSize: 12,
    color: me.brand,
  },
  heading: {
    fontFamily: me.font.display,
    fontSize: 31,
    color: me.ink,
    marginBottom: 8,
  },
  card: {
    borderRadius: 18,
    paddingHorizontal: 16,
    backgroundColor: me.surface,
    borderWidth: 1,
    borderColor: me.brandSoft,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 16,
  },
  icon: { backgroundColor: me.brandSoft, padding: 9, borderRadius: 13 },
  title: { flex: 1, fontSize: 17, fontWeight: '700', color: me.ink },
  step: { flexDirection: 'row', gap: 10, paddingBottom: 18 },
  num: {
    fontSize: 15,
    fontWeight: '700',
    color: me.forest,
    width: 24,
    lineHeight: 23,
    textAlign: 'center',
  },
  body: { flex: 1, fontSize: 15, lineHeight: 23, color: me.ink2 },
});
export default LearningCardsScreen;
