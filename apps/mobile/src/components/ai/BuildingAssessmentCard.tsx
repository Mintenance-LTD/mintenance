import { PhotoAnalysisNotice } from './PhotoAnalysisNotice';
import React, { useState, useRef } from 'react';
import {
  Text,
  View,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import {
  assessJobPhotos,
  photoCheckError,
  type AnalysisResult,
} from '../../screens/ai/analyzeWithMintAI';
import {
  VisibleEvidenceCard,
  isObservationResult,
  type ObservationResult,
} from './VisibleEvidenceCard';
import { ReportObservation } from './ReportObservation';
import { me } from '../../design-system/mint-editorial';
type Result = AnalysisResult | ObservationResult;
export function BuildingAssessmentCard({
  images,
  description,
  initialResult,
}: {
  images: string[];
  initialResult?: Result;
  description: string;
}) {
  const [result, setResult] = useState<Result | undefined>(initialResult);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const lock = useRef(false);
  const run = async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setFailed('');
    try {
      setResult(await assessJobPhotos(images, description));
    } catch (error) {
      setFailed(photoCheckError(error));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <View style={s.box}>
      <Text style={s.title}>Photo check</Text>
      {result ? (
        <PhotoFindings result={result} />
      ) : (
        <>
          <Text accessibilityLiveRegion='polite' style={s.copy}>
            {failed
              ? `${failed} You can still post without a check.`
              : 'Optional. Check what is visible before you post. You can still describe the job yourself.'}
          </Text>
          {!busy && (
            <PhotoAnalysisNotice
              source='job'
              includeDescription={!!description.trim()}
              action={failed ? 'Retry photo check' : 'Send for analysis'}
            />
          )}
          <TouchableOpacity
            accessibilityRole='button'
            disabled={busy}
            style={s.button}
            onPress={run}
          >
            {busy && <ActivityIndicator color={me.brand2} />}
            <Text style={s.action}>
              {busy
                ? 'Checking photos…'
                : failed
                  ? 'Retry photo check'
                  : 'Send for analysis'}
            </Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}
export function PhotoFindings({ result }: { result: Result }) {
  return (
    <View style={{ gap: 10 }}>
      {isObservationResult(result) ? (
        <VisibleEvidenceCard assessment={result} />
      ) : (
        <>
          {result.urgent && (
            <Text accessibilityRole='alert' style={s.title}>
              Keep away and get urgent professional help. In immediate danger,
              move to safety and call 999 in the UK.
            </Text>
          )}
          {result.warnings?.map((warning, i) => (
            <Text key={i} accessibilityRole='alert' style={s.title}>
              Safety concern · {warning}
            </Text>
          ))}
          {result.needsOnsiteInspection ? (
            <>
              <Text style={s.title}>An on-site inspection is needed</Text>
              <Text style={s.copy}>
                {result.onsiteInspectionReason ||
                  'These photos cannot establish the cause or repair cost.'}
              </Text>
            </>
          ) : (
            <>
              <Text style={s.title}>{result.damageType}</Text>
              {!!result.severity && (
                <Text style={s.copy}>
                  Reported severity · {result.severity}
                </Text>
              )}
              {!!result.ricsConditionRating && (
                <Text style={s.copy}>
                  Condition rating · {result.ricsConditionRating}
                </Text>
              )}
              {!!result.probableCause && (
                <Text style={s.copy}>
                  Possible cause · {result.probableCause}
                </Text>
              )}
              {result.estimatedCostMin != null &&
                result.estimatedCostMax != null && (
                  <Text style={s.copy}>
                    Indicative cost · £
                    {result.estimatedCostMin.toLocaleString('en-GB')}–£
                    {result.estimatedCostMax.toLocaleString('en-GB')}
                  </Text>
                )}
            </>
          )}
          {result.recommendedActions.map((action, i) => (
            <Text key={i} style={s.copy}>
              {action}
            </Text>
          ))}
          <Text style={s.note}>
            A photo check cannot confirm safety or replace an inspection or
            contractor quote.
          </Text>
        </>
      )}
      {!!result.assessmentId && (
        <ReportObservation key={result.assessmentId} id={result.assessmentId} />
      )}
    </View>
  );
}
const s = StyleSheet.create({
  box: {
    backgroundColor: me.surface,
    borderRadius: 16,
    padding: 16,
    gap: 12,
    marginVertical: 12,
    borderWidth: 1,
    borderColor: me.line,
  },
  title: { color: me.ink, fontSize: 18, fontWeight: '700' },
  copy: { fontSize: 15, lineHeight: 22, color: me.ink },
  note: { color: me.ink2, lineHeight: 20 },
  action: { color: me.brand2, fontWeight: '700', fontSize: 15 },
  button: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    backgroundColor: me.brandSoft,
  },
});
