import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { me } from '../../../design-system/mint-editorial';

// UI choices only. Agencies register with the existing homeowner role.
export type RegistrationChoice = 'homeowner' | 'agency' | 'contractor';

const options = [
  {
    id: 'homeowner',
    icon: 'home-outline',
    title: 'Homeowner',
    welcomeTitle: 'I need work done',
    welcomeLabel: 'Continue as homeowner — I need work done',
    description: 'Post jobs, compare bids and track repairs.',
  },
  {
    id: 'agency',
    icon: 'business-outline',
    title: 'Letting agency',
    welcomeTitle: 'Letting agency',
    welcomeLabel: 'Continue as a letting agency',
    description:
      'Set up your agency or join a team to manage repairs for clients.',
  },
  {
    id: 'contractor',
    icon: 'construct-outline',
    title: 'Contractor',
    welcomeTitle: 'I’m a tradesperson',
    welcomeLabel: 'Continue as a tradesperson',
    description: 'Find local jobs, send bids and manage work.',
  },
] as const;

interface RoleSelectorProps {
  welcome?: boolean;
  role: RegistrationChoice;
  onRoleChange: (choice: RegistrationChoice) => void;
}

export const RoleSelector: React.FC<RoleSelectorProps> = ({
  welcome = false,
  role,
  onRoleChange,
}) => (
  <View
    style={styles.tiles}
    accessibilityRole='radiogroup'
    accessibilityLabel='Account type selection'
  >
    {options.map((option) => {
      const active = role === option.id;
      return (
        <TouchableOpacity
          key={option.id}
          testID={(welcome ? 'welcome-role-' : 'role-') + option.id}
          style={[styles.tile, active && styles.tileActive]}
          onPress={() => onRoleChange(option.id)}
          accessibilityRole='radio'
          accessibilityState={{ checked: active }}
          accessibilityLabel={
            welcome ? option.welcomeLabel : option.title + ' account'
          }
          accessibilityHint={option.description}
          activeOpacity={0.85}
        >
          <View
            style={[styles.tileIconWrap, active && styles.tileIconWrapActive]}
          >
            <Ionicons
              name={option.icon}
              size={22}
              color={active ? me.onBrand : me.brand}
            />
          </View>
          <View style={styles.tileBody}>
            <Text style={styles.tileTitle}>
              {welcome ? option.welcomeTitle : option.title}
            </Text>
            <Text style={styles.tileSubtitle}>{option.description}</Text>
          </View>
          {active && (
            <View style={styles.tileCheck}>
              <Ionicons name='checkmark' size={14} color={me.onBrand} />
            </View>
          )}
        </TouchableOpacity>
      );
    })}
  </View>
);

const styles = StyleSheet.create({
  tiles: {
    gap: 10,
  },
  tile: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: me.surface,
    borderRadius: me.radius.card,
    borderWidth: 1.5,
    borderColor: me.line,
    padding: 14,
    gap: 12,
  },
  tileActive: {
    backgroundColor: me.brandSoft,
    borderColor: me.brand,
  },
  tileIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: me.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileIconWrapActive: {
    backgroundColor: me.brand,
  },
  tileBody: {
    flex: 1,
  },
  tileTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: me.ink,
    marginBottom: 2,
  },
  tileSubtitle: {
    fontSize: 13,
    color: me.ink2,
    lineHeight: 18,
  },
  tileCheck: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: me.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
