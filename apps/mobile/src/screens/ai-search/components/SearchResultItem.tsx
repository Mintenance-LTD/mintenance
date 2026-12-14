import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { SearchResult } from '../../../services/AISearchService';
import { me } from '../../../design-system/mint-editorial';
import { formatCurrency } from '../../../utils/formatCurrency';
import { styles } from '../theme/styles';
import { getTypeConfig } from '../theme/typeConfig';

export function SearchResultItem({
  result,
  onPress,
}: {
  result: SearchResult;
  onPress: () => void;
}) {
  const config = getTypeConfig(result.type);
  return (
    <TouchableOpacity
      style={styles.resultItem}
      onPress={onPress}
      accessibilityHint='View contractor profile'
      accessibilityRole='button'
      accessibilityLabel={`${result.type}: ${result.title}. ${result.description}`}
    >
      <View style={[styles.resultIconWrap, { backgroundColor: config.bg }]}>
        <Ionicons name={config.icon} size={20} color={config.color} />
      </View>
      <View style={styles.resultDetails}>
        <Text style={styles.resultTitle}>{result.title}</Text>
        <Text style={styles.resultDescription} numberOfLines={2}>
          {result.description}
        </Text>
        <View style={styles.resultMetadata}>
          {result.metadata.location && (
            <View style={styles.metadataItem}>
              <Ionicons name='location-outline' size={13} color={me.ink3} />
              <Text style={styles.metadataText}>
                {result.metadata.location}
              </Text>
            </View>
          )}
          {!!result.metadata.price && (
            <View style={styles.metadataItem}>
              <Ionicons name='cash-outline' size={13} color={me.ink3} />
              <Text style={styles.metadataText}>
                {formatCurrency(Number(result.metadata.price))}/hr
              </Text>
            </View>
          )}
          {!!result.metadata.rating && (
            <View style={styles.metadataItem}>
              <Ionicons name='star' size={13} color={me.accent} />
              <Text style={styles.metadataText}>
                {result.metadata.rating.toFixed(1)}
              </Text>
            </View>
          )}
        </View>
      </View>
      <Ionicons name='chevron-forward' size={20} color={me.ink2} />
    </TouchableOpacity>
  );
}
