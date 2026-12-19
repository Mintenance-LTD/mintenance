import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
  Keyboard,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../../theme';

interface DatePickerProps {
  label: string;
  value: Date | null;
  onChange: (date: Date) => void;
  minimumDate?: Date;
  placeholder?: string;
  hideLabel?: boolean;
  mode?: 'date' | 'time';
}

export const DatePicker: React.FC<DatePickerProps> = ({
  label,
  value,
  onChange,
  minimumDate,
  placeholder = 'Select date',
  hideLabel = false,
  mode = 'date',
}) => {
  const [show, setShow] = useState(false);

  const formatted = value
    ? mode === 'time'
      ? value.toLocaleTimeString('en-GB', {
          hour: '2-digit',
          minute: '2-digit',
        })
      : value.toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })
    : null;

  return (
    <View style={styles.container}>
      {!hideLabel && <Text style={styles.label}>{label}</Text>}
      <TouchableOpacity
        style={styles.button}
        onPress={() => {
          Keyboard.dismiss();
          setShow(true);
        }}
        accessibilityRole='button'
        accessibilityLabel={`${label}: ${formatted ?? placeholder}. Double tap to change`}
      >
        <Ionicons
          name='calendar-outline'
          size={18}
          color={theme.colors.textPrimary}
        />
        <Text style={[styles.valueText, !formatted && styles.placeholder]}>
          {formatted ?? placeholder}
        </Text>
        <Ionicons
          name='chevron-down'
          size={16}
          color={theme.colors.textTertiary}
        />
      </TouchableOpacity>

      {show && (
        <DateTimePicker
          value={value ?? new Date()}
          mode={mode}
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          minimumDate={minimumDate}
          onChange={(event, date) => {
            setShow(false);
            if (date && event?.type !== 'dismissed') onChange(date);
          }}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: theme.colors.textPrimary,
    marginBottom: 6,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: theme.colors.backgroundSecondary,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  valueText: {
    flex: 1,
    fontSize: 15,
    color: theme.colors.textPrimary,
  },
  placeholder: {
    color: theme.colors.textTertiary,
  },
});
