/**
 * ContractViewScreen — Mint Editorial polish per redesign-v2
 * homeowner-deck "Contract to sign" detail.
 *
 * Visual changes only — the signing flow itself is untouched:
 *   - Minimal top nav (back + PDF download + status pill).
 *   - Inline Mint Editorial header (eyebrow + serif "Contract"),
 *     rendered inside the scroll body so the chrome feels like part
 *     of the document.
 *   - Serif treatment on the contract amount (matching the rest of
 *     the editorial hero cards).
 *   - Paper background (`me.bg`) instead of the sunken `me.bg2`.
 *   - Draft-banner copy moves to `me.warnFg` tokens (legacy `#92400E`
 *     literal hex retired).
 *
 * Types + status helpers extracted to `./contract-view/contractViewModel.ts`
 * so the screen file stays under the 500-line MDC cap.
 *
 * Signing, PDF view, revision-request, and reject flows are preserved
 * byte-for-byte. They are legally and financially sensitive; changes
 * here are visual only.
 */
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Modal,
  StatusBar,
} from 'react-native';
import { SignatureCanvas } from '../../components/ui/SignatureCanvas';
import { CustomerConsent, emptyConsent } from './components/CustomerConsent';
import { CUSTOMER_TERMS_VERSION } from '@mintenance/shared';
import { CustomerCancellation } from './components/CustomerCancellation';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RouteProp } from '@react-navigation/native';
import { saveContractPdf } from '../../utils/saveContractPdf';
import { HapticService } from '../../utils/haptics';
import { useAuth } from '../../contexts/AuthContext';
import { mobileApiClient } from '../../utils/mobileApiClient';
import { JobCRUDService } from '../../services/JobCRUDService';
import { JobsStackParamList } from '../../navigation/types';
import { useJobReturn } from '../../navigation/useJobReturn';
import { goBackSafe, goToTab } from '../../navigation/hooks';
import { me } from '../../design-system/mint-editorial';
import { ContractSignatureSection } from './components/ContractSignatureSection';
import { ContractTermsView } from './components/ContractTermsView';
import { ContractRevisionRequest } from './components/ContractRevisionRequest';
import { ContractPartiesSection } from './components/ContractPartiesSection';
import { ContractTimeline } from './components/ContractTimeline';
import { ContractStartChoices } from './components/ContractStartChoices';
import { styles } from './contractViewStyles';
import {
  type Contract,
  type ContractParty,
  type QuoteLineItem,
  formatContractDate,
  getStatusColor,
  getStatusLabel,
  NON_SIGNABLE_STATUSES,
} from './contract-view/contractViewModel';

type ScreenRouteProp = RouteProp<JobsStackParamList, 'ContractView'>;
type ScreenNavigationProp = NativeStackNavigationProp<
  JobsStackParamList,
  'ContractView'
>;

interface Props {
  route: ScreenRouteProp;
  navigation: ScreenNavigationProp;
}

