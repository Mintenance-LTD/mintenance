/**
 * DocumentsScreen — full-bleed gradient hero, color-coded document
 * cards, category icons, and a green upload FAB.
 *
 * Was a 670-line monolith. Split 2026-05-09 (AUDIT_PUNCH_LIST P2 #44d)
 * into typed constants + helpers (`documents/types.ts`), React Query
 * hooks (`documents/queries.ts`), tap routing (`documents/openDocument.ts`),
 * and 4 leaf components under `documents/components/`. Public behaviour
 * preserved.
 */

import { accountOrigin } from '../../navigation/useJobReturn';
import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  RefreshControl,
  StatusBar,
  TextInput,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { goToTab } from '../../navigation/hooks';

import * as DocumentPicker from 'expo-document-picker';

import { useAuth } from '../../contexts/AuthContext';
import { me } from '../../design-system/mint-editorial';
import { styles } from './DocumentsStyles';

import {
  useDocumentsQuery,
  useUploadDocument,
  useToggleStar,
} from './documents/queries';
import { openDocument } from './documents/openDocument';
import type { DocFilter, Document } from './documents/types';
import { DocumentsHero } from './documents/components/DocumentsHero';
import { FilterChips } from './documents/components/FilterChips';
import { DocumentCard } from './documents/components/DocumentCard';
import { DocumentsEmptyState } from './documents/components/DocumentsEmptyState';
import { ExpiringBanner } from './documents/components/ExpiringBanner';

export const DocumentsScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { user } = useAuth();
  const isContractor = user?.role === 'contractor';
  const [filter, setFilter] = useState<DocFilter>('all');

  const { data, isLoading, isFetching, error, refetch } = useDocumentsQuery({
    userId: user?.id,
    isContractor,
  });
  const uploadMutation = useUploadDocument(filter);
  const toggleStarMutation = useToggleStar();

  const documents = useMemo(() => data ?? [], [data]);
  const [search, setSearch] = useState('');
  const filtered = documents.filter(
    (d) =>
      (filter === 'all' || d.category === filter) &&
      d.filename.toLowerCase().includes(search.trim().toLowerCase())
  );
  const stats = useMemo(() => {
    const categories = new Set(documents.map((d) => d.category));
    const totalSize = documents.reduce((sum, d) => sum + (d.file_size || 0), 0);
    return { count: documents.length, categories: categories.size, totalSize };
  }, [documents]);

  const filterCounts = useMemo(() => {
    const counts: Record<string, number> = { all: documents.length };
    documents.forEach((d) => {
      const key = d.category?.toLowerCase() || '';
      counts[key] = (counts[key] || 0) + 1;
    });
    return counts;
  }, [documents]);

  const handlePickDocument = useCallback(async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: '*/*' });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      uploadMutation.mutate({
        uri: asset.uri,
        name: asset.name,
        mimeType: asset.mimeType || 'application/octet-stream',
      });
    }
  }, [uploadMutation]);

  const navigateToJob = useCallback(
    (jobId: string, contractId: string) => {
      goToTab(navigation, 'JobsTab', {
        screen: 'ContractView',
        params: {
          jobId,
          ...(isContractor && { contractId }),
          returnToTab: accountOrigin(
            navigation.getParent?.()?.getState?.(),
            'ProfileTab'
          ),
        },
      });
    },
    [navigation, isContractor]
  );

  const handleOpenDocument = useCallback(
    (doc: Document) => openDocument({ doc, navigateToJob }),
    [navigateToJob]
  );

  const handleToggleStar = useCallback(
    (doc: Document) =>
      toggleStarMutation.mutate({ id: doc.id, starred: !doc.starred }),
    [toggleStarMutation]
  );

  return (
    <View
      style={[
        styles.container,
        { paddingTop: insets.top, backgroundColor: me.bg },
      ]}
    >
      <StatusBar barStyle='dark-content' />

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={isFetching && !!data}
            onRefresh={refetch}
            tintColor='#FFFFFF'
            colors={[me.brand]}
            progressViewOffset={0}
          />
        }
        ListHeaderComponent={
          <View>
            <DocumentsHero
              topInset={0}
              loading={isLoading}
              failed={!!error}
              isContractor={isContractor}
              count={stats.count}
              categories={stats.categories}
              totalSize={stats.totalSize}
              onBack={() => navigation.goBack()}
              onUpload={handlePickDocument}
            />
            {isContractor && (
              <ExpiringBanner
                documents={documents}
                onRenew={() =>
                  (navigation as ReturnType<typeof Object>).navigate(
                    'AddCertification'
                  )
                }
              />
            )}
            <TextInput
              accessibilityLabel='Search documents'
              placeholder='Search by file name'
              placeholderTextColor={me.ink2}
              value={search}
              onChangeText={setSearch}
              autoCorrect={false}
              clearButtonMode='while-editing'
              style={{
                marginHorizontal: 16,
                marginBottom: 10,
                minHeight: 46,
                borderRadius: 14,
                backgroundColor: me.surface,
                paddingHorizontal: 16,
                color: me.ink,
                borderColor: me.line,
                borderWidth: 1,
              }}
            />
            <FilterChips
              filter={filter}
              filterCounts={filterCounts}
              onChange={setFilter}
            />
            <View style={styles.resultsRow}>
              <Text style={styles.resultsText}>
                {isLoading
                  ? 'Loading your documents…'
                  : error
                    ? 'Documents unavailable'
                    : `${filtered.length} ${filtered.length === 1 ? 'document' : 'documents'}`}
              </Text>
            </View>
          </View>
        }
        ListEmptyComponent={
          isLoading ? null : error ? (
            <Text
              style={{ padding: 24, color: me.brand2 }}
              accessibilityRole='button'
              onPress={() => refetch()}
            >
              Could not load documents. Tap to retry.
            </Text>
          ) : search.trim() ? (
            <Text style={{ padding: 24, color: me.ink2 }}>
              No files match your search.
            </Text>
          ) : (
            <DocumentsEmptyState
              filter={filter}
              isContractor={isContractor}
              onUpload={handlePickDocument}
            />
          )
        }
        renderItem={({ item }) => (
          <DocumentCard
            document={item}
            isContractor={isContractor}
            onOpen={handleOpenDocument}
            onToggleStar={handleToggleStar}
          />
        )}
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
};

export default DocumentsScreen;
