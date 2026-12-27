'use client';

// Reads AI-prefill query params via useSearchParams — per-request.
export const dynamic = 'force-dynamic';

import { SessionRetry } from '@/components/auth/SessionRetry';
import { RestoreCheckedPhotos } from './_components/restore-checked-photos';
import { VisibleEvidenceCard } from '@/components/building-surveyor/VisibleEvidenceCard';
import React, { useState, useEffect } from 'react';
import { logger } from '@mintenance/shared';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { HomeownerPageWrapper } from '@/app/dashboard/components/HomeownerPageWrapper';
import { useJobDraft } from './hooks/useJobDraft';
import { useImageUpload } from './hooks/useImageUpload';
import { useBuildingAssessment } from './hooks/useBuildingAssessment';
import { usePhotoAssessmentTrigger } from './hooks/usePhotoAssessmentTrigger';
import { HireAgainBanner } from './components/HireAgainBanner';
import {
  validateJobForm,
  isFormValid,
  type JobFormData,
} from './utils/validation';
import { submitJob } from './utils/submitJob';
import { initialFormDataFromParams } from './utils/url-prefill';
import { useCSRF } from '@/lib/hooks/useCSRF';
import toast from 'react-hot-toast';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Info } from 'lucide-react';
import { VALIDATION } from './constants';
import { STEPS } from './_components/types';
import type { Property } from './_components/types';
import { ProgressBar } from './_components/progress-bar';
import { DetailsStep } from './_components/details-step';
import { PhotosStep } from './_components/photos-step';
import { BudgetStep } from './_components/budget-step';
import { ReviewStep } from './_components/review-step';
import { StepNavigation } from './_components/step-navigation';
import { useTenantJobSource } from './hooks/useTenantJobSource';
import { ReportPhotoPicker } from './_components/report-photo-picker';

export default function CreateJobPage2025() {
  const searchParams = useSearchParams();
  const account = useCurrentUser();
  if (!account.loading && !account.user && account.error)
    return <SessionRetry retry={account.refresh} />;
  return (
    <CreateJobForm
      key={`${account.user?.id ?? ''}:${searchParams?.get('tenant_report_id') ?? ''}`}
      account={account}
    />
  );
}

