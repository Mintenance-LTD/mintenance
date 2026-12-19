import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import type { LineItem } from '../viewmodels/CreateQuoteViewModel';
import { me } from '../../../design-system/mint-editorial';

export function QuoteItemEditor({
  item,
  onSave,
  onCancel,
}: {
  item?: LineItem;
  onSave: (item: LineItem) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(item?.item_name ?? '');
  const [quantity, setQuantity] = useState(String(item?.quantity ?? 1));
  const [price, setPrice] = useState(item ? String(item.unit_price) : '');
  const [category, setCategory] = useState(item?.category ?? 'labour');
  const qty = quantity.trim().replace(',', '.');
  const cost = price.trim().replace(',', '.');
  const qtyValid =
    /^(?:\d+\.?\d*|\.\d+)$/.test(qty) &&
    Number(qty) > 0 &&
    Number.isFinite(Number(qty));
  const costValid = /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(cost);
  const pence = Math.round(Number(qty) * Math.round(Number(cost) * 100));
  const valid =
    name.trim().length > 0 &&
    qtyValid &&
    costValid &&
    Number.isSafeInteger(pence);
  return (
    <Modal transparent animationType='slide' onRequestClose={onCancel}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{
          flex: 1,
          justifyContent: 'center',
          padding: 20,
          backgroundColor: '#00000066',
        }}
      >
        <View
          style={{
            backgroundColor: me.surface,
            borderRadius: 24,
            padding: 20,
            maxHeight: '100%',
          }}
        >
          <ScrollView keyboardShouldPersistTaps='handled'>
            <Text
              style={{
                fontSize: 22,
                fontWeight: '700',
                color: me.ink,
                marginBottom: 16,
              }}
            >
              {item ? 'Edit line item' : 'Add line item'}
            </Text>
            <View
              style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 12 }}
            >
              {[
                {
                  label: 'Item description',
                  value: name,
                  change: setName,
                  numeric: false,
                },
                {
                  label: 'Quantity',
                  value: quantity,
                  change: setQuantity,
                  numeric: true,
                },
                {
                  label: 'Unit price (£)',
                  value: price,
                  change: setPrice,
                  numeric: true,
                },
              ].map((field) => (
                <View
                  key={field.label}
                  style={{
                    marginBottom: 12,
                    flexBasis: field.numeric ? '40%' : '100%',
                    flexGrow: 1,
                  }}
                >
                  <Text style={{ color: me.ink2, marginBottom: 6 }}>
                    {field.label}
                  </Text>
                  <TextInput
                    accessibilityLabel={field.label}
                    value={field.value}
                    selectTextOnFocus={field.numeric}
                    maxLength={field.numeric ? 14 : 500}
                    onChangeText={field.change}
                    keyboardType={field.numeric ? 'decimal-pad' : 'default'}
                    style={{
                      minHeight: 48,
                      padding: 12,
                      borderWidth: 1,
                      borderColor: me.line,
                      borderRadius: 12,
                      color: me.ink,
                    }}
                  />
                </View>
              ))}
            </View>
            {['labour', 'materials'].includes(category) && (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {['labour', 'materials'].map((type) => (
                  <TouchableOpacity
                    accessibilityRole='radio'
                    accessibilityState={{ checked: type === category }}
                    key={type}
                    onPress={() => setCategory(type)}
                    style={{
                      flex: 1,
                      paddingVertical: 12,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: type === category ? me.brand : me.line,
                      backgroundColor: type === category ? me.bg2 : me.surface,
                    }}
                  >
                    <Text
                      style={{
                        textAlign: 'center',
                        fontWeight: '600',
                        color: type === category ? me.brand : me.ink2,
                      }}
                    >
                      {type === 'labour' ? 'Labour' : 'Materials'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </ScrollView>
          <Text style={{ color: me.ink2, marginVertical: 12 }}>
            {!name.trim()
              ? 'Describe the work or material.'
              : !qtyValid
                ? 'Enter a quantity greater than zero.'
                : !valid
                  ? 'Enter a price with up to two decimal places.'
                  : `Line total  £${(pence / 100).toFixed(2)}`}
          </Text>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <TouchableOpacity
              accessibilityRole='button'
              onPress={onCancel}
              style={{ padding: 14, flex: 1 }}
            >
              <Text style={{ color: me.ink, textAlign: 'center' }}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole='button'
              disabled={!valid}
              accessibilityState={{ disabled: !valid }}
              style={{
                backgroundColor: me.brand,
                opacity: valid ? 1 : 0.4,
                padding: 14,
                borderRadius: 12,
                flex: 1,
              }}
              onPress={() => {
                if (!valid) return;
                onSave({
                  ...item,
                  item_name: name.trim(),
                  item_description: item?.item_description ?? '',
                  quantity: Number(qty),
                  unit_price: Number(cost),
                  unit: item?.unit ?? 'unit',
                  category,
                  is_taxable: item?.is_taxable ?? true,
                  sort_order: item?.sort_order ?? 0,
                });
              }}
            >
              <Text
                style={{
                  color: me.onBrand,
                  textAlign: 'center',
                  fontWeight: '700',
                }}
              >
                Save item
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
