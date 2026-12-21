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
import { CATEGORIES, styles as mapStyles } from '../styles';
import type { JobMapItem } from '../viewmodels/discoverRowMapper';
import { orders, orderJobs, type Order } from '../results';

export const defaults = {
  order: 'Nearest' as Order,
  urgent: false,
  priced: false,
};
type Filters = typeof defaults;

interface Props {
  jobs: JobMapItem[];
  value: Filters;
  query: string;
  category: string | null;
  onClose: () => void;
  onApply: (query: string, category: string | null, filters: Filters) => void;
}

export function DiscoveryFilters({
  query,
  category,
  onClose,
  onApply,
  jobs,
  value: initial,
}: Props) {
  const [value, change] = useState(initial);
  const count = orderJobs(jobs, value.order, value.urgent, value.priced).length;
  const [text, setText] = useState(query);
  const [trade, setTrade] = useState(category);
  const insets = useSafeAreaInsets();
  const apply = () => onApply(text.trim(), trade, value);
  const choice = (
    label: string,
    checked: boolean,
    press: () => void,
    radio = false
  ) => (
    <Pressable
      key={label}
      onPress={press}
      style={mapStyles.choice}
      accessibilityRole={radio ? 'radio' : 'checkbox'}
      accessibilityState={{ checked }}
    >
      <Text style={[mapStyles.text, checked && { color: me.brand }]}>
        {label}
      </Text>
      <Ionicons
        size={23}
        color={checked ? me.brand : me.ink3}
        name={
          radio
            ? checked
              ? 'radio-button-on'
              : 'radio-button-off'
            : checked
              ? 'checkbox'
              : 'square-outline'
        }
      />
    </Pressable>
  );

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
            <ScrollView
              horizontal
              keyboardShouldPersistTaps='handled'
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.trades}
            >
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
            </ScrollView>
            <Text style={mapStyles.caption}>Sort available jobs by</Text>
            {orders.map((order) =>
              choice(
                order,
                order === value.order,
                () => change({ ...value, order }),
                true
              )
            )}
            <Text style={[mapStyles.caption, { marginTop: 20 }]}>
              Show only
            </Text>
            {choice('Urgent jobs', value.urgent, () =>
              change({ ...value, urgent: !value.urgent })
            )}
            {choice('Budget provided', value.priced, () =>
              change({ ...value, priced: !value.priced })
            )}
          </ScrollView>
          <View style={s.row}>
            <Pressable
              accessibilityRole='button'
              style={s.chip}
              onPress={() => {
                change(defaults);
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
              <Text style={[s.chipText, s.white]}>
                {text.trim() !== query.trim() || trade !== category
                  ? 'Show jobs'
                  : 'Show ' + count + (count === 1 ? ' job' : ' jobs')}
              </Text>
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
  trades: { flexDirection: 'row', gap: 8, paddingBottom: 18 },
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
  active: { backgroundColor: me.forest },
  white: { color: me.onBrand },
  submit: { flex: 1 },
});