export const ContractViewScreen: React.FC<Props> = ({ route, navigation }) => {
  const { jobId, contractId } = route.params;
  const isPreview = !!contractId;
  const back = useJobReturn(navigation, route.params.returnToTab, () => {
    if (isPreview) {
      goToTab(navigation, 'ProfileTab', { screen: 'Documents' });
    } else {
      goBackSafe(navigation, 'JobsList');
    }
  });
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const [contract, setContract] = useState<Contract | null>(null);
  const [quoteItems, setQuoteItems] = useState<QuoteLineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [quoteLoading, setQuoteLoading] = useState(true);
  const [signing, setSigning] = useState(false);
  const [consent, setConsent] = useState(emptyConsent);
  const [savingPdf, setSavingPdf] = useState(false);
  const [pdfFailed, setPdfFailed] = useState(false);
  const pdfBusy = useRef(false);
  const [rejecting, setRejecting] = useState(false);
  const [showRejectInput, setShowRejectInput] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  // 2026-05-27 audit-P0-4: gates the signature-capture modal that
  // replaces the legacy tap-to-confirm Alert.
  const [showSignatureModal, setShowSignatureModal] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const userRole = user?.role as 'homeowner' | 'contractor' | undefined;

  const fetchContract = useCallback(async () => {
    try {
      setLoading(true);
      setPdfFailed(false);
      setQuoteLoading(true);
      setQuoteItems([]);
      setError(null);
      const row = await JobCRUDService.getContractByJobId(jobId, contractId);
      if (row) {
        const c = row.contractor as ContractParty | undefined;
        const h = row.homeowner as ContractParty | undefined;
        setContract({
          id: row.id as string,
          job_id: row.job_id as string,
          contractor_id: row.contractor_id as string,
          homeowner_id: row.homeowner_id as string,
          status: row.status as string,
          title: row.title as string | null,
          description: row.description as string | null,
          amount: row.amount as number,
          start_date: row.start_date as string | null,
          end_date: row.end_date as string | null,
          contractor_signed_at: row.contractor_signed_at as string | null,
          homeowner_signed_at: row.homeowner_signed_at as string | null,
          terms: (row.terms as Record<string, unknown>) || {},
          created_at: row.created_at as string,
          updated_at: row.updated_at as string,
          review_token: row.review_token as string,
          cancellation_deadline: row.cancellation_deadline as string | null,
          contractorName:
            c?.company_name ||
            [c?.first_name, c?.last_name].filter(Boolean).join(' ') ||
            'Contractor',
          homeownerName:
            [h?.first_name, h?.last_name].filter(Boolean).join(' ') ||
            'Homeowner',
        });
        setLoading(false);
        setConsent(emptyConsent);
        // Fetch linked quote line items
        const qid = row.quote_id as string | null;
        if (qid) {
          const { supabase } = await import('../../config/supabase');
          const { data: q, error: quoteError } = await supabase
            .from('contractor_quotes')
            .select('line_items')
            .eq('id', qid)
            .single();
          if (quoteError) throw quoteError;
          if (q?.line_items) setQuoteItems(q.line_items as QuoteLineItem[]);
        } else if (!contractId) {
          // Try by job_id + contractor_id
          const { supabase } = await import('../../config/supabase');
          const { data: q, error: quoteError } = await supabase
            .from('contractor_quotes')
            .select('line_items')
            .eq('job_id', jobId)
            .eq('contractor_id', row.contractor_id as string)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (quoteError) throw quoteError;
          if (q?.line_items) setQuoteItems(q.line_items as QuoteLineItem[]);
        }
      } else {
        setContract(null);
      }
    } catch {
      setError('Failed to load contract');
    } finally {
      setLoading(false);
      setQuoteLoading(false);
    }
  }, [jobId, contractId]);

  useEffect(() => {
    fetchContract();
  }, [fetchContract]);

  // 2026-05-27 audit-P0-4: launches the in-app SignatureCanvas modal.
  // The legacy Alert "do you agree" confirmation is replaced with a
  // real e-signature capture; what gets POSTed is the SVG produced by
  // the canvas. handleSubmitSignature does the actual API call.
  const handleSign = useCallback(() => {
    if (!contract) return;
    if (!consent.termsAccepted) {
      Alert.alert(
        'Review the terms',
        'Please read and accept the customer terms before signing.'
      );
      return;
    }
    setShowSignatureModal(true);
  }, [contract, consent.termsAccepted]);

  const handleSubmitSignature = useCallback(
    async (signatureSvg: string) => {
      if (!contract) return;
      setSigning(true);
      try {
        // /api/contracts/[id]/accept returns the updated contract with
        // the new status. When both parties have signed, the status
        // flips to 'accepted' and escrow funding becomes the next
        // required step. The optional signature payload is captured
        // immutably in contract_signatures (audit table).
        const result = await mobileApiClient.post<{
          contract?: { status?: string };
        }>(`/api/contracts/${contract.id}/accept`, {
          signatureImage: signatureSvg,
          signatureFormat: 'svg',
          platform: 'mobile',
          legalConsent: {
            ...consent,
            termsVersion: CUSTOMER_TERMS_VERSION,
            expectedUpdatedAt: contract.updated_at,
            expectedReviewToken: contract.review_token,
          },
        });
        HapticService.success();
        setShowSignatureModal(false);

        const newStatus = result?.contract?.status;
        // 2026-05-26 audit-51 P1: when the homeowner is the signature
        // that flips status to 'accepted', the next step is funding
        // escrow. Offer a direct path to JobPayment from the success
        // alert; "Later" still leaves them where they are.
        if (newStatus === 'accepted' && user?.role === 'homeowner') {
          Alert.alert(
            'Contract signed',
            'Review payment, the agreed start date and your cancellation choices before work starts.',
            [
              { text: 'Later', onPress: () => void fetchContract() },
              {
                text: 'Pay now',
                style: 'default',
                onPress: () => {
                  const contractorName =
                    contract.contractorName?.trim() || 'Contractor';
                  navigation.navigate('JobPayment', {
                    jobId: contract.job_id,
                    amount: contract.amount,
                    contractorId: contract.contractor_id,
                    contractorName,
                  });
                },
              },
            ]
          );
        } else {
          Alert.alert('Signed', 'Contract signed successfully.');
          await fetchContract();
        }
      } catch {
        HapticService.error();
        Alert.alert('Error', 'Failed to sign contract. Please try again.');
      } finally {
        setSigning(false);
      }
    },
    [contract, consent, fetchContract, navigation, user?.role]
  );

  const legacyReview =
    !isPreview &&
    user?.role === 'homeowner' &&
    contract?.status === 'accepted' &&
    !contract.cancellation_deadline;
  async function reviewLegacy() {
    if (!contract || !consent.termsAccepted || signing) return;
    setSigning(true);
    try {
      await mobileApiClient.post(`/api/contracts/${contract.id}/consent`, {
        legalConsent: {
          ...consent,
          termsVersion: CUSTOMER_TERMS_VERSION,
          expectedUpdatedAt: contract.updated_at,
          expectedReviewToken: contract.review_token,
        },
      });
      await fetchContract();
      Alert.alert(
        'Choices recorded',
        'Your cancellation information has been saved.'
      );
    } catch (e) {
      Alert.alert(
        'Could not save',
        e instanceof Error ? e.message : 'Refresh the agreement and try again.'
      );
    } finally {
      setSigning(false);
    }
  }
  const handleViewPdf = useCallback(async () => {
    if (!contract || pdfBusy.current) return;
    pdfBusy.current = true;
    setPdfFailed(false);
    setSavingPdf(true);
    try {
      const result = await saveContractPdf(contract.id);
      if (result === 'saved')
        Alert.alert(
          'PDF saved',
          'The contract was saved to your selected folder.'
        );
    } catch {
      setPdfFailed(true);
    } finally {
      pdfBusy.current = false;
      setSavingPdf(false);
    }
  }, [contract]);

  const handleReject = useCallback(async () => {
    if (!contract) return;
    setRejecting(true);
    try {
      await mobileApiClient.post(`/api/contracts/${contract.id}/reject`, {
        reason: rejectReason.trim(),
      });
      HapticService.success();
      Alert.alert(
        'Changes requested',
        'The contractor has been notified of your requested changes.'
      );
      setShowRejectInput(false);
      setRejectReason('');
      await fetchContract();
    } catch {
      HapticService.error();
      Alert.alert('Error', 'Failed to request changes. Please try again.');
    } finally {
      setRejecting(false);
    }
  }, [contract, rejectReason, fetchContract]);

  const handleCancelReject = useCallback(() => {
    setShowRejectInput(false);
    setRejectReason('');
  }, []);

  const canSign =
    !isPreview &&
    contract &&
    !NON_SIGNABLE_STATUSES.includes(contract.status) &&
    ((userRole === 'contractor' && !contract.contractor_signed_at) ||
      (userRole === 'homeowner' && !contract.homeowner_signed_at));
  const canReject =
    !isPreview &&
    contract !== null &&
    contract.status === 'pending_homeowner' &&
    userRole === 'homeowner';
  const showPrepareButton =
    !isPreview && contract?.status === 'draft' && userRole === 'contractor';
  const showSignButton =
    canSign && !quoteLoading && contract?.status !== 'draft';

  if (loading) {
    return (
      <View style={[styles.centered, { paddingTop: insets.top }]}>
        <ActivityIndicator size='large' color={me.brand} />
        <Text style={styles.loadingText}>Loading contract…</Text>
      </View>
    );
  }

  if (error || !contract) {
    return (
      <View style={[styles.centered, { paddingTop: insets.top }]}>
        <View style={styles.emptyIconWrap}>
          <Ionicons name='document-text-outline' size={32} color={me.ink3} />
        </View>
        <Text style={styles.emptyTitle}>{error || 'No contract found'}</Text>
        <Text style={styles.emptySubtitle}>
          {isPreview
            ? 'This agreement is unavailable. Return to Documents and try again.'
            : userRole === 'contractor'
              ? 'A contract will be created after a bid is accepted.'
              : 'The contractor will create a contract after accepting the bid.'}
        </Text>
        <TouchableOpacity style={styles.retryButton} onPress={back}>
          <Text style={styles.retryButtonText}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const hasBottomBar = showPrepareButton || showSignButton;
  const statusColor = getStatusColor(contract.status);

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <StatusBar barStyle='dark-content' backgroundColor={me.bg} />

      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={back}
          accessibilityRole='button'
          accessibilityLabel='Go back'
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name='arrow-back' size={20} color={me.ink} />
        </TouchableOpacity>
        <View style={styles.headerSpacer} />
        <TouchableOpacity
          style={styles.pdfButton}
          onPress={handleViewPdf}
          disabled={savingPdf}
          accessibilityState={{ busy: savingPdf, disabled: savingPdf }}
          accessibilityRole='button'
          accessibilityLabel={pdfFailed ? 'Retry PDF download' : 'Download PDF'}
        >
          {savingPdf ? (
            <ActivityIndicator size='small' color={me.ink} />
          ) : (
            <>
              <Ionicons name='download-outline' size={18} color={me.ink} />
              <Text style={{ color: me.ink, fontWeight: '600' }}>PDF</Text>
            </>
          )}
        </TouchableOpacity>
        <View
          style={[styles.statusBadge, { backgroundColor: statusColor + '20' }]}
        >
          <Text style={[styles.statusText, { color: statusColor }]}>
            {getStatusLabel(contract.status)}
          </Text>
        </View>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: hasBottomBar ? 120 : 40 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {quoteLoading && (
          <Text accessibilityLiveRegion='polite'>
            Loading contract line items…
          </Text>
        )}
        <View style={styles.screenHeader}>
          <Text style={styles.eyebrow}>
            Agreement #{contract.id.slice(0, 8).toUpperCase()}
          </Text>
          <Text style={styles.headline} accessibilityRole='header'>
            Contract
          </Text>
        </View>
        <View style={styles.amountCard}>
          <View style={styles.amountRow}>
            <View style={{ flexShrink: 1 }}>
              <Text style={styles.amountLabel}>Contract amount</Text>
              <Text style={styles.amountValue}>
                £
                {Number(contract.amount).toLocaleString('en-GB', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </Text>
            </View>
            <View style={styles.escrowBadge}>
              <Ionicons name='create-outline' size={14} color={me.brand} />
              <Text style={styles.escrowBadgeText}>
                {Number(!!contract.contractor_signed_at) +
                  Number(!!contract.homeowner_signed_at)}{' '}
                of 2 signatures
              </Text>
            </View>
          </View>
        </View>
        {pdfFailed && (
          <Text accessibilityLiveRegion='polite'>
            Could not download this PDF. Use the download button to retry.
          </Text>
        )}
        {isPreview && (
          <TouchableOpacity
            accessibilityRole='button'
            onPress={() => navigation.navigate('JobDetails', { jobId })}
          >
            <Text style={styles.retryButtonText}>View job</Text>
          </TouchableOpacity>
        )}

        {showPrepareButton && (
          <View style={styles.draftBanner}>
            <Ionicons name='alert-circle-outline' size={20} color={me.warnFg} />
            <View style={styles.draftBannerContent}>
              <Text style={styles.draftBannerTitle}>
                Contract needs preparation
              </Text>
              <Text style={styles.draftBannerText}>
                Fill in contract terms, dates, and business details before the
                homeowner can review and sign.
              </Text>
            </View>
          </View>
        )}

        <ContractPartiesSection
          contractorName={contract.contractorName}
          homeownerName={contract.homeownerName}
        />
        {(showSignButton || legacyReview) && (
          <CustomerConsent
            value={consent}
            onChange={setConsent}
            homeowner={userRole === 'homeowner'}
          />
        )}
        {legacyReview && (
          <View style={{ padding: 16 }}>
            <Text>
              This older agreement needs cancellation information before work
              starts. Recording your choices provides a fresh 14-day review
              period from today, without changing the original agreement date.
            </Text>
            <TouchableOpacity
              accessibilityRole='button'
              disabled={signing || !consent.termsAccepted}
              onPress={() => void reviewLegacy()}
              style={{ padding: 14 }}
            >
              <Text
                style={{
                  color: me.brand2,
                  fontWeight: '600',
                  paddingVertical: 14,
                }}
              >
                Record cancellation choices
              </Text>
            </TouchableOpacity>
          </View>
        )}
        <ContractStartChoices
          key={`${contract.id}:${contract.updated_at}:${user?.id}`}
          contract={contract}
          homeowner={
            !isPreview &&
            userRole === 'homeowner' &&
            user?.id === contract.homeowner_id
          }
          onSaved={() => {
            void fetchContract();
          }}
        />
        {!isPreview &&
          userRole === 'homeowner' &&
          contract.status !== 'draft' && (
            <CustomerCancellation key={contract.id} contractId={contract.id} />
          )}

        {quoteItems.length > 0 && (
          <View style={styles.scopeCard}>
            <View style={styles.scopeHeader}>
              <Ionicons name='list' size={16} color={me.brand} />
              <Text style={styles.scopeTitle}>Agreed scope</Text>
            </View>
            {quoteItems.map((item, idx) => (
              <View
                key={idx}
                style={[
                  styles.scopeItemRow,
                  idx < quoteItems.length - 1 && styles.scopeItemBorder,
                ]}
              >
                <View style={styles.scopeItemInfo}>
                  <Text style={styles.scopeItemDesc}>{item.description}</Text>
                  <Text style={styles.scopeItemQty}>
                    {item.quantity} × £{(item.unitPrice || 0).toFixed(2)}
                  </Text>
                </View>
                <Text style={styles.scopeItemTotal}>
                  £{(item.total || 0).toFixed(2)}
                </Text>
              </View>
            ))}
          </View>
        )}

        <ContractTermsView
          title={contract.title}
          description={contract.description}
          start_date={contract.start_date}
          end_date={contract.end_date}
          signed={
            !!(contract.homeowner_signed_at && contract.contractor_signed_at)
          }
          terms={contract.terms}
          formatDate={formatContractDate}
        />

        <ContractSignatureSection
          contract={contract}
          formatDate={formatContractDate}
        />

        <ContractTimeline
          createdAt={contract.created_at}
          contractorSignedAt={contract.contractor_signed_at}
          homeownerSignedAt={contract.homeowner_signed_at}
          status={contract.status}
        />

        <ContractRevisionRequest
          canReject={canReject}
          showRejectInput={showRejectInput}
          rejectReason={rejectReason}
          rejecting={rejecting}
          onShowRejectInput={() => setShowRejectInput(true)}
          onChangeReason={setRejectReason}
          onCancel={handleCancelReject}
          onSubmit={handleReject}
        />
      </ScrollView>

      {showPrepareButton && (
        <View
          style={[
            styles.bottomBar,
            { paddingBottom: Math.max(insets.bottom, 20) },
          ]}
        >
          <TouchableOpacity
            style={styles.signButton}
            onPress={() =>
              navigation.navigate('ContractPreparation', {
                jobId,
                jobTitle: contract.title || undefined,
              })
            }
            accessibilityRole='button'
            accessibilityLabel='Prepare contract'
          >
            <Ionicons name='document-text' size={20} color={me.onBrand} />
            <Text style={styles.signButtonText}>Prepare contract</Text>
          </TouchableOpacity>
        </View>
      )}

      {showSignButton && (
        <View
          style={[
            styles.bottomBar,
            { paddingBottom: Math.max(insets.bottom, 20) },
          ]}
        >
          <TouchableOpacity
            style={[styles.signButton, signing && styles.signButtonDisabled]}
            onPress={handleSign}
            disabled={signing}
            accessibilityRole='button'
            accessibilityLabel='Sign contract'
          >
            {signing ? (
              <ActivityIndicator color={me.onBrand} />
            ) : (
              <>
                <Ionicons name='create' size={20} color={me.onBrand} />
                <Text style={styles.signButtonText}>Sign contract</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}

      <Modal
        visible={showSignatureModal}
        animationType='slide'
        transparent
        onRequestClose={() => !signing && setShowSignatureModal(false)}
      >
        <View style={signatureModalStyles.backdrop}>
          <View style={signatureModalStyles.sheet}>
            <Text style={signatureModalStyles.heading}>Sign the contract</Text>
            <Text style={signatureModalStyles.subheading}>
              By signing below, you agree to the terms above. Your signature and
              the signing device are recorded as evidence — this cannot be
              undone.
            </Text>
            <SignatureCanvas
              onSign={handleSubmitSignature}
              onCancel={() => setShowSignatureModal(false)}
              submitting={signing}
              label='Draw your signature'
            />
          </View>
        </View>
      </Modal>
    </View>
  );
};

const signatureModalStyles = {
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end' as const,
  },
  sheet: {
    backgroundColor: me.bg,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    paddingBottom: 32,
    gap: 12,
  },
  heading: {
    fontSize: 20,
    fontWeight: '700' as const,
    color: me.ink,
  },
  subheading: {
    fontSize: 13,
    color: me.ink2,
    lineHeight: 18,
    marginBottom: 4,
  },
};

export default ContractViewScreen;
