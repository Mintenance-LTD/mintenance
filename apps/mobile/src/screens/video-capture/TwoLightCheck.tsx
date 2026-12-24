import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView } from 'expo-camera';
import { getThumbnailAsync } from 'expo-video-thumbnails';
import {
  WallScanSelector,
  SCAN_MS,
  SAMPLE_MS,
} from '@mintenance/shared/wall-scan/wallScan';
import { me } from '../../design-system/mint-editorial';
import {
  centralSquare,
  sampleSurface,
  removeTemporary,
} from '../../services/walkthrough/sampleSurface';
import {
  assessFrame,
  GRID,
  selectFrame,
  type FrameRating,
} from '@mintenance/shared/wall-scan/frameSelection';
import {
  explanations,
  type Outcome,
} from '../../services/walkthrough/lightCheck';

type Frame = { uri: string; pixels: Uint8Array; crop?: FrameRating['crop'] };
function Button({
  title,
  action,
  disabled = false,
  secondary = false,
}: {
  title: string;
  action: () => void;
  disabled?: boolean;
  secondary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole='button'
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={action}
      style={[s.button, secondary && s.secondary, disabled && s.disabled]}
    >
      <Text style={[s.buttonText, secondary && s.text]}>{title}</Text>
    </Pressable>
  );
}

type ScanProps = {
  close: () => void;
  onAssess?: (uri: string) => void;
  startWithVideo?: boolean;
};

