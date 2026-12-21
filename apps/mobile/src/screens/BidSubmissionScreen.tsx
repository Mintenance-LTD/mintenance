import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Alert,
  ScrollView,
  Platform,
  KeyboardAvoidingView,
  TextInput,
  Switch,
} from 'react-native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RouteProp } from '@react-navigation/native';
import { JobService } from '../services/JobService';
import { BidService } from '../services/BidService';
import { mobileApiClient } from '../utils/mobileApiClient';
import { useAuth } from '../contexts/AuthContext';
import { Job } from '@mintenance/types';
import { JobsStackParamList } from '../navigation/types';
import { ErrorView } from '../components/shared/ErrorView';
import { goBackSafe, goToTab } from '../navigation/hooks';
import { logger } from '../utils/logger';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { DatePicker } from '../components/ui/DatePicker';
import { QuoteItemEditor } from './create-quote/components/QuoteItemEditor';
import { QuoteItemsList } from './create-quote/components/QuoteItemsList';
import { PricingSummary } from './create-quote/components/PricingSummary';
import type { LineItem } from './create-quote/viewmodels/CreateQuoteViewModel';
import { me } from '../design-system/mint-editorial';
import { styles } from './BidSubmissionStyles';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import { JobRoomScope } from './components/JobRoomScope';
import { formatCurrency } from '../utils/formatCurrency';
import { supabase } from '../config/supabase';
import type { JobRoomScopeOption } from './create-quote/components/LineItemScopeToolbar';
import { featureAccess } from '../utils/featureAccess';
import { useContractorFeeRate } from '../hooks/useContractorFeeRate';
import {
  platformFeeBreakdown,
  formatPlatformFeePercent,
} from '@mintenance/shared';

type Props = {
  route: RouteProp<JobsStackParamList, 'BidSubmission'>;
  navigation: NativeStackNavigationProp<JobsStackParamList, 'BidSubmission'>;
};

const MIN_DESC = 50;
const MAX_DESC = 5000;
const VAT_RATE = 20;

// Keep the calendar day selected on the phone, including during British Summer Time.
const calendarDay = (day: Date) =>
  [
    day.getFullYear(),
    String(day.getMonth() + 1).padStart(2, '0'),
    String(day.getDate()).padStart(2, '0'),
  ].join('-');
const linePence = (item: LineItem) =>
  Math.round(Math.round(item.unit_price * 100) * item.quantity);

