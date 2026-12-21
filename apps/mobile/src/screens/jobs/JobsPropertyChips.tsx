import React from 'react';
import { View } from 'react-native';
import { PropertyChoice } from '../../components/properties/PropertyChoice';
import { displayAddress } from '../../utils/displayAddress';

export interface JobPropertyOption {
  id: string;
  label: string;
}

interface Props {
  /** Distinct properties across the loaded jobs. */
  properties: JobPropertyOption[];
  /** Selected property id, or 'all'. */
  selected: string;
  onSelect: (propertyId: string) => void;
}

export const JobsPropertyChips: React.FC<Props> = ({
  properties,
  selected,
  onSelect,
}) => {
  if (properties.length < 2) return null;

  return (
    <View style={{ marginHorizontal: 16, marginTop: 8, flexDirection: 'row' }}>
      <PropertyChoice
        label='Filter by property'
        value={selected}
        onChange={onSelect}
        options={[
          { value: 'all', label: 'All properties' },
          ...properties.map((p) => ({
            value: p.id,
            label: displayAddress(p.label),
          })),
        ]}
      />
    </View>
  );
};