export function TwoLightCheck({
  close,
  onAssess,
  startWithVideo = false,
}: ScanProps) {
  const [scanning, setScanning] = useState(startWithVideo);
  const camera = useRef<CameraView>(null);
  const epoch = useRef(0);
  const lock = useRef(false);
  const owned = useRef(new Set<string>());
  const [foreground, setForeground] = useState(
    AppState.currentState === 'active'
  );
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [torch, setTorch] = useState(false);
  const [strongGuide, setStrongGuide] = useState(false);
  const [first, setFirst] = useState<Frame>();
  const [last, setLast] = useState<Frame>();
  const [result, setResult] = useState<Outcome>();
  const [error, setError] = useState('');
  const forget = useCallback(() => {
    epoch.current++;
    for (const uri of owned.current) removeTemporary(uri);
    owned.current.clear();
  }, []);
  const reset = useCallback(() => {
    forget();
    setScanning(false);
    setStrongGuide(false);
    setTorch(false);
    setError('');
    setFirst(undefined);
    setLast(undefined);
    setResult(undefined);
  }, [forget]);
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      setForeground(state === 'active');
      if (state !== 'active') {
        setReady(false);
        reset();
      }
    });
    return () => {
      listener.remove();
      forget();
    };
  }, [forget, reset]);
  async function capture() {
    if (lock.current || !foreground || !ready || !camera.current || result)
      return;
    lock.current = true;
    const id = epoch.current;
    setBusy(true);
    setError('');
    const temporary = new Set<string>();
    const candidates: (Frame & { rating: FrameRating })[] = [];
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt) {
          const settle = candidates.some((c) => c.rating.dark) ? 300 : 120;
          await new Promise<void>((done) => setTimeout(done, settle));
        }
        if (id !== epoch.current || !camera.current) return;
        try {
          const picture = await camera.current.takePictureAsync({
            quality: 0.88,
            shutterSound: false,
          });
          if (!picture) break;
          temporary.add(picture.uri);
          if (id !== epoch.current) return;
          const signal = await sampleSurface(
            picture.uri,
            centralSquare(picture.width, picture.height)
          );
          if (id !== epoch.current) return;
          const rating = assessFrame(signal.luma, first?.pixels);
          candidates.push({ uri: picture.uri, pixels: signal.luma, rating });
          if (
            attempt >= 1 &&
            candidates.some((c) => c.rating.usable && !c.rating.dark)
          )
            break;
        } catch {
          if (id !== epoch.current) return;
          break;
        }
      }
      if (!candidates.length) throw new Error('Capture unavailable');
      const choice = selectFrame(candidates.map((c) => c.rating));
      const frame = candidates[choice.index];
      if (!frame) {
        setError(
          candidates.every((c) => c.rating.problem === 'dark')
            ? 'The patch is too dark. Add soft light or try the phone light.'
            : 'The patch is washed out or unevenly lit. Move the lamp farther back and avoid reflections.'
        );
        return;
      }
      if (first) {
        const status = frame.rating.status;
        setResult(
          choice.conflict || !status
            ? 'uncertain'
            : status === 'changed'
              ? 'possibleShadow'
              : status === 'stable'
                ? 'persistent'
                : status
        );
        setLast({
          ...frame,
          crop: choice.conflict ? undefined : frame.rating.crop,
        });
        setReady(false);
      } else setFirst(frame);
      setTorch(false);
      owned.current.add(frame.uri);
      temporary.delete(frame.uri);
    } catch {
      if (id === epoch.current)
        setError('Could not read the photo. Hold steady and try again.');
    } finally {
      for (const uri of temporary) removeTemporary(uri);
      lock.current = false;
      setBusy(false);
    }
  }
  function retrySecond() {
    setStrongGuide(result === 'align');
    if (last) {
      removeTemporary(last.uri);
      owned.current.delete(last.uri);
    }
    setLast(undefined);
    setResult(undefined);
    setReady(false);
    setError('');
  }
  if (!foreground) return null;
  if (scanning)
    return (
      <WallScan
        onAssess={onAssess}
        exit={(frame) => {
          if (!frame && startWithVideo) return close();
          if (frame) {
            owned.current.add(frame.uri);
            setFirst(frame);
          }
          setReady(false);
          setScanning(false);
        }}
      />
    );
  const title = result
    ? 'Compare the views'
    : first
      ? 'Change the lighting'
      : 'Centre the dark mark';
  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.body}>
        <View style={s.row}>
          <Button title='Back' action={close} secondary />
          <Text style={s.step}>
            {result ? 'REVIEW' : first ? 'VIEW 2 OF 2' : 'VIEW 1 OF 2'}
          </Text>
        </View>
        <Text style={s.title}>{title}</Text>
        {!result && (
          <>
            {!first && (
              <Button
                title='Scan a wall with video'
                disabled={busy || !foreground}
                action={() => {
                  setTorch(false);
                  setReady(false);
                  setError('');
                  setScanning(true);
                }}
              />
            )}
            <Text style={s.text}>
              {first
                ? 'Line up two fixed details with the faded first photo. Keep the same zoom. Move the lamp or switch on the phone light.'
                : 'Keep the patch inside the circle. Include some surrounding texture or a fixed edge. Use enough light to see the wall.'}
            </Text>
            <View style={s.camera}>
              {foreground && (
                <CameraView
                  ref={camera}
                  style={StyleSheet.absoluteFill}
                  mode='picture'
                  facing='back'
                  enableTorch={torch}
                  onCameraReady={() => setReady(true)}
                  onMountError={() => {
                    setReady(false);
                    setTorch(false);
                    setError(
                      'Camera unavailable. Go back and reopen the check.'
                    );
                  }}
                />
              )}
              {first && (
                <Image
                  source={{ uri: first.uri }}
                  resizeMode='cover'
                  style={[
                    StyleSheet.absoluteFill,
                    { opacity: strongGuide ? 0.5 : 0.24 },
                  ]}
                  accessibilityLabel='First view alignment guide'
                />
              )}
              <View pointerEvents='none' style={s.ring} />
              {first && (
                <Pressable
                  accessibilityRole='button'
                  accessibilityLabel={
                    strongGuide
                      ? 'Fade alignment guide'
                      : 'Strengthen alignment guide'
                  }
                  onPress={() => setStrongGuide((v) => !v)}
                  style={s.guide}
                >
                  <Text style={s.note}>
                    {strongGuide ? 'Fade guide' : 'Stronger guide'}
                  </Text>
                </Pressable>
              )}
            </View>
            <Text style={s.note}>
              Hold still for up to three quick shots. Only the selected photo is
              kept for each view.
            </Text>
            <Button
              secondary
              title={torch ? 'Turn phone light off' : 'Turn phone light on'}
              disabled={busy || !ready}
              action={() => setTorch((v) => !v)}
            />
            {!!error && (
              <Text accessibilityLiveRegion='polite' style={s.text}>
                {error}
              </Text>
            )}
            <Button
              title={
                busy
                  ? 'Hold still…'
                  : first
                    ? 'Capture second view'
                    : 'Capture first view'
              }
              disabled={!ready || busy || !foreground}
              action={capture}
            />
          </>
        )}
        {result && first && last && (
          <>
            <View style={s.row}>
              {[first, last].map((frame, i) => (
                <View key={i} style={{ flex: 1 }}>
                  <View style={s.previewSquare}>
                    <Image
                      accessibilityLabel={i ? 'Second view' : 'First view'}
                      source={{ uri: frame.uri }}
                      style={StyleSheet.absoluteFill}
                      resizeMode='cover'
                    />
                    {last.crop && (
                      <View
                        style={[
                          s.cropBox,
                          {
                            top: `${(100 * last.crop.top) / GRID}%`,
                            left: `${(100 * last.crop.left) / GRID}%`,
                            width: `${(100 * last.crop.size) / GRID}%`,
                          },
                        ]}
                      />
                    )}
                  </View>
                  <Text style={s.note}>
                    {i ? 'Changed light' : 'First light'}
                  </Text>
                </View>
              ))}
            </View>
            <View accessibilityLiveRegion='polite' style={s.panel}>
              <Text style={s.head}>{explanations[result][0]}</Text>
              {last.crop && (
                <Text style={s.detail}>
                  This on-device visual check compares the outlined area in both
                  views. Check that it includes the spot you meant to scan.
                </Text>
              )}
              <Text style={s.detail}>{explanations[result][1]}</Text>
            </View>
            {onAssess && (
              <Button
                title='Preview first photo for analysis'
                action={() => {
                  if (owned.current.delete(first.uri)) onAssess(first.uri);
                }}
              />
            )}
            {result !== 'centre' && (
              <Button title='Retake second view' action={retrySecond} />
            )}
          </>
        )}
        {first && (
          <Button
            secondary
            title='Clear both and restart'
            disabled={busy}
            action={reset}
          />
        )}
        <Text style={s.note}>
          This experimental check compares lighting on your phone and cannot
          confirm damp or rule it out. Photos are cleared when you leave unless
          you send the first photo to Mint AI.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