function CreateJobForm({
  account,
}: {
  account: ReturnType<typeof useCurrentUser>;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading: loadingUser } = account;
  const { csrfToken } = useCSRF();
  const [currentStep, setCurrentStep] = useState(1);
  const reportId = searchParams?.get('tenant_report_id') || undefined;
  const { source, retry: retryReport } = useTenantJobSource(reportId, user?.id);
  const sourceForm = source && 'form' in source ? source.form : undefined;

  // URL query params can seed title / category / urgency / budget when
  // the user navigates in from a deep-link (e.g. a property's "Request
  // service" CTA or a notification). The initial seed + soft-navigation
  // patch helpers live in utils/url-prefill.ts to keep this file under
  // the MDC line cap.
  //
  // The /api/ai/job-draft round-trip that previously powered the Mint
  // AI compose dock (removed 2026-05-21 — user explicitly didn't want
  // an AI chat surface) is still wired server-side in case a future
  // natural-language entry point wants to reuse it, but no UI posts
  // to it today.
  const [formData, setFormData] = useState<JobFormData>(() =>
    initialFormDataFromParams(searchParams)
  );

  const draft = useJobDraft(
    reportId && !sourceForm ? undefined : user?.id,
    reportId
      ? new URLSearchParams({ tenant_report_id: reportId }).toString()
      : searchParams?.toString() || '',
    formData,
    setFormData,
    sourceForm
  );
  const [properties, setProperties] = useState<Property[]>([]);
  // Start loading=true so the first render shows "Loading…" instead of flashing
  // "No properties found" before the /api/properties fetch resolves (the
  // useEffect that hits the API only fires once the user context is known).
  const [loadingProperties, setLoadingProperties] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [validationErrors, setValidationErrors] = useState<
    Record<string, string>
  >({});
  const [preferredDate, setPreferredDate] = useState('');

  const imageUpload = useImageUpload({
    maxImages: 10,
    onError: (error) => toast.error(error),
  });

  const buildingAssessment = useBuildingAssessment();

  // The account-scoped draft hook also handles URL context changes.

  useEffect(() => {
    if (user && user.role === 'homeowner') {
      setLoadingProperties(true);
      const propertiesUrl = searchParams?.get('tenant_report_id')
        ? '/api/properties'
        : '/api/properties?includeShared=create_job';
      fetch(propertiesUrl, { credentials: 'include' })
        .then(async (res) => {
          if (!res.ok) {
            // 2026-05-23: surface 4xx / 5xx instead of silently
            // swallowing — "No properties found" was masking real
            // failures (auth, rate limit, RLS).
            const body = await res.text().catch(() => '');
            const err = new Error(
              `Properties fetch failed: ${res.status} ${res.statusText}${
                body ? ` — ${body.slice(0, 200)}` : ''
              }`
            );
            logger.error('Failed to load properties for job creation', err, {
              service: 'app',
              status: res.status,
            });
            toast.error(
              res.status === 429
                ? 'Too many requests — wait a moment then refresh.'
                : res.status === 401 || res.status === 403
                  ? 'Session expired — please sign in again.'
                  : 'Could not load your properties. Please refresh.'
            );
            throw err;
          }
          return res.json();
        })
        .then((data) => {
          if (data.properties) {
            setProperties(data.properties);
            const urlPropertyId = searchParams?.get('property_id');
            if (urlPropertyId && data.properties.length > 0) {
              const selectedProperty = data.properties.find(
                (p: Property) => p.id === urlPropertyId
              );
              if (selectedProperty) {
                setFormData((prev) =>
                  prev.property_id && prev.property_id !== urlPropertyId
                    ? prev
                    : {
                        ...prev,
                        property_id: urlPropertyId,
                        location: selectedProperty.address || prev.location,
                      }
                );
              }
            }
          }
        })
        .catch((err) => {
          logger.error('Properties fetch threw', err, { service: 'app' });
        })
        .finally(() => setLoadingProperties(false));
    }
  }, [user, searchParams]);

  useEffect(() => {
    if (!loadingUser && (!user || user.role !== 'homeowner')) {
      router.push('/login');
    }
  }, [user, loadingUser, router]);

  const selectedProperty = properties.find(
    (p) => p.id === formData.property_id
  );
  const sharedProperty =
    selectedProperty?._role === 'admin' || selectedProperty?._role === 'manager'
      ? selectedProperty
      : undefined;
  usePhotoAssessmentTrigger({
    images: imageUpload.assessmentImages,
    isAssessing: buildingAssessment.isAssessing,
    location: formData.location || selectedProperty?.address || undefined,
    propertyType: selectedProperty?.property_type || undefined,
    assess: buildingAssessment.assessBuilding,
  });
  // Never submit an old response for photos that have since changed.
  const currentPhotos =
    imageUpload.assessmentImages.length > 0 &&
    buildingAssessment.assessedKey ===
      JSON.stringify(imageUpload.assessmentImages);
  const currentAssessment = currentPhotos
    ? buildingAssessment.assessment
    : null;
  const currentObservation = currentPhotos
    ? buildingAssessment.observation
    : null;

  const checkedId =
    currentAssessment?.assessmentId ?? currentObservation?.assessmentId;
  const { saveCheckId } = draft;
  useEffect(() => {
    if (typeof checkedId === 'string') saveCheckId(checkedId);
    else if (imageUpload.imagePreviews.length && !currentPhotos)
      saveCheckId(undefined);
  }, [checkedId, imageUpload.imagePreviews, currentPhotos, saveCheckId]);

  const handleSubmit = async () => {
    if (reportId && (!sourceForm || !draft.ready)) return;
    const submissionForm = sharedProperty
      ? { ...formData, who_pays: undefined, payer_email: undefined }
      : sourceForm
        ? {
            ...formData,
            property_id: sourceForm.property_id,
            location: sourceForm.location,
            is_rental_property: true,
          }
        : formData;
    const errors = validateJobForm(
      submissionForm,
      imageUpload.uploadedImages,
      imageUpload.imagePreviews.length
    );
    if (!isFormValid(errors)) {
      setValidationErrors(errors);
      const errorMessages = Object.entries(errors).map(
        ([field, message]) => `${field}: ${message}`
      );
      logger.error('Validation failed:', errorMessages);
      toast.error(errorMessages[0] || 'Please fix validation errors');
      return;
    }

    setIsSubmitting(true);
    try {
      let imageUrls = imageUpload.uploadedImages;
      if (imageUpload.imagePreviews.length > 0 && imageUrls.length === 0) {
        logger.info('[Submit] Need to upload images', {
          csrfTokenAvailable: !!csrfToken,
        });
        if (!csrfToken) {
          toast.error('Security token not available. Please refresh the page.');
          setIsSubmitting(false);
          return;
        }

        try {
          logger.info('[Submit] Calling uploadImages with token');
          imageUrls = await imageUpload.uploadImages(csrfToken);
          logger.info('[Submit] Upload completed', {
            urlCount: imageUrls.length,
          });
        } catch (uploadError) {
          // AUDIT_PUNCH_LIST P1 #12 (A-P1-2) — was silently swallowing
          // upload failures and posting the job photo-less, which
          // surprised homeowners (especially on damage assessments
          // where the photos are the whole point). Now fails closed:
          // surface the failure, abort the submit, and let the user
          // retry or explicitly remove the photos first.
          logger.error('[Submit] Image upload failed', uploadError);
          toast.error(
            'Photo upload failed. Your details are still here. Please retry or select another photo.'
          );
          setIsSubmitting(false);
          return;
        }
      }

      const result = await submitJob({
        submissionId: draft.submissionId(),
        tenantReportId: reportId,
        formData: submissionForm,
        photoUrls: imageUrls,
        csrfToken: csrfToken || '',
        aiAssessmentId: typeof checkedId === 'string' ? checkedId : undefined,
        // 2026-05-12 fix: preferredDate was collected by BudgetStep
        // but never persisted. Now flows into `requirements.preferred_start_date`
        // (see submitJob.ts) so the value at least survives until a
        // dedicated DB column ships.
        preferredDate: preferredDate || undefined,
        // 2026-05-13 (Hire-Again loop closure): pass through the
        // `preferredContractor` query param so the server fires a
        // direct invite notification to that contractor.
        preferredContractorId:
          searchParams?.get('preferredContractor') ?? undefined,
      });

      if (!result.success || !result.jobId) {
        throw new Error(result.error || 'Failed to post job');
      }

      draft.complete();
      toast.success(
        result.dispatchStatus === 'pending'
          ? 'Job posted. Contractor invitations are pending.'
          : 'Job posted successfully!'
      );
      router.push(
        sharedProperty
          ? `/properties/${sharedProperty.id}`
          : `/jobs/${result.jobId}`
      );
    } catch (error) {
      logger.error('Error submitting job:', error);
      const errorMessage = (error as Error).message || 'Failed to post job';

      if (
        errorMessage.toLowerCase().includes('phone verification required') ||
        errorMessage.toLowerCase().includes('verify your phone')
      ) {
        toast.error('Phone verification required to post jobs');
        toast.custom(() => (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '12px 16px',
              borderRadius: 'var(--me-radius-card)',
              background: 'var(--me-surface)',
              border: '1px solid var(--me-line)',
              boxShadow: 'var(--me-shadow-pop)',
              color: 'var(--me-ink)',
              fontSize: 14,
            }}
          >
            <Info className='w-5 h-5' style={{ color: 'var(--me-brand)' }} />
            <span>Redirecting to settings for verification…</span>
          </div>
        ));
        setTimeout(() => {
          router.push('/settings?tab=verification');
        }, 2000);
      } else {
        toast.error(errorMessage);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    imageUpload.handleImageSelect(e);
  };

  if (loadingUser) {
    return (
      <div
        data-theme='mint-editorial'
        className='me-root'
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '60vh',
        }}
      >
        <div
          className='animate-spin'
          style={{
            width: 40,
            height: 40,
            borderRadius: 9999,
            border: '4px solid var(--me-brand-soft)',
            borderTopColor: 'var(--me-brand)',
          }}
        />
      </div>
    );
  }

  if (!user) return null;

  if (reportId && (!sourceForm || !draft.ready)) {
    return (
      <HomeownerPageWrapper>
        <div className='p-8' role='status'>
          {source && 'jobId' in source ? (
            <button
              className='underline'
              onClick={() => router.push(`/jobs/${source.jobId}`)}
            >
              View the job created from this report
            </button>
          ) : source && 'error' in source ? (
            <>
              {source.error}{' '}
              <button className='underline' onClick={retryReport}>
                Try again
              </button>
            </>
          ) : (
            'Loading the private tenant report…'
          )}
        </div>
      </HomeownerPageWrapper>
    );
  }

  const hasImages =
    imageUpload.imagePreviews.length > 0 ||
    imageUpload.uploadedImages.length > 0;
  // Threshold comes from VALIDATION so it cannot drift from the step's own hint
  // text again. It was hardcoded to 50 while details-step.tsx, constants.ts and
  // the server schema all used 20, so a 20-49 character description rendered the
  // green "Description is detailed enough" tick next to a Next button that
  // stayed disabled with no explanation of why.
  const canProceedStep1 = !!(
    selectedProperty &&
    formData.category &&
    formData.title &&
    formData.description &&
    formData.description.length >= VALIDATION.MIN_DESCRIPTION_LENGTH
  );
  // Photos are required on every job (2026-05-22).
  const canProceedStep2 = hasImages && !imageUpload.isUploading;
  const canProceedStep3 = !!formData.urgency;

  const canProceedNext =
    (currentStep === 1 && canProceedStep1) ||
    (currentStep === 2 && canProceedStep2) ||
    (currentStep === 3 && canProceedStep3);

  return (
    <ErrorBoundary componentName='CreateJobPage'>
      <HomeownerPageWrapper>
        {/* Direction A · Mint Editorial — the content subtree carries
            `data-theme` + `.me-root` so the `--me-*` tokens resolve
            regardless of the user's global theme cookie. `me-legacy-fit`
            palette-maps the still-legacy embedded components
            (HireAgainBanner, SmartJobAnalysis, BudgetRangeSelector). */}
        <div
          data-theme='mint-editorial'
          className='me-root me-legacy-fit'
          style={{ padding: '28px 32px' }}
        >
          <div style={{ maxWidth: 768, margin: '0 auto' }}>
            {reportId && (
              <p className='mb-4 rounded-lg bg-teal-50 p-3'>
                This report stays open until you submit the job.
              </p>
            )}
            {/* Hire-again banner — surfaces when the homeowner came
                in via the "Hire again" CTA on a completed job. */}
            <HireAgainBanner
              preferredContractorId={
                searchParams?.get('preferredContractor') ?? null
              }
            />
            {draft.restored && !hasImages && (
              <p role='status' className='mb-4 text-sm'>
                Saved job details restored.{' '}
                {draft.checkId
                  ? 'You can restore checked photos in the photos step.'
                  : 'Re-select your photos before submitting.'}
              </p>
            )}
            <ProgressBar currentStep={currentStep} steps={STEPS} />

            {/* Main Card */}
            <div
              className='card'
              style={{ padding: 28, marginBottom: 24 }}
              data-testid='job-create-form'
            >
              {currentStep === 1 && (
                <DetailsStep
                  formData={formData}
                  setFormData={setFormData}
                  properties={
                    sourceForm
                      ? properties.filter(
                          (property) => property.id === sourceForm.property_id
                        )
                      : properties
                  }
                  loadingProperties={loadingProperties}
                  ownerPays={!!sharedProperty}
                  validationErrors={validationErrors}
                  uploadedImageUrls={imageUpload.uploadedImages}
                  onNavigateToAddProperty={() => router.push('/properties/add')}
                />
              )}

              {currentStep === 2 && (
                <>
                  {source && 'photos' in source && (
                    <ReportPhotoPicker
                      photos={source.photos}
                      filenames={imageUpload.imagePreviews.map(
                        ({ file }) => file.name
                      )}
                      addFiles={imageUpload.addFiles}
                      reload={retryReport}
                    />
                  )}
                  {draft.ready && draft.checkId && !hasImages && (
                    <RestoreCheckedPhotos
                      key={draft.checkId}
                      id={draft.checkId}
                      addFiles={imageUpload.addFiles}
                    />
                  )}
                  <PhotosStep
                    imagePreviews={imageUpload.imagePreviews}
                    onFileChange={handleFileChange}
                    onRemoveImage={imageUpload.removeImage}
                    isAssessing={buildingAssessment.isAssessing}
                    assessment={currentAssessment}
                  />
                  {hasImages &&
                    !currentPhotos &&
                    !buildingAssessment.isAssessing && (
                      <div className='mt-5 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-950'>
                        <p>
                          Optional. Choose Check photos to share up to four photos with OpenAI for a visual check. Staging uses Vercel AI Gateway.
                          Remove faces, addresses and documents first. You can post without a check.
                        </p>
                        <button
                          type='button'
                          className='mt-2 min-h-11 rounded-lg bg-emerald-800 px-5 font-semibold text-white disabled:opacity-60'
                          disabled={imageUpload.isUploading}
                          onClick={() =>
                            void imageUpload.uploadForAssessment().catch(() => {
                              /* The upload hook shows the error. */
                            })
                          }
                        >
                          {imageUpload.isUploading
                            ? 'Uploading…'
                            : 'Check photos'}
                        </button>
                      </div>
                    )}
                  {currentObservation && (
                    <VisibleEvidenceCard
                      evidence={currentObservation.visualEvidence}
                    />
                  )}
                  {currentPhotos &&
                    buildingAssessment.assessmentError &&
                    !buildingAssessment.isAssessing && (
                      <div
                        className='mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950'
                        role='status'
                      >
                        <p className='font-semibold'>
                          We couldn’t complete the photo check
                        </p>
                        <p className='my-2'>
                          {buildingAssessment.assessmentError}
                        </p>
                        <p>
                          You can continue with your written description without
                          a photo check.
                        </p>
                        <button
                          className='mt-2 min-h-11 font-semibold underline'
                          type='button'
                          onClick={() =>
                            void buildingAssessment.assessBuilding(
                              imageUpload.assessmentImages,
                              {
                                location:
                                  formData.location ||
                                  selectedProperty?.address ||
                                  undefined,
                                propertyType:
                                  selectedProperty?.property_type || undefined,
                              }
                            )
                          }
                        >
                          Retry photo check
                        </button>
                      </div>
                    )}
                </>
              )}

              {currentStep === 3 && (
                <BudgetStep
                  formData={formData}
                  setFormData={setFormData}
                  hasImages={hasImages}
                  preferredDate={preferredDate}
                  setPreferredDate={setPreferredDate}
                  aiSuggestedBudget={currentAssessment?.estimatedCost || null}
                />
              )}

              {currentStep === 4 && (
                <ReviewStep
                  formData={formData}
                  selectedProperty={selectedProperty}
                  imagePreviews={imageUpload.imagePreviews}
                  assessment={currentAssessment}
                  onEditStep={setCurrentStep}
                />
              )}
            </div>

            <StepNavigation
              currentStep={currentStep}
              totalSteps={STEPS.length}
              canProceedNext={canProceedNext}
              isSubmitting={isSubmitting}
              onBack={() => setCurrentStep(currentStep - 1)}
              onNext={() => setCurrentStep(currentStep + 1)}
              onCancel={() => router.back()}
              onSubmit={handleSubmit}
            />
          </div>
        </div>
      </HomeownerPageWrapper>
    </ErrorBoundary>
  );
}
