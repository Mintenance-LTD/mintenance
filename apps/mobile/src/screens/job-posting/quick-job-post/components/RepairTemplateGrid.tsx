import { me } from '../../../../design-system/mint-editorial';
import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { styles } from '../theme/styles';
import { REPAIR_TEMPLATES, type RepairTemplate } from '../theme/templates';

/**
 * Six-card grid of pre-canned repair templates. Selecting a template
 * fills the title/description/category fields. Budget was removed
 * 2026-05-22 — contractors price each bid themselves.
 * Extracted 2026-05-09 (AUDIT_PUNCH_LIST P2 #44b).
 */
export function RepairTemplateGrid({
  initialCategory,
  selectedTemplate,
  onSelect,
}: {
  initialCategory: string;
  selectedTemplate: string | null;
  onSelect: (template: RepairTemplate) => void;
}) {
  const [expanded, setExpanded] = React.useState(false);
  const matches = REPAIR_TEMPLATES.filter(
    (t) =>
      t.category ===
      (initialCategory === 'general' ? 'handyman' : initialCategory)
  );
  const otherSelected =
    !!selectedTemplate && !matches.some((t) => t.id === selectedTemplate);
  const showAll = !initialCategory || expanded || otherSelected;
  const options = showAll ? REPAIR_TEMPLATES : matches;
  return (
    <View style={styles.section}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 8,
        }}
      >
        {options.length > 0 && (
          <Text
            style={[styles.sectionTitle, { marginBottom: 0, flexShrink: 1 }]}
          >
            Common repairs
          </Text>
        )}
        {!!initialCategory && !otherSelected && (
          <TouchableOpacity
            accessibilityRole='button'
            accessibilityState={{ expanded }}
            accessibilityLabel='Repair templates'
            onPress={() => setExpanded(!expanded)}
            style={{
              minHeight: 44,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <Text style={{ fontSize: 14, fontWeight: '600', color: me.brand2 }}>
              {expanded ? 'Show less' : 'All repairs'}
            </Text>
            <Ionicons
              name={expanded ? 'chevron-up' : 'chevron-down'}
              color={me.brand2}
              size={16}
            />
          </TouchableOpacity>
        )}
      </View>
      <View style={styles.templateGrid}>
        {options.map((template) => (
          <TouchableOpacity
            key={template.id}
            accessibilityRole='radio'
            accessibilityState={{ checked: selectedTemplate === template.id }}
            style={[
              styles.templateCard,
              selectedTemplate === template.id && styles.templateCardActive,
            ]}
            accessibilityLabel={`Use ${template.title} template`}
            onPress={() => onSelect(template)}
          >
            <View
              style={[
                styles.templateIconCircle,
                { backgroundColor: template.iconBg },
              ]}
            >
              <Ionicons
                name={template.icon}
                size={20}
                color={template.iconColor}
              />
            </View>
            {selectedTemplate === template.id && (
              <Ionicons
                name='checkmark-circle'
                style={{ position: 'absolute', right: 12, top: 14 }}
                color={me.brand}
                size={22}
              />
            )}
            <Text
              style={[
                styles.templateTitle,
                selectedTemplate === template.id && styles.templateTitleActive,
              ]}
            >
              {template.title}
            </Text>
            <Text style={styles.templateBudget}>{template.description}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}