const BidSubmissionScreen: React.FC<Props> = ({ route, navigation }) => {
  // 2026-05-27 audit-73 P3: defensive guard against malformed
  // navigation params (deep link missing jobId, notification routing
  // fallback into BidSubmission, an error-boundary retry that loses
  // params). JobDetailsScreen got this same hardening in audit-58
  // P3 #248 — without it, destructuring `route.params.jobId` on an
  // undefined `params` throws before we can render a controlled
  // error state. Render an inline error card + back CTA instead of
  // crashing into the JS exception boundary.
  const params = route.params as
    { jobId?: string; existingBidId?: string } | undefined;
  const jobId = params?.jobId;
  const existingBidId = params?.existingBidId;
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  // Tier-aware platform fee for THIS contractor (decimal). Falls back to
  // the Basic default while loading. Replaces the old hardcoded 5%, which
  // showed every contractor the Business rate regardless of their tier.
  const { rate: platformFeeRate } = useContractorFeeRate();
  const [job, setJob] = useState<Job | null>(null);
  const [mode, setMode] = useState<'quick' | 'detailed'>('quick');

  // Quick bid fields
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [estimatedDuration, setEstimatedDuration] = useState('');
  const [proposedStartDate, setProposedStartDate] = useState<Date | null>(null);

  // Detailed quote fields
  const [lineItems, setLineItems] = useState<LineItem[]>([]);
  const [editingItem, setEditingItem] = useState<number | null>(null);
  const [includeVAT, setIncludeVAT] = useState(true);
  const [terms, setTerms] = useState('');

  // UI state
  const [loading, setLoading] = useState(true);
  const submittingRef = React.useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [bidRecord, setBidRecord] =
    useState<Awaited<ReturnType<typeof BidService.getMyBidForJob>>>(null);
  const [checkedBidId, setCheckedBidId] = useState<string>();

  // 2026-05-28 U5: client-side monthly bid-limit pre-warning. Mirrors the
  // server's CONTRACTOR_BID_LIMIT gate so a contractor learns they're at
  // (or near) their monthly cap before composing + submitting a bid,
  // instead of only after a server rejection. New bids only — editing an
  // existing bid (existingBidId) consumes no new quota. `null` = not yet
  // resolved; the check fails open so a feature-access fetch blip never
  // blocks bidding (the server stays authoritative on the real limit).
  const [bidLimitRemaining, setBidLimitRemaining] = useState<
    number | 'unlimited' | null
  >(null);
  useEffect(() => {
    if (existingBidId || !user || user.role !== 'contractor') return;
    let cancelled = false;
    (async () => {
      try {
        await featureAccess.initialize(user.id, 'contractor');
        if (!cancelled) {
          setBidLimitRemaining(
            featureAccess.getRemainingUsage('CONTRACTOR_BID_LIMIT')
          );
        }
      } catch (err) {
        logger.warn('Bid-limit pre-check failed; allowing bid', {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [existingBidId, user]);

  // Property Rooms Slice 2 — fetch the job's room scope so the
  // line-item editor can offer "Bill by m²" + "Apply to room".
  const [roomsInScope, setRoomsInScope] = useState<JobRoomScopeOption[]>([]);
  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase
          .from('job_rooms')
          .select('id, name, size_sqm_at_post')
          .eq('job_id', jobId)
          .order('created_at', { ascending: true });
        if (error) return; // RLS may hide rows — quietly skip
        if (!cancelled) {
          // 2026-05-27 audit-82 P1: job_rooms.size_sqm_at_post is
          // NUMERIC(8,2) which supabase-js serializes as a string.
          // LineItemScopeToolbar calls .toFixed(1) on it (throws
          // "toFixed is not a function" on strings) and the bid
          // submit payload reads room.size_sqm_at_post as quantity
          // (then ships a STRING into payload.lineItems[].quantity,
          // breaking type stability on the wire). Coerce once at the
          // read boundary so every downstream consumer sees a number
          // or null.
          const rows = (data ?? []) as {
            id: string;
            name: string;
            size_sqm_at_post: number | string | null;
          }[];
          const normalised = rows.map((r) => {
            const raw = r.size_sqm_at_post;
            const n =
              raw == null ? null : typeof raw === 'number' ? raw : Number(raw);
            return {
              id: r.id,
              name: r.name,
              size_sqm_at_post: n != null && Number.isFinite(n) ? n : null,
            };
          });
          setRoomsInScope(normalised as JobRoomScopeOption[]);
        }
      } catch {
        // Silent — slice 2 controls self-hide when array is empty
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [jobId]);

  // Discard-prompt protection — bail-out without saving loses the
  // entire bid draft, which is high-effort content. The prompt covers
  // both quick + detailed modes by checking every input source.
  const isDirty = !!(
    amount ||
    description ||
    estimatedDuration ||
    proposedStartDate ||
    terms ||
    lineItems.length > 0
  );
  const allowExit = useUnsavedChanges(isDirty);
  const fromMap = route?.params?.returnToDiscovery === true;
  // Register after the draft guard. A cancelled discard stays in the editor.
  useEffect(() => {
    if (!fromMap) return;
    return navigation.addListener('beforeRemove', (event) => {
      if (
        event.defaultPrevented ||
        !['POP', 'GO_BACK', 'POP_TO', 'POP_TO_TOP'].includes(
          event.data.action.type
        )
      )
        return;
      goToTab(navigation, 'AddTab');
    });
  }, [navigation, fromMap, isDirty]);

  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!jobId) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setFailed(false);
    setJob(null);
    void JobService.getJobById(jobId)
      .then((value) => {
        if (active) setJob(value);
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [jobId, retry]);

  // 2026-05-24 audit-26 P2: when the screen is opened in "edit" mode
  // (route.params.existingBidId is set — JobDetailsCTA passes this
  // when the contractor taps "Bid Pending — Edit Bid"), pre-populate
  // the quick-bid fields from the existing bid. /api/contractor/bids
  // is contractor-scoped via auth.uid() so we can safely read by
  // bidId. line_items + terms are not stored on `bids` (they live
  // under `quotes`) so the detailed-mode rehydration is out of scope
  // for this pass — the contractor edits the quick-bid summary and
  // any line-item changes are still done from a fresh "Submit Quote".
  useEffect(() => {
    if (!existingBidId || !jobId) return;
    // 2026-05-26 audit-59 P2: PATCH /api/jobs/:id/bids/:bidId only
    // accepts quick-bid fields. Force quick mode on entry so the
    // line-item state from a prior new-bid attempt can't leak into
    // an Edit Bid render and offer detailed inputs the PATCH would
    // ignore.
    setMode('quick');
    let cancelled = false;
    const resolvedJobId = jobId;
    (async () => {
      try {
        // The contractor has at most one bid per job (DB unique
        // constraint on bids(job_id, contractor_id)), so the
        // jobId-scoped read returns either the existing bid or null
        // and we don't need to filter by bidId on the client.
        const result = await BidService.getMyBidForJob(resolvedJobId);
        if (cancelled || !result || result.id !== existingBidId) return;
        setBidRecord(result);
        if (result.status !== 'pending') return;
        // The /api/contractor/bids GET returns a wider shape than the
        // local Bid type (which is the wire shape of submitBid), so
        // pull the hydration fields via a typed record cast rather
        // than the strict Bid interface.
        const target = result as unknown as Record<string, unknown>;
        const amountField = target.amount;
        if (typeof amountField === 'number') {
          setAmount(String(amountField));
        }
        const text =
          (typeof target.description === 'string' && target.description) ||
          (typeof target.message === 'string' && target.message) ||
          '';
        if (text) setDescription(text);
        const dur = target.estimated_duration_days;
        if (typeof dur === 'number' && dur > 0) {
          setEstimatedDuration(String(dur));
        }
        const startStr = target.proposed_start_date;
        if (typeof startStr === 'string') {
          const parsed = new Date(startStr.slice(0, 10) + 'T12:00:00');
          if (!Number.isNaN(parsed.getTime())) setProposedStartDate(parsed);
        }
      } catch (err) {
        logger.warn('Failed to hydrate existing bid', { err });
      } finally {
        if (!cancelled) setCheckedBidId(existingBidId);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [existingBidId, jobId]);

  // Quick bids already contain the full customer price. Only detailed
  // quotes add VAT to their pre-tax line items.
  const entered = amount.trim().replace(',', '.');
  const quickPrice = /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(entered)
    ? Number(entered)
    : 0;
  const pennies =
    mode === 'detailed'
      ? lineItems.reduce((sum, item) => sum + linePence(item), 0)
      : Math.round(quickPrice * 100);
  const subtotal = pennies / 100;
  const taxRate = mode === 'detailed' && includeVAT ? VAT_RATE : 0;
  const vatPence = Math.round((pennies * taxRate) / 100);
  const taxAmount = vatPence / 100;
  const totalAmount = (pennies + vatPence) / 100;
  const feePercentLabel = formatPlatformFeePercent(platformFeeRate);
  const { platformFee, netToContractor: yourEarnings } = platformFeeBreakdown(
    totalAmount,
    platformFeeRate
  );
  const bidAmount = totalAmount;
  const validPrice = Number.isSafeInteger(pennies + vatPence) && pennies > 0;
  const validDays =
    /^\d+$/.test(estimatedDuration) &&
    Number.isSafeInteger(Number(estimatedDuration)) &&
    Number(estimatedDuration) > 0;
  const characters = description.trim().length;
  const descShort = characters > 0 && characters < MIN_DESC;
  const nextField = !validPrice
    ? mode === 'quick'
      ? 'Enter the full price for this job.'
      : 'Add a priced item to your quote.'
    : characters < MIN_DESC
      ? `Add ${MIN_DESC - characters} more ${characters === MIN_DESC - 1 ? 'character' : 'characters'} to your proposal.`
      : !validDays
        ? 'Enter the duration in whole days.'
        : !proposedStartDate
          ? 'Choose a start date.'
          : null;
  const isValid = nextField === null;

  // U5 bid-limit derived state (new-bid flow only).
  const atBidLimit = !existingBidId && bidLimitRemaining === 0;
  const lowBidsRemaining =
    !existingBidId &&
    typeof bidLimitRemaining === 'number' &&
    bidLimitRemaining > 0 &&
    bidLimitRemaining <= 3;
  const bidLimitMessage =
    featureAccess.getFeature('CONTRACTOR_BID_LIMIT')?.upgradeMessage ??
    "You've reached your monthly bid limit. Upgrade to submit more bids.";

  // Line item actions
  const addLineItem = () => setEditingItem(lineItems.length);
  const removeLineItem = (index: number) =>
    setLineItems((prev) => prev.filter((_, i) => i !== index));

  // Property Rooms Slice 2 — apply a unit / room change to one line.
  // When the contractor flips to "Per m²" + picks a room (or vice
  // versa), default the quantity to that room's snapshotted size so
  // they don't have to retype it. Existing non-default quantities
  // are preserved.
  const updateItemScope = (
    index: number,
    change: { unit?: 'item' | 'sqm'; room_id?: string | null }
  ) => {
    setLineItems((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item;
        const next: LineItem = { ...item };
        if (change.unit !== undefined) {
          next.unit = change.unit === 'sqm' ? 'sqm' : 'unit';
        }
        if (change.room_id !== undefined) {
          next.room_id = change.room_id;
        }
        // Snap quantity if the line is now sqm + has a room, and qty
        // is still default 0 or 1.
        if (
          next.unit === 'sqm' &&
          next.room_id &&
          (next.quantity === 0 || next.quantity === 1)
        ) {
          const room = roomsInScope.find((r) => r.id === next.room_id);
          if (room?.size_sqm_at_post) next.quantity = room.size_sqm_at_post;
        }
        return next;
      })
    );
  };

  const handleSubmit = async () => {
    if (submittingRef.current) return;
    setFormError(null);
    if (!user || user.role !== 'contractor') {
      setFormError('Only contractors can submit bids');
      return;
    }
    // U5: stop a new bid at the monthly cap before the round-trip. The
    // server still rejects independently; this just gives a clear,
    // immediate upgrade prompt. Edits (existingBidId) are exempt.
    if (atBidLimit) {
      setFormError(bidLimitMessage);
      return;
    }
    if (!validPrice) {
      setFormError('Please enter a valid bid amount');
      return;
    }
    if (description.trim().length < MIN_DESC) {
      setFormError(`Proposal must be at least ${MIN_DESC} characters`);
      return;
    }
    if (!validDays) {
      setFormError('Please enter an estimated duration');
      return;
    }
    if (!proposedStartDate) {
      setFormError('Please select a proposed start date');
      return;
    }
    if (mode === 'detailed' && lineItems.length === 0) {
      setFormError('Add at least one line item');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      // 2026-05-24 audit-26 P2: when existingBidId is set, route through
      // PATCH /api/jobs/:id/bids/:bidId instead of the create endpoint.
      // The PATCH route only supports {amount, message,
      // estimated_duration_days, proposed_start_date} — the screen's
      // detailed-mode line items + terms can't be updated this way
      // and would be silently dropped, so for now an edit always
      // PATCHes the quick-bid fields regardless of mode and surfaces
      // a notice in the success Alert.
      if (existingBidId) {
        // PATCH /api/jobs/:jobId/bids/:bidId — schema accepts
        // amount, message, estimated_duration_days, proposed_start_date.
        // BidService.updateBid sends `estimated_duration` (string) which
        // gets silently dropped by the route's non-strict Zod schema,
        // so go direct here with the correct field names.
        await mobileApiClient.patch(
          `/api/jobs/${jobId}/bids/${existingBidId}`,
          {
            amount: bidAmount,
            message: description.trim(),
            estimated_duration_days: parseInt(estimatedDuration, 10),
            proposed_start_date: calendarDay(proposedStartDate),
          }
        );
        Alert.alert('Bid Updated', 'Your bid has been updated.', [
          {
            text: 'OK',
            onPress: () => {
              allowExit();
              goBackSafe(navigation, 'JobsList');
            },
          },
        ]);
        return;
      }
      const payload: Record<string, unknown> = {
        jobId,
        contractorId: user.id,
        amount: bidAmount,
        description: description.trim(),
        estimatedDurationDays: parseInt(estimatedDuration, 10),
        proposedStartDate: calendarDay(proposedStartDate),
      };
      if (mode === 'detailed') {
        payload.lineItems = lineItems.map((i) => {
          // Property Rooms Slice 2 — only attach `unit`/`room_id`
          // when meaningful so legacy "Each" + no-room rows persist
          // identically to the pre-Slice-2 shape.
          const line: {
            description: string;
            type: string;
            quantity: number;
            unitPrice: number;
            total: number;
            unit?: 'sqm' | 'item';
            room_id?: string | null;
          } = {
            description: i.item_name,
            type: i.category === 'materials' ? 'material' : 'labor',
            quantity: i.quantity,
            unitPrice: i.unit_price,
            total: linePence(i) / 100,
          };
          if (i.unit === 'sqm') line.unit = 'sqm';
          if (i.room_id) line.room_id = i.room_id;
          return line;
        });
        payload.subtotal = subtotal;
        payload.taxRate = taxRate;
        payload.taxAmount = taxAmount;
        payload.totalAmount = totalAmount;
        if (terms.trim()) payload.terms = terms.trim();
      }
      await JobService.submitBid(
        payload as Parameters<typeof JobService.submitBid>[0]
      );
      Alert.alert('Success', 'Your bid has been submitted!', [
        {
          text: 'OK',
          onPress: () => {
            allowExit();
            goBackSafe(navigation, 'JobsList');
          },
        },
      ]);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Failed to submit bid'
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  // 2026-05-27 audit-73 P3: explicit missing-jobId render path. A
  // malformed deep link or notification-routing fallback that lands
  // here without params previously threw on the route.params
  // destructure. Now we surface a controlled "missing job" screen
  // with a Back affordance instead of crashing into the JS error
  // boundary — same shape as JobDetailsScreen's audit-58 #248 fix.
  if (!jobId) {
    return (
      <View style={styles.loadingContainer}>
        <Text
          style={{ color: me.ink, fontSize: 16, fontWeight: '600' }}
          accessibilityRole='header'
        >
          Job reference missing
        </Text>
        <Text style={{ color: me.ink2, marginTop: 6, textAlign: 'center' }}>
          We could not load the job to bid on. Please go back and try again from
          the job detail screen.
        </Text>
        <TouchableOpacity
          onPress={() => goBackSafe(navigation, 'JobsList')}
          accessibilityRole='button'
          style={{
            marginTop: 18,
            paddingHorizontal: 16,
            paddingVertical: 10,
            borderRadius: 10,
            backgroundColor: me.brand,
          }}
        >
          <Text style={{ color: me.onBrand, fontWeight: '700' }}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!loading && !job)
    return (
      <ErrorView
        message={failed ? 'Failed to load job details' : 'Job not found'}
        onBack={() => goBackSafe(navigation, 'JobsList')}
        onRetry={() => setRetry((n) => n + 1)}
      />
    );
  if (loading || !job) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: me.bg2 }]}>
        <TouchableOpacity
          accessibilityLabel='Go back'
          accessibilityRole='button'
          style={{
            position: 'absolute',
            left: 12,
            top: insets.top + 4,
            padding: 14,
          }}
          onPress={() => goBackSafe(navigation, 'JobsList')}
        >
          <Ionicons name='arrow-back' size={22} color={me.ink} />
        </TouchableOpacity>
        <Text style={{ color: me.ink2 }}>Loading...</Text>
      </View>
    );
  }

  if (
    existingBidId &&
    (bidRecord?.id !== existingBidId ||
      bidRecord.status !== 'pending' ||
      job.status !== 'posted')
  ) {
    return (
      <View style={styles.loadingContainer}>
        <Text
          style={{ color: me.ink, fontSize: 17, fontWeight: '700' }}
          accessibilityRole='header'
        >
          {bidRecord?.id === existingBidId && bidRecord.status
            ? `Bid ${bidRecord.status} · Read-only record`
            : checkedBidId === existingBidId
              ? 'Bid unavailable'
              : 'Checking your bid'}
        </Text>
        {bidRecord?.id === existingBidId &&
          Number.isFinite(Number(bidRecord.amount)) && (
            <Text style={{ color: me.ink2 }}>
              {formatCurrency(bidRecord.amount, 'GBP')}
            </Text>
          )}
        <TouchableOpacity
          accessibilityRole='button'
          style={{ padding: 14 }}
          onPress={() =>
            navigation.replace('JobDetails', {
              jobId,
              ...(fromMap ? { returnToDiscovery: true } : {}),
            })
          }
        >
          <Text style={{ color: me.brand, fontWeight: '700' }}>View job</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => goBackSafe(navigation, 'JobsList')}
          accessibilityRole='button'
          accessibilityLabel='Go back'
        >
          <Ionicons name='arrow-back' size={22} color={me.ink} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>
          {existingBidId
            ? 'Edit bid'
            : mode === 'quick'
              ? 'Submit Bid'
              : 'Submit Quote'}
        </Text>
        <View style={{ width: 40 }} />
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps='handled'
        >
          {/* Job info */}
          <View style={styles.jobCard}>
            <View style={styles.jobIconWrap}>
              <Ionicons name='briefcase-outline' size={22} color={me.brand} />
            </View>
            <View style={styles.jobInfo}>
              <Text style={styles.jobTitle}>{job.title}</Text>
              <Text style={styles.jobDescription} numberOfLines={2}>
                {job.description || 'Review the scope before quoting.'}
              </Text>
              {/* 2026-05-22: homeowner-set budget badge removed \u2014 price
                  this bid yourself based on the work involved. */}
            </View>
          </View>

          {/* U5: monthly bid-limit pre-warning (new bids only). */}
          {atBidLimit && (
            <View style={styles.warningBanner}>
              <Ionicons name='lock-closed' size={16} color={me.errFg} />
              <Text style={styles.warningText}>{bidLimitMessage}</Text>
            </View>
          )}
          {lowBidsRemaining && (
            <View style={styles.bidLimitInfoBanner}>
              <Ionicons name='information-circle' size={16} color={me.brand} />
              <Text style={styles.bidLimitInfoText}>
                {bidLimitRemaining} {bidLimitRemaining === 1 ? 'bid' : 'bids'}{' '}
                left this month on your current plan.
              </Text>
            </View>
          )}

          {/* Property Rooms Slice 1 \u2014 rooms-in-scope panel.
              Renders only when the job has a room snapshot; legacy
              jobs (no snapshot) get nothing here, preserving the
              original look. */}
          <JobRoomScope jobId={jobId} />

          {/* Mode toggle.
              2026-05-26 audit-59 P2: hide detailed-quote tab in edit
              mode. The PATCH /api/jobs/:id/bids/:bidId route only
              accepts {amount, message, estimated_duration_days,
              proposed_start_date} — line_items + tax + terms would
              be silently dropped if the contractor edited them and
              tapped Save. Until the PATCH route is extended to
              update the linked contractor_quotes row, force quick
              mode on edit and don't render the toggle at all.
              New-bid flow is unchanged. */}
          {!existingBidId && (
            <View style={styles.modeToggle} accessibilityRole='tablist'>
              <TouchableOpacity
                style={[
                  styles.modeBtn,
                  mode === 'quick' && styles.modeBtnActive,
                ]}
                onPress={() => {
                  setMode('quick');
                  setFormError(null);
                }}
                accessibilityRole='tab'
                accessibilityLabel='Quick Bid'
                accessibilityState={{ selected: mode === 'quick' }}
              >
                <Text
                  style={[
                    styles.modeBtnText,
                    mode === 'quick' && styles.modeBtnTextActive,
                  ]}
                >
                  Quick Bid
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modeBtn,
                  mode === 'detailed' && styles.modeBtnActive,
                ]}
                onPress={() => {
                  setMode('detailed');
                  setFormError(null);
                }}
                accessibilityRole='tab'
                accessibilityLabel='Detailed Quote'
                accessibilityState={{ selected: mode === 'detailed' }}
              >
                <Text
                  style={[
                    styles.modeBtnText,
                    mode === 'detailed' && styles.modeBtnTextActive,
                  ]}
                >
                  Detailed Quote
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* QUICK MODE: amount field */}
          {mode === 'quick' && (
            <View style={styles.formCard}>
              <Text style={styles.sectionLabel}>Pricing</Text>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Your Bid Amount *</Text>
                <View style={styles.currencyRow}>
                  <View style={styles.currencyPrefix}>
                    <Text style={styles.currencySymbol}>{'\u00A3'}</Text>
                  </View>
                  <TextInput
                    style={styles.currencyInput}
                    value={amount}
                    onChangeText={(value) => {
                      setFormError(null);
                      setAmount(value.replace(/^(?:£\s*)/, ''));
                    }}
                    placeholder='e.g. 250'
                    placeholderTextColor={me.ink3}
                    keyboardType='decimal-pad'
                    accessibilityLabel='Bid amount in pounds'
                  />
                </View>
                <Text
                  style={[
                    styles.hint,
                    !!amount && !validPrice && styles.charCountError,
                  ]}
                >
                  {amount && !validPrice
                    ? 'Use a positive amount with up to two decimal places.'
                    : 'Enter the total including any VAT. Use Detailed Quote to show VAT separately.'}
                </Text>
              </View>
            </View>
          )}

          {/* DETAILED MODE: line items + pricing */}
          {mode === 'detailed' && (
            <>
              {editingItem !== null && (
                <QuoteItemEditor
                  item={lineItems[editingItem]}
                  onCancel={() => setEditingItem(null)}
                  onSave={(item) => {
                    setLineItems((previous) =>
                      editingItem === previous.length
                        ? [
                            ...previous,
                            { ...item, sort_order: previous.length },
                          ]
                        : previous.map((old, index) =>
                            index === editingItem ? { ...old, ...item } : old
                          )
                    );
                    setEditingItem(null);
                  }}
                />
              )}
              <QuoteItemsList
                lineItems={lineItems}
                onAddItem={addLineItem}
                onEditItem={setEditingItem}
                onRemoveItem={removeLineItem}
                roomsInScope={roomsInScope}
                onItemScopeChange={updateItemScope}
              />
              <View style={styles.formCard}>
                <View style={styles.vatRow}>
                  <Text style={styles.vatLabel}>Include VAT (20%)</Text>
                  <Switch
                    value={includeVAT}
                    onValueChange={setIncludeVAT}
                    trackColor={{
                      false: me.line,
                      true: me.brand,
                    }}
                    thumbColor='#FFF'
                    accessibilityRole='switch'
                    accessibilityLabel='Include VAT at 20 percent'
                    accessibilityState={{ checked: includeVAT }}
                  />
                </View>
              </View>
              <PricingSummary
                subtotal={subtotal}
                hideMarkup
                markupPercentage='0'
                discountAmount={0}
                discountPercentage='0'
                taxAmount={taxAmount}
                taxRate={String(taxRate)}
                totalAmount={totalAmount}
              />
            </>
          )}

          {validPrice && (
            <View style={styles.earningsCard}>
              {mode === 'quick' && (
                <View style={styles.earningsRow}>
                  <Text style={styles.earningsLabel}>Your bid</Text>
                  <Text style={styles.earningsValue}>
                    £{bidAmount.toFixed(2)}
                  </Text>
                </View>
              )}
              <View style={styles.earningsRow}>
                <Text style={styles.earningsLabel}>
                  Platform fee ({feePercentLabel})
                </Text>
                <Text style={[styles.earningsValue, { color: me.errFg }]}>
                  -£{platformFee.toFixed(2)}
                </Text>
              </View>
              <View style={styles.earningsDivider} />
              <View style={styles.earningsRow}>
                <Text style={styles.earningsTotalLabel}>
                  After platform fee
                </Text>
                <Text style={styles.earningsTotalValue}>
                  £{yourEarnings.toFixed(2)}
                </Text>
              </View>
              {bidAmount * platformFeeRate < 0.5 && (
                <Text style={styles.hint}>
                  The minimum fee is 50p, capped at your bid.
                </Text>
              )}
            </View>
          )}

          {/* Common fields: proposal, duration, start date */}
          <View style={styles.formCard}>
            <Text style={styles.sectionLabel}>Your proposal</Text>
            <Text style={{ color: me.ink2, lineHeight: 20, marginBottom: 12 }}>
              Tell the homeowner what you’ll do, what’s included and when you
              can finish.
            </Text>
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Proposal Description *</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                value={description}
                onChangeText={(v) => {
                  setDescription(v);
                  setFormError(null);
                }}
                placeholder='Describe your approach, materials and any exclusions.'
                placeholderTextColor={me.ink3}
                multiline
                numberOfLines={6}
                textAlignVertical='top'
                maxLength={MAX_DESC}
                accessibilityLabel='Proposal description'
              />
              <View style={styles.charCountRow}>
                <Text
                  style={[styles.charCount, descShort && styles.charCountError]}
                >
                  {characters}/{MAX_DESC}
                  {characters < MIN_DESC
                    ? ` (min ${MIN_DESC})`
                    : ' · Minimum met'}
                </Text>
              </View>
            </View>
            <View style={styles.row}>
              <View style={[styles.fieldGroup, styles.timingField]}>
                <Text style={styles.label}>Duration (days) *</Text>
                <TextInput
                  style={styles.input}
                  value={estimatedDuration}
                  onChangeText={(v) => {
                    setEstimatedDuration(v);
                    setFormError(null);
                  }}
                  placeholder='e.g. 3'
                  placeholderTextColor={me.ink3}
                  keyboardType='number-pad'
                  accessibilityLabel='Estimated duration in days'
                />
              </View>
              <View style={[styles.fieldGroup, styles.timingField]}>
                <Text style={styles.label}>Start Date *</Text>
                <DatePicker
                  label='Start date'
                  hideLabel
                  value={proposedStartDate}
                  onChange={(v) => {
                    setProposedStartDate(v);
                    setFormError(null);
                  }}
                  minimumDate={new Date()}
                />
              </View>
            </View>
          </View>

          <View style={styles.formCard}>
            <Text style={styles.label}>
              For work completed the same day, enter 1 day.
            </Text>
          </View>
          {/* Terms (detailed mode) */}
          {mode === 'detailed' && (
            <View style={styles.formCard}>
              <Text style={styles.sectionLabel}>Terms (optional)</Text>
              <TextInput
                style={[styles.input, { minHeight: 80 }]}
                value={terms}
                onChangeText={setTerms}
                maxLength={2000}
                placeholder='Any terms, warranty info, or conditions...'
                placeholderTextColor={me.ink3}
                multiline
                numberOfLines={3}
                textAlignVertical='top'
                accessibilityLabel='Terms and conditions'
              />
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      <View
        style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16) }]}
      >
        {formError && (
          <Text accessibilityRole='alert' style={styles.errorText}>
            {formError}
          </Text>
        )}
        {!atBidLimit && !formError && (
          <Text accessibilityLiveRegion='polite' style={styles.footerHint}>
            {nextField ?? `Homeowner total · £${bidAmount.toFixed(2)}`}
          </Text>
        )}
        <TouchableOpacity
          style={[
            styles.submitButton,
            (!isValid || submitting || atBidLimit) &&
              styles.submitButtonDisabled,
          ]}
          onPress={handleSubmit}
          disabled={!isValid || submitting || atBidLimit}
          accessibilityRole='button'
          accessibilityLabel='Submit bid'
          accessibilityState={{
            disabled: !isValid || submitting || atBidLimit,
          }}
        >
          <Ionicons name='send-outline' size={18} color={me.onBrand} />
          <Text style={styles.submitButtonText}>
            {submitting
              ? 'Submitting...'
              : existingBidId
                ? 'Update bid'
                : mode === 'quick'
                  ? 'Submit Bid'
                  : 'Submit Quote'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

export default BidSubmissionScreen;
