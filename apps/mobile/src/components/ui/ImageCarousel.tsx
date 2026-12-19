/**
 * ImageCarousel - Horizontal paging image carousel with dot indicators
 * Airbnb-style hero image carousel for job cards and detail screens.
 */
import React, { memo, useState, useCallback } from 'react';
import {
  View,
  FlatList,
  StyleSheet,
  Dimensions,
  NativeSyntheticEvent,
  NativeScrollEvent,
  TouchableOpacity,
  ViewStyle,
  Text,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { OptimizedImage } from '../optimized/OptimizedImage';
import { me } from '../../design-system/mint-editorial';
import { theme } from '../../theme';

// Shown when expo-image fails to resolve a URL — previously a stale
// signed Job-storage URL 403'd silently and the JobCard displayed a
// featureless gray void. Now: neutral fill + "image unavailable"
// glyph so users know it's missing data, not a loading freeze.
const imageFallback = (width: number, height: number): React.ReactElement => (
  <View
    style={{
      width,
      height,
      backgroundColor: theme.colors.backgroundSecondary,
      alignItems: 'center',
      justifyContent: 'center',
    }}
  >
    <Ionicons
      name='image-outline'
      size={36}
      color={theme.colors.textTertiary}
    />
  </View>
);

const { width: SCREEN_WIDTH } = Dimensions.get('window');

interface ImageCarouselProps {
  images: string[];
  fallbackIcon?: React.ComponentProps<typeof Ionicons>['name'];
  height?: number;
  width?: number;
  showDots?: boolean;
  gradientOverlay?: boolean;
  overlayContent?: React.ReactNode;
  onRetryPhotos?: () => Promise<void>;
  onImagePress?: (index: number) => void;
  style?: ViewStyle;
  testID?: string;
}

export const ImageCarousel: React.FC<ImageCarouselProps> = memo(
  ({
    images: originals,
    fallbackIcon = 'construct-outline',
    height = 300,
    width,
    showDots = true,
    gradientOverlay = false,
    overlayContent,
    onRetryPhotos,
    onImagePress,
    style,
    testID,
  }) => {
    const [retrying, setRetrying] = useState(false);
    const [failed, setFailed] = useState<Set<string>>(() => new Set());
    // Preserve original indices for callers opening a separate gallery.
    const images = onImagePress
      ? originals
      : originals.filter((url) => !failed.has(url));
    const skip = useCallback(
      (url: string) => {
        if (!onImagePress)
          setFailed((prev) => (prev.has(url) ? prev : new Set([...prev, url])));
      },
      [onImagePress]
    );
    const [activeIndex, setActiveIndex] = useState(0);
    const carouselWidth = width || SCREEN_WIDTH;

    const onScroll = useCallback(
      (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        const offset = e.nativeEvent.contentOffset.x;
        const index = Math.round(offset / carouselWidth);
        if (index !== activeIndex && index >= 0 && index < images.length)
          setActiveIndex(index);
      },
      [carouselWidth, activeIndex, images.length]
    );

    const renderImage = useCallback(
      ({ item, index }: { item: string; index: number }) => (
        <TouchableOpacity
          activeOpacity={onImagePress ? 0.9 : 1}
          onPress={() => onImagePress?.(index)}
          disabled={!onImagePress}
          style={{ width: carouselWidth, height }}
        >
          <OptimizedImage
            containerStyle={{ width: carouselWidth, height }}
            source={{ uri: item }}
            onError={() => skip(item)}
            style={{ width: carouselWidth, height }}
            contentFit='cover'
            priority={index === 0 ? 'high' : 'low'}
            cachePolicy='memory-disk'
            quality='low'
            testID={`${testID}-image-${index}`}
            errorComponent={imageFallback(carouselWidth, height)}
          />
        </TouchableOpacity>
      ),
      [carouselWidth, height, onImagePress, testID, skip]
    );

    if (!originals.length) return null;
    if (!images.length)
      return (
        <View
          style={[
            {
              width: carouselWidth,
              height,
              backgroundColor: me.brandSoft,
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
            },
            style,
          ]}
        >
          <View
            style={{
              position: 'absolute',
              right: -20,
              bottom: -36,
              opacity: 0.09,
              transform: [{ rotate: '-15deg' }],
            }}
          >
            <Ionicons name={fallbackIcon} size={160} color={me.brand2} />
          </View>
          <Ionicons name={fallbackIcon} size={38} color={me.brand2} />
          <TouchableOpacity
            accessibilityRole='button'
            accessibilityLabel='Retry loading photos'
            disabled={retrying}
            accessibilityState={{ busy: retrying, disabled: retrying }}
            onPress={async (e) => {
              e?.stopPropagation?.();
              if (retrying) return;
              if (onRetryPhotos) {
                setRetrying(true);
                try {
                  await onRetryPhotos();
                } catch {
                  // If the fresh read failed, still retry the original image once.
                } finally {
                  setRetrying(false);
                }
              }
              setActiveIndex(0);
              setFailed(new Set());
            }}
            style={{
              padding: 13,
              flexDirection: 'row',
              gap: 6,
              alignItems: 'center',
            }}
          >
            <Ionicons name='refresh' size={16} color={me.brand2} />
            <Text style={{ color: me.brand2, fontWeight: '600' }}>
              {retrying ? 'Refreshing photos…' : 'Retry photos'}
            </Text>
          </TouchableOpacity>
          {overlayContent && (
            <View pointerEvents='none' style={styles.overlayContainer}>
              {overlayContent}
            </View>
          )}
        </View>
      );

    if (images.length === 1) {
      return (
        <View style={[{ width: carouselWidth, height }, style]} testID={testID}>
          <TouchableOpacity
            activeOpacity={onImagePress ? 0.9 : 1}
            onPress={() => onImagePress?.(0)}
            disabled={!onImagePress}
            style={{ width: carouselWidth, height }}
          >
            <OptimizedImage
              containerStyle={{ width: carouselWidth, height }}
              source={{ uri: images[0] ?? '' }}
              onError={() => skip(images[0] ?? '')}
              style={{ width: carouselWidth, height }}
              contentFit='cover'
              priority='high'
              cachePolicy='memory-disk'
              errorComponent={imageFallback(carouselWidth, height)}
            />
          </TouchableOpacity>
          {gradientOverlay && (
            <LinearGradient
              colors={['transparent', 'rgba(0,0,0,0.4)']}
              style={StyleSheet.absoluteFill}
              pointerEvents='none'
            />
          )}
          {overlayContent && (
            <View pointerEvents='box-none' style={styles.overlayContainer}>
              {overlayContent}
            </View>
          )}
        </View>
      );
    }

    return (
      <View style={[{ width: carouselWidth, height }, style]} testID={testID}>
        <FlatList
          data={images}
          renderItem={renderImage}
          keyExtractor={(_, i) => `carousel-${i}`}
          horizontal
          initialNumToRender={1}
          maxToRenderPerBatch={2}
          windowSize={3}
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onScroll={onScroll}
          scrollEventThrottle={16}
          bounces={false}
          getItemLayout={(_, index) => ({
            length: carouselWidth,
            offset: carouselWidth * index,
            index,
          })}
        />
        {gradientOverlay && (
          <LinearGradient
            colors={['transparent', 'rgba(0,0,0,0.4)']}
            style={StyleSheet.absoluteFill}
            pointerEvents='none'
          />
        )}
        {overlayContent && (
          <View pointerEvents='box-none' style={styles.overlayContainer}>
            {overlayContent}
          </View>
        )}
        {showDots && images.length > 1 && (
          <View style={styles.dotsContainer}>
            {images.map((_, i) => (
              <View
                key={i}
                style={[
                  styles.dot,
                  i === Math.min(activeIndex, images.length - 1)
                    ? styles.dotActive
                    : styles.dotInactive,
                ]}
              />
            ))}
          </View>
        )}
      </View>
    );
  }
);

ImageCarousel.displayName = 'ImageCarousel';

const styles = StyleSheet.create({
  overlayContainer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    padding: 16,
  },
  dotsContainer: {
    position: 'absolute',
    bottom: 12,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
  },
  dot: { borderRadius: 4 },
  dotActive: { width: 8, height: 8, backgroundColor: theme.colors.textPrimary },
  dotInactive: {
    width: 6,
    height: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.5)',
  },
});