type SavedFrame = Frame & { time: number };
function WallScan({
  exit,
  onAssess,
}: {
  exit: (frame?: Frame) => void;
  onAssess?: ScanProps['onAssess'];
}) {
  const camera = useRef<CameraView>(null);
  const active = useRef(true);
  const recording = useRef(false);
  const locked = useRef(false);
  const ticker = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const owned = useRef(new Set<string>());
  const [ready, setReady] = useState(false);
  const [stage, setStage] = useState<
    'idle' | 'record' | 'finish' | 'sample' | 'review'
  >('idle');
  const [frames, setFrames] = useState<SavedFrame[]>([]);
  const [message, setMessage] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const discard = useCallback((uri: string) => {
    if (owned.current.delete(uri)) removeTemporary(uri);
  }, []);
  const clear = useCallback(() => {
    for (const uri of owned.current) discard(uri);
  }, [discard]);
  const stop = useCallback(() => {
    clearInterval(ticker.current);
    if (!recording.current) return;
    recording.current = false;
    try {
      camera.current?.stopRecording();
    } catch {
      /* Native recording also has a hard limit. */
    }
  }, []);
  useEffect(() => {
    active.current = true;
    const cancel = () => {
      active.current = false;
      stop();
      clear();
    };
    const listener = AppState.addEventListener('change', (state) => {
      if (state !== 'active') cancel();
    });
    return () => {
      listener.remove();
      cancel();
    };
  }, [clear, stop]);
  function transfer(frame: Frame, receive: (frame: Frame) => void) {
    if (!active.current || !owned.current.delete(frame.uri)) return;
    active.current = false;
    clear();
    receive(frame);
  }
  async function start() {
    if (!active.current || locked.current || !ready || !camera.current) return;
    locked.current = true;
    recording.current = true;
    setMessage('');
    setElapsed(0);
    setStage('record');
    const began = Date.now();
    const timer = (ticker.current = setInterval(() => {
      if (active.current)
        setElapsed(Math.min(12, Math.floor((Date.now() - began) / 1000)));
    }, 500));
    let clip: string | undefined;
    try {
      const video = await camera.current.recordAsync({
        maxDuration: SCAN_MS / 1000,
      });
      clearInterval(timer);
      recording.current = false;
      clip = video?.uri;
      if (!active.current) return;
      if (!clip) throw Error('No recording');
      setStage('sample');
      setReady(false);
      const duration = Math.min(SCAN_MS, Date.now() - began);
      const selector = new WallScanSelector();
      const winners: SavedFrame[] = [];
      let decoded = 0;
      for (let time = 0; time < duration && active.current; time += SAMPLE_MS) {
        setMessage(
          'Checking view ' +
            (1 + time / SAMPLE_MS) +
            ' of ' +
            Math.ceil(duration / SAMPLE_MS)
        );
        let temp: string | undefined;
        try {
          const thumb = await getThumbnailAsync(clip, { time, quality: 0.9 });
          temp = thumb.uri;
          if (!active.current) return;
          const { luma } = await sampleSurface(
            temp,
            centralSquare(thumb.width, thumb.height)
          );
          if (!active.current) return;
          decoded++;
          const { index } = selector.push(luma, time);
          if (index >= 0) {
            const prior = winners[index];
            if (prior) discard(prior.uri);
            winners[index] = { uri: temp, pixels: luma, time };
            owned.current.add(temp);
            temp = undefined;
          }
        } catch {
          /* A missing timestamp should not drop other usable views. */
        } finally {
          if (temp) removeTemporary(temp);
        }
      }
      if (!active.current) return;
      if (!decoded) throw Error('No samples');
      setFrames(winners.sort((a, b) => a.time - b.time));
      setMessage(
        winners.length
          ? 'For a lighting check, pick a view with the mark in the centre and return to that spot. You can also send just one photo to Mint AI.'
          : 'No clear views. ' + selector.emptyAdvice()
      );
      setStage('review');
    } catch {
      clear();
      if (active.current) {
        setReady(false);
        setMessage(
          'Could not read this scan. Try again or use the photo check.'
        );
        setStage('review');
      }
    } finally {
      clearInterval(timer);
      recording.current = false;
      if (clip) removeTemporary(clip);
      locked.current = false;
    }
  }
  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.body}>
        <View style={s.row}>
          <Button
            secondary
            title='Back'
            action={() => {
              active.current = false;
              stop();
              clear();
              exit();
            }}
          />
          <Text style={s.step}>WALL SCAN</Text>
        </View>
        <Text style={s.title}>
          {stage === 'review'
            ? 'Review your scan'
            : stage === 'sample'
              ? 'Selecting clear views'
              : 'Scan slowly along the wall'}
        </Text>
        {stage !== 'review' && stage !== 'sample' && (
          <>
            <Text style={s.text}>
              Keep the phone level. Pause briefly over each mark and include an
              edge. The scan stops after 12 seconds.
            </Text>
            <View style={s.camera}>
              <CameraView
                ref={camera}
                mode='video'
                facing='back'
                videoQuality='720p'
                mute
                style={StyleSheet.absoluteFill}
                onCameraReady={() => setReady(true)}
                onMountError={() => {
                  setReady(false);
                  setMessage(
                    'Camera unavailable. Go back and reopen the scan.'
                  );
                }}
              />
              <View pointerEvents='none' style={s.ring} />
            </View>
            {stage === 'idle' ? (
              <Button title='Start scan' disabled={!ready} action={start} />
            ) : (
              <Button
                title={
                  stage === 'finish'
                    ? 'Finishing…'
                    : 'Stop scan · ' + elapsed + 's'
                }
                disabled={stage === 'finish'}
                action={() => {
                  setStage('finish');
                  stop();
                }}
              />
            )}
          </>
        )}
        {!!message && (
          <Text accessibilityLiveRegion='polite' style={s.text}>
            {message}
          </Text>
        )}
        {frames.map((frame) => (
          <View key={frame.uri} style={s.frame}>
            <Image
              source={{ uri: frame.uri }}
              accessibilityLabel='Selected wall view'
              style={s.thumbnail}
            />
            {onAssess && (
              <Button
                title='Preview this photo for analysis'
                action={() =>
                  transfer(frame, (selected) => onAssess(selected.uri))
                }
              />
            )}
            <Button
              secondary
              title={
                'Check lighting here · ' + (frame.time / 1000).toFixed(1) + 's'
              }
              action={() => transfer(frame, exit)}
            />
          </View>
        ))}
        {stage === 'review' && (
          <Button
            title='Clear and scan again'
            action={() => {
              clear();
              setFrames([]);
              setMessage('');
              setStage('idle');
            }}
          />
        )}
        <Text style={s.note}>
          Silent video stays on this phone. The clip is cleared after selection.
          Up to six views are kept for review. A scan cannot confirm damp.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: me.ink },
  body: { gap: 14, paddingHorizontal: 20, paddingBottom: 36 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: { color: me.surface, fontSize: 26, fontWeight: '700' },
  text: { fontSize: 16, lineHeight: 23, color: me.surface },
  note: { color: me.line, fontSize: 14, lineHeight: 20 },
  step: {
    fontSize: 12,
    letterSpacing: 1,
    color: me.brandSoft,
    fontWeight: '700',
  },
  camera: {
    width: '100%',
    aspectRatio: 1,
    overflow: 'hidden',
    borderRadius: 18,
    backgroundColor: 'black',
    alignItems: 'center',
    justifyContent: 'center',
  },
  guide: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 24,
    backgroundColor: me.ink,
  },
  ring: {
    width: '17.5%',
    aspectRatio: 1,
    borderWidth: 2,
    borderRadius: 999,
    borderColor: me.surface,
  },
  previewSquare: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 10,
    overflow: 'hidden',
    marginBottom: 6,
  },
  cropBox: {
    position: 'absolute',
    aspectRatio: 1,
    borderWidth: 2,
    borderColor: me.surface,
    backgroundColor: 'transparent',
  },
  thumbnail: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 10,
    marginBottom: 6,
  },
  panel: {
    backgroundColor: me.brandSoft,
    borderRadius: 16,
    padding: 18,
    gap: 8,
  },
  frame: { gap: 8, marginBottom: 12 },
  head: { color: me.ink, fontWeight: '700', fontSize: 20 },
  detail: { fontSize: 16, lineHeight: 23, color: me.ink },
  button: {
    backgroundColor: me.brandSoft,
    minHeight: 48,
    borderRadius: 24,
    paddingVertical: 12,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondary: { backgroundColor: me.ink, borderWidth: 1, borderColor: me.line },
  buttonText: { fontWeight: '700', fontSize: 16, color: me.ink },
  disabled: { opacity: 0.45 },
});
