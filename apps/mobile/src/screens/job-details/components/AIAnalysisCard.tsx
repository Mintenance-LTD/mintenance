/**
 * AIAnalysisCard (Building Assessment Card)
 *
 * Rich display of AI building assessment data matching the web
 * BuildingAssessmentDisplay. Falls back to simpler view when only
 * basic AIAnalysis fields are available.
 *
 * @filesize Target: <300 lines
 */
import {
  isAssessmentUnassessable,
  INSUFFICIENT_EVIDENCE_MESSAGE,
} from '@mintenance/shared';
import React, { useState } from 'react';
import {
  VisibleEvidenceCard,
  isObservationResult,
} from '../../../components/ai/VisibleEvidenceCard';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  TouchableOpacity,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '@mintenance/design-tokens';
import type { AIAnalysis } from '../../../services/AIAnalysisService';
import { me } from '../../../design-system/mint-editorial';
import {
  DamageSection,
  HomeownerSection,
  SafetySection,
  CostSection,
  InsuranceSection,
  RepairsSection,
  UrgencyFooter,
} from './AssessmentSections';
import {
  SurveyorSection,
  InspectionNeededSection,
  SceneSummarySection,
  FindingsList,
} from './SurveyorSections';

interface AssessmentData {
  damageAssessment?: {
    damageType: string;
    severity: string;
    confidence: number;
    description: string;
    detectedItems?: string[];
  };
  ricsConditionRating?: number;
  taxonomyClassId?: string;
  probableCause?: string;
  needsOnsiteInspection?: boolean;
  onsiteInspectionReason?: string;
  sceneSummary?: string;
  findings?: {
    element: string;
    damageType: string;
    severity: string;
    conditionRating?: number;
    description?: string;
    probableCause?: string;
    isPrimary?: boolean;
  }[];
  safetyHazards?: {
    hasCriticalHazards: boolean;
    overallSafetyScore: number;
    hazards: { type: string; description: string }[];
  };
  homeownerExplanation?: { whatIsIt: string; whatToDo: string };
  contractorAdvice?: {
    estimatedCost?: { min: number; recommended: number; max: number };
    estimatedTime?: string;
    materials?: {
      name: string;
      quantity: string;
      estimatedCost: number;
    }[];
    repairNeeded?: string[];
  };
  insuranceRisk?: {
    riskScore: number;
    premiumImpact: string;
    mitigationSuggestions?: string[];
  };
  urgency?: { urgency: string; recommendedActionTimeline: string };
}

interface BuildingAssessmentCardProps {
  isHomeowner?: boolean;
  aiAnalysis:
    | (AIAnalysis & {
        assessmentData?: Record<string, unknown>;
        source?: string;
      })
    | null;
  aiLoading: boolean;
  aiError?: string | null;
  onRetry?: () => void;
  /**
   * Walkthrough keyframes in index order. Findings carry a sourceFrameIndex
   * into this, letting each one show the frame it was read from. Omitted for
   * single-photo assessments.
   */
  frameUrls?: string[];
}

