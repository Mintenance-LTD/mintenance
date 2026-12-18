import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { me } from '../../../design-system/mint-editorial';
import { CATEGORIES } from '../styles';

interface Props {
  query: string;
  category: string | null;
  onClose: () => void;
  onApply: (query: string, category: string | null) => void;
}

export function DiscoveryFilters({ query, category, onClose, onApply }: Props) {
  const [text, setText] = useState(query);
  const [trade, setTrade] = useState(category);
  const insets = useSafeAreaInsets();
  const apply = () => onApply(text.trim(), trade);
  return (
    <Modal visible animationType='slide' transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[s.backdrop, { paddingTop: insets.top + 12 }]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessible={false}
        />
        <View
          style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}
          accessibilityViewIsModal
        >
          <View style={s.row}>
            <Text accessibilityRole='header' style={s.heading}>
              Filter jobs
            </Text>
            <Pressable
              accessibilityRole='button'
              accessibilityLabel='Close filters'
              style={s.close}
              onPress={onClose}
            >
              <Ionicons name='close' size={22} color={me.ink} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps='handled'>
            <Text style={s.label}>Job title or trade</Text>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder='Try boiler or painting'
              placeholderTextColor={me.ink2}
              accessibilityLabel='Search jobs'
              returnKeyType='search'
              onSubmitEditing={apply}
              style={s.input}
              clearButtonMode='while-editing'
            />
            <Text style={s.label}>Trade</Text>
            <View style={s.trades}>
              {CATEGORIES.map((item) => (
                <Pressable
                  key={item.id ?? 'all'}
                  onPress={() => setTrade(item.id)}
                  accessibilityRole='button'
                  accessibilityState={{ selected: item.id === trade }}
                  style={[s.chip, item.id === trade && s.active]}
                >
                  <Ionicons
                    name={item.icon}
                    color={item.id === trade ? me.onBrand : me.brand}
                    size={16}
                  />
                  <Text style={[s.chipText, item.id === trade && s.white]}>
                    {item.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
          <View style={s.row}>
            <Pressable
              accessibilityRole='button'
              style={s.chip}
              onPress={() => {
                setTrade(null);
                setText('');
              }}
            >
              <Text style={s.chipText}>Reset</Text>
            </Pressable>
            <Pressable
              accessibilityRole='button'
              style={[s.chip, s.active, s.submit]}
              onPress={apply}
            >
              <Text style={[s.chipText, s.white]}>Show jobs</Text>
              <Ionicons name='arrow-forward' size={18} color={me.onBrand} />
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(6,36,32,0.40)',
  },
  sheet: {
    maxHeight: '100%',
    padding: 20,
    backgroundColor: me.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    gap: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  heading: { color: me.ink, fontSize: 24, fontWeight: '800' },
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: me.bg2,
  },
  input: {
    backgroundColor: me.bg2,
    color: me.ink,
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
    marginBottom: 18,
  },
  label: { fontWeight: '700', color: me.ink, fontSize: 15, marginBottom: 10 },
  trades: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 8 },
  chip: {
    minHeight: 46,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: me.bg2,
    borderRadius: 13,
  },
  chipText: { fontWeight: '600', color: me.ink, fontSize: 15 },
  active: { backgroundColor: me.brand },
  white: { color: me.onBrand },
  submit: { flex: 1 },
});
