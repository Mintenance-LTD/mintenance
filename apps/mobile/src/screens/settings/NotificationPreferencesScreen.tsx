// Account-scoped notification delivery preferences with failure-safe saving.
import React, { useEffect, useMemo, useState, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  Switch,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { mobileApiClient } from '../../utils/mobileApiClient';
import { useAuth } from '../../contexts/AuthContext';
import { me } from '../../design-system/mint-editorial';
import { MintScreenBackBar } from '../../components/shared';
import { logger } from '../../utils/logger';
import { styles } from './notificationPreferencesStyles';
import { HHMM, normaliseHHMM } from './quietHours';

interface Prefs {
  push_enabled: boolean;
  email_enabled: boolean;
  sms_enabled: boolean;
  in_app_enabled: boolean;
  disabled_types: string[];
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  timezone: string;
}

const DEFAULTS: Prefs = {
  push_enabled: true,
  email_enabled: true,
  sms_enabled: true,
  in_app_enabled: true,
  disabled_types: [],
  quiet_hours_start: null,
  quiet_hours_end: null,
  timezone: 'UTC',
};

interface EventDef {
  type: string;
  label: string;
  sub?: string;
}
interface PurposeGroup {
  key: string;
  title: string;
  icon: keyof typeof import('@expo/vector-icons').Ionicons.glyphMap;
  tint: string;
  fg: string;
  events: EventDef[];
}

// Purpose grouping matches the homeowner-deck design and the audience's
// mental model (Bids vs Payments vs Reminders). Event keys must match
// the canonical NotificationService event names — these are the ones
// that `user_notification_preferences.disabled_types` filters.
const GROUPS: readonly PurposeGroup[] = [
  {
    key: 'bids',
    title: 'Bids on your jobs',
    icon: 'briefcase',
    tint: me.brandSoft,
    fg: me.brand,
    events: [
      { type: 'bid_received', label: 'When a contractor bids' },
      { type: 'quote_amendment_update', label: 'Quote amendment updates' },
      { type: 'bid_accepted', label: 'When your bid is accepted' },
    ],
  },
  {
    key: 'messages',
    title: 'Messages',
    icon: 'chatbubbles',
    tint: me.infoBg,
    fg: me.infoFg,
    events: [
      { type: 'message_received', label: 'New messages from contractors' },
    ],
  },
  {
    key: 'payments',
    title: 'Payment & escrow',
    icon: 'card',
    tint: me.brandSoft,
    fg: me.brand,
    events: [
      { type: 'payment', label: 'Payment confirmations' },
      { type: 'escrow_released', label: 'Money released to the contractor' },
      { type: 'escrow_auto_released', label: '7-day auto-release reminder' },
    ],
  },
  {
    key: 'jobs',
    title: 'Job updates',
    icon: 'hammer',
    tint: me.warnBg,
    fg: me.warnFg,
    events: [
      { type: 'contract_signed', label: 'Contract signed' },
      { type: 'contractor_eta', label: 'Contractor arrival estimates' },
      {
        type: 'property_followup',
        label: 'Property follow-ups assigned to you',
      },
      { type: 'job_completed', label: 'Job marked complete by contractor' },
      { type: 'changes_requested', label: 'Changes requested on your work' },
    ],
  },
  {
    key: 'discovery',
    title: 'Discovery & tips',
    icon: 'sparkles',
    tint: me.bg3,
    fg: me.ink2,
    events: [
      { type: 'job_nearby', label: 'New jobs near you (contractors)' },
      { type: 'cashflow_digest', label: 'Friday cash-flow digest' },
    ],
  },
];

// 2026-05-27 audit-71 P1: the urgent banner below promises that
// payment confirmations + escrow holds + contractor "I'm on the way"
// always reach the user — but the same UI also rendered `payment`
// as a toggleable row, letting the user mute it. Server enforcement
// already drops these types from `disabled_types` (see
// NotificationPreferenceResolver.ts), and this UI guarantee removes
// the confusing "I muted it but it still arrives" moment by rendering
// always-on rows as an "Always on" pill rather than a switch.
// Keep this set in sync with NotificationPreferenceResolver.ts.
const contractorLabels: Record<string, string> = {
  message_received: 'New messages from customers',
  escrow_released: 'Payment released to you',
  job_nearby: 'New jobs near you',
};
function groupsForRole(role?: string): readonly PurposeGroup[] {
  const contractor = role === 'contractor';
  const hidden = new Set(
    contractor
      ? ['bid_received', 'job_completed', 'contractor_eta']
      : ['bid_accepted', 'changes_requested', 'job_nearby', 'cashflow_digest']
  );
  return GROUPS.map((g) => ({
    ...g,
    title: contractor && g.key === 'bids' ? 'Your bids & quotes' : g.title,
    events: g.events
      .filter((e) => !hidden.has(e.type))
      .map((e) => ({
        ...e,
        label: contractor ? (contractorLabels[e.type] ?? e.label) : e.label,
      })),
  })).filter((g) => g.events.length);
}
const ALWAYS_ON_TYPES = new Set<string>([
  'payment',
  'payment_received',
  'contractor_en_route',
]);

function stripAlwaysOnFromDisabled(disabledTypes: string[]): string[] {
  return disabledTypes.filter((t) => !ALWAYS_ON_TYPES.has(t));
}

export const NotificationPreferencesScreen: React.FC = () => {
  const { user } = useAuth();
  return (
    <NotificationPreferences
      key={user?.id ?? 'signed-out'}
      accountId={user?.id}
      role={user?.role}
    />
  );
};

const NotificationPreferences: React.FC<{
  accountId?: string;
  role?: string;
}> = ({ role, accountId }) => {
  const insets = useSafeAreaInsets();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const saveInFlight = useRef(false);
  const [saving, setSaving] = useState(false);
  const [quietStartDraft, setQuietStartDraft] = useState<string>('');
  const [quietEndDraft, setQuietEndDraft] = useState<string>('');

  const disabledSet = useMemo(
    () => new Set(prefs.disabled_types),
    [prefs.disabled_types]
  );

  useEffect(() => {
    let active = true;
    if (!accountId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(false);
    (async () => {
      try {
        const body = await mobileApiClient.get<Prefs>(
          '/api/user/notification-preferences'
        );
        if (!active) return;
        const merged = {
          ...DEFAULTS,
          ...body,
          disabled_types: Array.isArray(body.disabled_types)
            ? body.disabled_types
            : [],
        };
        setPrefs(merged);
        setQuietStartDraft(merged.quiet_hours_start ?? '');
        setQuietEndDraft(merged.quiet_hours_end ?? '');
      } catch (err) {
        if (active) setLoadError(true);
        logger.warn('Failed to load notification preferences', { err });
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [attempt, accountId]);

  const toggleType = (type: string) => {
    // audit-71 P1: ALWAYS_ON types render as a static "Always on" pill
    // with no switch — defend the toggle path too, so a bad call site
    // can't add them to disabled_types.
    if (ALWAYS_ON_TYPES.has(type)) return;
    setPrefs((prev) => {
      const next = new Set(prev.disabled_types);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return { ...prev, disabled_types: Array.from(next) };
    });
  };

  const toggleAllInGroup = (g: PurposeGroup, allMuted: boolean) => {
    setPrefs((prev) => {
      const next = new Set(prev.disabled_types);
      g.events.forEach((e) => {
        if (ALWAYS_ON_TYPES.has(e.type)) return; // can't mute always-on
        if (allMuted) next.delete(e.type);
        else next.add(e.type);
      });
      return { ...prev, disabled_types: Array.from(next) };
    });
  };

  const clearQuietHours = () => {
    setQuietStartDraft('');
    setQuietEndDraft('');
  };

  const save = async () => {
    if (
      !accountId ||
      !mounted.current ||
      loading ||
      loadError ||
      saveInFlight.current
    )
      return;
    if (quietStartDraft && !HHMM.test(quietStartDraft)) {
      Alert.alert('Quiet hours', 'Use 24-hour time, e.g. 22:00');
      return;
    }
    if (quietEndDraft && !HHMM.test(quietEndDraft)) {
      Alert.alert('Quiet hours', 'Use 24-hour time, e.g. 07:00');
      return;
    }
    // Pad "9:00" -> "09:00" for the server's two-digit-hour contract, and
    // echo the canonical form back into the fields so what the user sees
    // is what was stored.
    const quietStart = quietStartDraft ? normaliseHHMM(quietStartDraft) : '';
    const quietEnd = quietEndDraft ? normaliseHHMM(quietEndDraft) : '';
    if (quietStart !== quietStartDraft) setQuietStartDraft(quietStart);
    if (quietEnd !== quietEndDraft) setQuietEndDraft(quietEnd);
    saveInFlight.current = true;
    setSaving(true);
    try {
      // audit-71 P1: never persist always-on types in disabled_types.
      // Server filter is the authoritative defence but stripping here
      // keeps the persisted row honest with the UI's "Always on" pill.
      const cleanedDisabled = stripAlwaysOnFromDisabled(prefs.disabled_types);
      await mobileApiClient.patch('/api/user/notification-preferences', {
        push_enabled: prefs.push_enabled,
        email_enabled: prefs.email_enabled,
        sms_enabled: prefs.sms_enabled,
        in_app_enabled: prefs.in_app_enabled,
        disabled_types: cleanedDisabled,
        quiet_hours_start: quietStart || null,
        quiet_hours_end: quietEnd || null,
        timezone: prefs.timezone || 'UTC',
      });
      if (!mounted.current) return;
      setPrefs((p) => ({
        ...p,
        quiet_hours_start: quietStart || null,
        quiet_hours_end: quietEnd || null,
      }));
      Alert.alert('Saved', 'Notification preferences updated.');
    } catch (err) {
      if (!mounted.current) return;
      Alert.alert(
        'Save failed',
        err instanceof Error ? err.message : 'Please try again.'
      );
    } finally {
      saveInFlight.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  if (!accountId) {
    return (
      <View style={styles.container}>
        <MintScreenBackBar fallbackScreen='ProfileMain' />
        <Text>Sign in to manage notification preferences.</Text>
      </View>
    );
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={me.brand} />
      </View>
    );
  }

  if (loadError)
    return (
      <View style={styles.container}>
        <MintScreenBackBar fallbackScreen='ProfileMain' />
        <Text>
          Unable to load your saved preferences. Nothing has been changed.
        </Text>
        <TouchableOpacity
          accessibilityRole='button'
          onPress={() => setAttempt((value) => value + 1)}
        >
          <Text>Try again</Text>
        </TouchableOpacity>
      </View>
    );

  return (
    <View style={styles.container}>
      <MintScreenBackBar fallbackScreen='ProfileMain' />
      <ScrollView
        pointerEvents={saving ? 'none' : 'auto'}
        style={{ flex: 1 }}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + 100 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headerWrap}>
          <Text style={styles.headline}>Notifications</Text>
          <Text style={styles.sub}>
            Choose which updates you want and set quiet hours below.
          </Text>
        </View>

        <View style={styles.urgentBanner}>
          <View style={styles.urgentBannerIconWrap}>
            <Ionicons name='shield-checkmark' size={16} color={me.onBrand} />
          </View>
          <Text style={styles.urgentBannerText}>
            <Text style={styles.urgentBannerStrong}>Always on</Text>
            {' · '}
            {role === 'contractor'
              ? 'Payment confirmations stay on during quiet hours.'
              : 'Payment confirmations and contractor arrival updates stay on during quiet hours.'}
          </Text>
        </View>

        {groupsForRole(role).map((g) => {
          const allMuted = g.events
            .filter((e) => !ALWAYS_ON_TYPES.has(e.type))
            .every((e) => disabledSet.has(e.type));
          return (
            <View key={g.key} style={styles.group}>
              <View style={styles.groupHeaderRow}>
                <View
                  style={[styles.groupIconWrap, { backgroundColor: g.tint }]}
                >
                  <Ionicons name={g.icon} size={16} color={g.fg} />
                </View>
                <Text style={styles.groupTitle}>{g.title}</Text>
                <TouchableOpacity
                  onPress={() => toggleAllInGroup(g, allMuted)}
                  accessibilityRole='button'
                  accessibilityLabel={
                    allMuted
                      ? `Unmute all ${g.title.toLowerCase()}`
                      : `Mute all ${g.title.toLowerCase()}`
                  }
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={styles.groupAllMuted}>
                    {allMuted ? 'Unmute all' : 'Mute all'}
                  </Text>
                </TouchableOpacity>
              </View>

              {g.events.map((e, idx) => {
                const enabled = !disabledSet.has(e.type);
                const isAlwaysOn = ALWAYS_ON_TYPES.has(e.type);
                return (
                  <View
                    key={e.type}
                    style={
                      idx === g.events.length - 1 ? styles.rowBare : styles.row
                    }
                  >
                    <View style={styles.rowFlex}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.rowLabel}>{e.label}</Text>
                        {e.sub ? (
                          <Text style={styles.rowSub}>{e.sub}</Text>
                        ) : null}
                      </View>
                      {isAlwaysOn ? (
                        // audit-71 P1: pill instead of switch so the
                        // banner's "always on" copy matches reality.
                        <View
                          accessibilityRole='text'
                          accessibilityLabel={`${e.label} is always on`}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                            borderRadius: 999,
                            backgroundColor: me.brandSoft,
                          }}
                        >
                          <Text
                            style={{
                              color: me.brand,
                              fontSize: 12,
                              fontWeight: '600',
                            }}
                          >
                            Always on
                          </Text>
                        </View>
                      ) : (
                        <Switch
                          value={enabled}
                          onValueChange={() => toggleType(e.type)}
                          trackColor={{ false: me.line, true: me.brand }}
                          thumbColor={me.onBrand}
                        />
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          );
        })}

        <View style={styles.quietCard}>
          <Text style={styles.quietTitle}>Quiet hours</Text>
          <Text style={styles.quietDesc}>
            We won&apos;t push during these hours. Use 24-hour time, e.g. 22:00
            to 07:00. Critical alerts (above) still come through.
          </Text>
          <View style={styles.quietRow}>
            <View style={styles.quietInputBlock}>
              <Text style={styles.quietInputLabel}>Start</Text>
              <TextInput
                value={quietStartDraft}
                onChangeText={setQuietStartDraft}
                placeholder='22:00'
                placeholderTextColor={me.ink3}
                style={styles.quietInput}
                keyboardType='numbers-and-punctuation'
                maxLength={5}
                autoCapitalize='none'
                accessibilityLabel='Quiet hours start time'
              />
            </View>
            <View style={styles.quietArrow}>
              <Ionicons name='arrow-forward' size={16} color={me.ink3} />
            </View>
            <View style={styles.quietInputBlock}>
              <Text style={styles.quietInputLabel}>End</Text>
              <TextInput
                value={quietEndDraft}
                onChangeText={setQuietEndDraft}
                placeholder='07:00'
                placeholderTextColor={me.ink3}
                style={styles.quietInput}
                keyboardType='numbers-and-punctuation'
                maxLength={5}
                autoCapitalize='none'
                accessibilityLabel='Quiet hours end time'
              />
            </View>
          </View>
          {(quietStartDraft || quietEndDraft) && (
            <TouchableOpacity
              style={styles.quietToggleBtn}
              onPress={clearQuietHours}
              accessibilityRole='button'
              accessibilityLabel='Turn off quiet hours'
            >
              <Text style={styles.quietToggleBtnText}>Turn off</Text>
            </TouchableOpacity>
          )}
          <Text style={styles.quietTimezone}>
            Timezone: {prefs.timezone || 'UTC'}
          </Text>
        </View>
      </ScrollView>

      <View
        style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 14) }]}
      >
        <TouchableOpacity
          style={[styles.saveButton, saving && styles.saveButtonDisabled]}
          onPress={save}
          disabled={saving}
          accessibilityRole='button'
          accessibilityLabel='Save notification preferences'
        >
          {saving ? (
            <ActivityIndicator color={me.onBrand} />
          ) : (
            <>
              <Ionicons name='checkmark-circle' size={18} color={me.onBrand} />
              <Text style={styles.saveButtonText}>Save preferences</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
};

export default NotificationPreferencesScreen;