export const AIAnalysisCard: React.FC<BuildingAssessmentCardProps> = ({
  isHomeowner,
  aiAnalysis,
  aiLoading,
  aiError,
  onRetry,
  frameUrls,
}) => {
  const [expanded, setExpanded] = useState(true);

  if (isAssessmentUnassessable(aiAnalysis?.assessmentData))
    return (
      <View
        style={{
          backgroundColor: me.warnBg,
          padding: 16,
          borderRadius: 16,
          gap: 8,
        }}
      >
        <Text style={{ fontWeight: '700', fontSize: 16, color: me.warnFg }}>
          Photo assessment incomplete
        </Text>
        <Text
          accessibilityRole='alert'
          style={{ color: me.ink, lineHeight: 21 }}
        >
          {INSUFFICIENT_EVIDENCE_MESSAGE}
        </Text>
        <Text style={{ fontWeight: '600', color: me.ink, lineHeight: 20 }}>
          {isHomeowner
            ? 'Take a wide view and a close-up. Share the new photos with your contractor in Messages.'
            : 'Ask the homeowner for clearer photos in Messages before relying on this assessment.'}
        </Text>
      </View>
    );

  if (isObservationResult(aiAnalysis?.assessmentData))
    return <VisibleEvidenceCard assessment={aiAnalysis.assessmentData} />;

  if (aiLoading) {
    return (
      <View style={st.container}>
        <View style={st.header}>
          <Ionicons
            name='sparkles'
            size={20}
            color={colors.statusInProgress}
            accessible={false}
          />
          <Text style={st.title} accessibilityRole='header'>
            Building Assessment
          </Text>
        </View>
        <View style={st.loadingRow}>
          <ActivityIndicator
            size='small'
            color={me.ink}
            accessibilityLabel='Analyzing job photos'
          />
          <Text style={st.loadingText}>Analyzing job photos...</Text>
        </View>
      </View>
    );
  }

  if (!aiAnalysis) {
    if (!aiError) return null;
    return (
      <View style={st.container} accessibilityRole='alert'>
        <View style={st.header}>
          <Ionicons
            name='sparkles'
            size={20}
            color={colors.statusInProgress}
            accessible={false}
          />
          <Text style={st.title} accessibilityRole='header'>
            Building Assessment
          </Text>
        </View>
        <Text style={st.loadingText}>{aiError}</Text>
        {onRetry && (
          <TouchableOpacity
            onPress={onRetry}
            accessibilityRole='button'
            accessibilityLabel='Retry AI analysis'
          >
            <Text style={st.retryText}>Try again</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  const data = aiAnalysis.assessmentData as AssessmentData | undefined;
  const hasRichData = Boolean(data?.damageAssessment);
  if (
    (!data || Object.keys(data).length === 0) &&
    !aiAnalysis.suggestedTools?.length &&
    !aiAnalysis.estimatedComplexity &&
    !aiAnalysis.estimatedDuration &&
    !aiAnalysis.detectedItems?.length &&
    !aiAnalysis.safetyConcerns?.length &&
    !aiAnalysis.recommendedActions?.length
  ) {
    return (
      <View style={{ paddingVertical: 12 }}>
        <Text style={st.loadingText}>
          No assessment details available for this job.
        </Text>
      </View>
    );
  }
  const rawConf = data?.damageAssessment?.confidence ?? aiAnalysis.confidence;
  const confPct =
    typeof rawConf === 'number' && Number.isFinite(rawConf)
      ? Math.max(
          0,
          Math.min(100, Math.round(rawConf > 1 ? rawConf : rawConf * 100))
        )
      : null;

  if (!hasRichData)
    return <LegacyCard aiAnalysis={aiAnalysis} confPct={confPct} />;

  const a = data!;
  return (
    <View
      style={st.container}
      accessibilityLabel={`Building Assessment: ${confPct === null ? 'confidence unavailable' : `${confPct}% confidence`}`}
    >
      <TouchableOpacity
        style={st.header}
        onPress={() => setExpanded((v) => !v)}
        activeOpacity={0.7}
        accessibilityRole='button'
        accessibilityLabel={
          expanded ? 'Collapse assessment' : 'Expand assessment'
        }
      >
        <Ionicons
          name='sparkles'
          size={20}
          color={colors.statusInProgress}
          accessible={false}
        />
        <Text style={st.title} accessibilityRole='header'>
          Building Assessment
        </Text>
        <View style={st.badge}>
          <Text style={st.badgeText}>
            {confPct === null
              ? 'Confidence unavailable'
              : `${confPct}% confidence`}
          </Text>
        </View>
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={20}
          color={me.ink3}
        />
      </TouchableOpacity>

      {expanded && (
        <View style={st.body}>
          {a.needsOnsiteInspection && (
            <InspectionNeededSection reason={a.onsiteInspectionReason} />
          )}
          <SceneSummarySection summary={a.sceneSummary} />
          {a.damageAssessment && (
            <DamageSection
              damageType={a.damageAssessment.damageType}
              severity={a.damageAssessment.severity}
              description={a.damageAssessment.description}
              detectedItems={a.damageAssessment.detectedItems}
            />
          )}
          <SurveyorSection
            ricsConditionRating={a.ricsConditionRating}
            taxonomyClassId={a.taxonomyClassId}
            probableCause={a.probableCause}
          />
          <FindingsList findings={a.findings} frameUrls={frameUrls} />
          {a.homeownerExplanation && (
            <HomeownerSection
              whatIsIt={a.homeownerExplanation.whatIsIt}
              whatToDo={a.homeownerExplanation.whatToDo}
            />
          )}
          {a.safetyHazards?.hasCriticalHazards && (
            <SafetySection
              safetyScore={a.safetyHazards.overallSafetyScore}
              hazards={a.safetyHazards.hazards}
            />
          )}
          {a.contractorAdvice?.estimatedCost && (
            <CostSection
              min={a.contractorAdvice.estimatedCost.min}
              recommended={a.contractorAdvice.estimatedCost.recommended}
              max={a.contractorAdvice.estimatedCost.max}
              estimatedTime={a.contractorAdvice.estimatedTime}
              materials={a.contractorAdvice.materials}
            />
          )}
          {a.insuranceRisk && (
            <InsuranceSection
              riskScore={a.insuranceRisk.riskScore}
              premiumImpact={a.insuranceRisk.premiumImpact}
              mitigationSuggestions={a.insuranceRisk.mitigationSuggestions}
            />
          )}
          {(a.contractorAdvice?.repairNeeded?.length ?? 0) > 0 && (
            <RepairsSection repairs={a.contractorAdvice!.repairNeeded!} />
          )}
          {a.urgency && (
            <UrgencyFooter
              urgency={a.urgency.urgency}
              timeline={a.urgency.recommendedActionTimeline}
            />
          )}
        </View>
      )}
    </View>
  );
};

// --- Legacy fallback for basic AIAnalysis (no assessmentData) ---

function LegacyCard({
  aiAnalysis,
  confPct,
}: {
  aiAnalysis: AIAnalysis;
  confPct: number | null;
}) {
  return (
    <View
      style={st.container}
      accessibilityLabel={`AI Analysis: ${aiAnalysis.estimatedComplexity || 'Unknown'} complexity, ${confPct === null ? 'confidence unavailable' : `${confPct}% confidence`}`}
    >
      <View style={st.header}>
        <Ionicons
          name='sparkles'
          size={20}
          color='#8B5CF6'
          accessible={false}
        />
        <Text style={st.title} accessibilityRole='header'>
          AI Analysis
        </Text>
        <View style={st.badge}>
          <Text style={st.badgeText}>
            {confPct === null
              ? 'Confidence unavailable'
              : `${confPct}% confidence`}
          </Text>
        </View>
      </View>
      <View style={st.body}>
        <Text style={st.label}>Estimated Complexity</Text>
        <Text style={st.value}>
          {aiAnalysis.estimatedComplexity || 'Not available'}
        </Text>
        <Text style={st.label}>Estimated Duration</Text>
        <Text style={st.value}>
          {aiAnalysis.estimatedDuration || 'Not available'}
        </Text>
        {aiAnalysis.suggestedTools && aiAnalysis.suggestedTools.length > 0 && (
          <>
            <Text style={st.label}>Suggested Tools</Text>
            <View style={st.chipRow}>
              {aiAnalysis.suggestedTools.map((tool: string, i: number) => (
                <View key={i} style={st.chip}>
                  <Text style={st.chipText}>{tool}</Text>
                </View>
              ))}
            </View>
          </>
        )}
        {aiAnalysis.recommendedActions &&
          aiAnalysis.recommendedActions.length > 0 && (
            <>
              <Text style={st.label}>Recommended Actions</Text>
              {aiAnalysis.recommendedActions.map(
                (action: string, i: number) => (
                  <Text key={i} style={st.actionText}>
                    {action}
                  </Text>
                )
              )}
            </>
          )}
      </View>
    </View>
  );
}

// --- Styles ---

const st = StyleSheet.create({
  container: {
    backgroundColor: me.surface,
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    ...me.shadow.card,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  title: { fontSize: 18, fontWeight: '700', color: me.ink, flex: 1 },
  badge: {
    backgroundColor: '#8B5CF6',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  badgeText: { fontSize: 12, fontWeight: '600', color: me.onBrand },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 20,
    gap: 8,
  },
  loadingText: { fontSize: 15, color: me.ink2 },
  retryText: { marginTop: 12, fontSize: 15, color: me.ink, fontWeight: '600' },
  body: { marginTop: 4 },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: me.ink3,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginTop: 12,
  },
  value: { fontSize: 15, color: me.ink, fontWeight: '500', marginTop: 2 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  chip: {
    backgroundColor: me.bg2,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  chipText: { fontSize: 13, color: me.ink },
  actionText: { fontSize: 15, color: me.ink2, lineHeight: 20, marginTop: 2 },
});
