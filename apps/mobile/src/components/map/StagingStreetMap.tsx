// Android QA has no Google Maps credentials. Only the tile index leaves the phone.
// Keep production on the native SDK and share discovery, filtering and booking.
import React, {
  forwardRef,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  PanResponder,
  Platform,
  Keyboard,
  Linking,
  type GestureResponderEvent,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { me } from '../../design-system/mint-editorial';
import {
  fit,
  discoveryFrame,
  project,
  visibleTiles,
  bounds,
  move,
  type Point,
  type Bounds,
  type Frame,
  type Camera,
} from './streetProjection';

export const stagingStreets =
  Platform.OS === 'android' &&
  process.env.EXPO_PUBLIC_ENVIRONMENT === 'staging' &&
  process.env.EXPO_PUBLIC_SUPABASE_URL ===
    'https://pzothyoipifjwnypzcuv.supabase.co';
export type StreetHandle = { focus: (r: Bounds) => void };
type Props = {
  region: Bounds;
  onMove?: (r: Bounds) => void;
  onReady?: () => void;
  base?: Point | null;
  gps?: boolean;
  destination?: Point;
  zones?: {
    centerLatitude: number;
    centerLongitude: number;
    radiusKm: number;
    id: string;
  }[];
  selectedZone?: string | null;
  children?: (
    position: (p: Point) => { left: number; top: number },
    bounds: Bounds,
    frame: Frame
  ) => React.ReactNode;
};
function touch(e: GestureResponderEvent) {
  const [a, b] = e.nativeEvent.touches;
  if (!a) return null;
  return b
    ? {
        x: (a.pageX + b.pageX) / 2,
        y: (a.pageY + b.pageY) / 2,
        span: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY),
      }
    : { x: a.pageX, y: a.pageY, span: 0 };
}
const tileHeaders = {
  'User-Agent':
    'Mintenance-Staging/1.2.4 (com.mintenance.app.staging; https://mintenance.co.uk)',
};
export const StagingStreetMap = forwardRef<StreetHandle, Props>(
  function StagingStreetMap(
    {
      region,
      onMove,
      onReady,
      base,
      gps,
      zones,
      selectedZone,
      destination,
      children,
    },
    ref
  ) {
    const [frame, setFrame] = useState<Frame>({ width: 0, height: 0 });
    const [manual, setManual] = useState<Camera | Bounds | null>(null);
    const [failed, setFailed] = useState(false);
    const [attempt, retry] = useState(0);
    const frameReady = frame.width > 0 && frame.height > 0;
    const { fitFrame, offsetY } = onMove
      ? discoveryFrame(frame)
      : { fitFrame: frame, offsetY: 0 };
    const camera =
      manual && 'size' in manual ? manual : fit(manual ?? region, fitFrame);
    const rendered = offsetY ? move(camera, 0, offsetY) : camera;
    const current = useRef(camera);
    current.current = camera;
    const last = useRef<ReturnType<typeof touch>>(null);
    const finish = () => {
      last.current = null;
      onMove?.(bounds(current.current, fitFrame));
    };
    // Keep programmatic bounds until layout has measured the available map.
    useImperativeHandle(ref, () => ({ focus: setManual }), []);
    const gestures = useMemo(
      () =>
        PanResponder.create({
          onStartShouldSetPanResponder: (e) => e.nativeEvent.touches.length > 1,
          onMoveShouldSetPanResponderCapture: (_, g) =>
            Math.abs(g.dx) + Math.abs(g.dy) > 5 || g.numberActiveTouches > 1,
          onPanResponderGrant: (e) => {
            Keyboard.dismiss();
            last.current = touch(e);
          },
          onPanResponderMove: (e) => {
            const prev = last.current,
              next = touch(e);
            last.current = next;
            if (!prev || !next || Boolean(prev.span) !== Boolean(next.span))
              return;
            const c = move(
              current.current,
              next.x - prev.x,
              next.y - prev.y,
              prev.span ? next.span / prev.span : 1
            );
            current.current = c;
            setManual(c);
          },
          onPanResponderRelease: finish,
          onPanResponderTerminate: finish,
        }),
      [frame, onMove]
    );
    const pos = (p: Point) => project(p, rendered, frame);
    const zoom = (factor: number) => {
      const next = move(camera, 0, 0, factor);
      setManual(next);
      onMove?.(bounds(next, fitFrame));
    };
    const r = bounds(camera, fitFrame);
    return (
      <View
        testID='staging-street-map'
        style={[StyleSheet.absoluteFill, s.root]}
        onLayout={({ nativeEvent: { layout } }) =>
          setFrame((f) =>
            f.width === layout.width && f.height === layout.height
              ? f
              : { width: layout.width, height: layout.height }
          )
        }
        {...(onMove ? gestures.panHandlers : {})}
      >
        {frameReady && (
          <>
            <View pointerEvents='none' style={StyleSheet.absoluteFill}>
              {visibleTiles(rendered, frame).map(({ key, ...rect }) => (
                <Image
                  key={key + '-' + attempt}
                  style={[s.abs, rect]}
                  source={{
                    uri: 'https://tile.openstreetmap.org/' + key + '.png',
                    headers: tileHeaders,
                  }}
                  cachePolicy='memory-disk'
                  onLoad={() => onReady?.()}
                  onError={() => {
                    setFailed(true);
                    onReady?.();
                  }}
                />
              ))}
              {zones?.map((z) => {
                const m = pos({
                  latitude: z.centerLatitude,
                  longitude: z.centerLongitude,
                });
                const radius =
                  (z.radiusKm * camera.size) /
                  (40075 *
                    Math.max(
                      0.08,
                      Math.cos((z.centerLatitude * Math.PI) / 180)
                    ));
                if (radius > 4 * Math.max(frame.width, frame.height))
                  return null;
                return (
                  <View
                    key={z.id}
                    style={[
                      s.abs,
                      {
                        left: m.left - radius,
                        top: m.top - radius,
                        width: radius * 2,
                        height: radius * 2,
                        borderRadius: radius,
                        borderWidth: 2,
                        borderColor: me.brand,
                        backgroundColor:
                          z.id === selectedZone
                            ? 'rgba(26,144,99,0.12)'
                            : 'rgba(26,144,99,0.04)',
                      },
                    ]}
                  />
                );
              })}
              {base && (
                <View style={[s.abs, pos(base), s.base]}>
                  <Ionicons
                    name={gps ? 'navigate' : 'home'}
                    size={15}
                    color={me.surface}
                  />
                </View>
              )}
              {destination && (
                <View
                  style={[
                    s.abs,
                    pos(destination),
                    { marginLeft: -17, marginTop: -33 },
                  ]}
                >
                  <Ionicons name='location' size={34} color={me.forest} />
                </View>
              )}
            </View>
            {children?.(pos, r, frame)}
            {onMove && frame.height > 330 && (
              <View style={s.zoom}>
                {[2, 0.5].map((k) => (
                  <Pressable
                    key={k}
                    accessibilityRole='button'
                    accessibilityLabel={k > 1 ? 'Zoom in' : 'Zoom out'}
                    onPress={() => zoom(k)}
                    style={s.button}
                  >
                    <Ionicons
                      name={k > 1 ? 'add' : 'remove'}
                      size={23}
                      color={me.forest}
                    />
                  </Pressable>
                ))}
              </View>
            )}
            {failed && (
              <Pressable
                accessibilityRole='button'
                onPress={() => {
                  setFailed(false);
                  retry((v) => v + 1);
                }}
                style={s.retry}
              >
                <Text style={s.label}>Retry tiles</Text>
              </Pressable>
            )}
            <Pressable
              onPress={() =>
                void Linking.openURL('https://www.openstreetmap.org/copyright')
              }
              accessibilityRole='link'
              style={s.credit}
            >
              <Text style={s.label}>© OpenStreetMap contributors</Text>
            </Pressable>
          </>
        )}
      </View>
    );
  }
);
const s = StyleSheet.create({
  root: { overflow: 'hidden', backgroundColor: me.bg2 },
  abs: { position: 'absolute' },
  base: {
    width: 28,
    height: 28,
    marginLeft: -14,
    marginTop: -14,
    borderRadius: 15,
    backgroundColor: me.infoFg,
    borderWidth: 3,
    borderColor: me.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoom: {
    position: 'absolute',
    right: 12,
    top: 136,
    backgroundColor: me.surface,
    borderRadius: 23,
    elevation: 4,
    zIndex: 15,
  },
  button: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { color: me.forest, fontWeight: '600', fontSize: 11 },
  credit: {
    position: 'absolute',
    bottom: 6,
    right: 5,
    borderRadius: 6,
    backgroundColor: me.surface,
    paddingHorizontal: 6,
    paddingVertical: 4,
    zIndex: 20,
  },
  retry: {
    position: 'absolute',
    bottom: 6,
    left: 5,
    borderRadius: 6,
    padding: 5,
    backgroundColor: me.surface,
    zIndex: 20,
  },
});
