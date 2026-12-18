import React, { useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { me } from '../../../../design-system/mint-editorial';
import { styles } from '../theme/styles';
import { REPAIR_TEMPLATES, type RepairTemplate } from '../theme/templates';

/**
 * Six-card grid of pre-canned repair templates. Selecting a template
 * fills the title/description/category fields. Budget was removed
 * 2026-05-22 — contractors price each bid themselves.
 * Extracted 2026-05-09 (AUDIT_PUNCH_LIST P2 #44b).
 */
export function RepairTemplateGrid({
  selectedTemplate,
  onSelect,
}: {
  selectedTemplate: string | null;
  onSelect: (template: RepairTemplate) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <View style={styles.section}>
      <TouchableOpacity
        accessibilityRole='button'
        accessibilityState={{ expanded }}
        accessibilityLabel='Repair templates'
        onPress={() => setExpanded((open) => !open)}
        style={styles.templateToggle}
      >
        <Ionicons name='copy-outline' color={me.brand2} size={20} />
        <Text style={styles.toggleLabel}>Use a repair template</Text>
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          color={me.brand2}
          size={18}
        />
      </TouchableOpacity>
      {expanded && (
        <View style={styles.templateGrid}>
          {REPAIR_TEMPLATES.map((template) => (
            <TouchableOpacity
              key={template.id}
              accessibilityRole='button'
              accessibilityState={{
                selected: selectedTemplate === template.id,
              }}
              accessibilityLabel={`Use ${template.title} template`}
              style={[
                styles.templateCard,
                selectedTemplate === template.id && styles.templateCardActive,
              ]}
              onPress={() => {
                onSelect(template);
                setExpanded(false);
              }}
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
              <View style={styles.templateCopy}>
                <Text style={styles.templateTitle}>{template.title}</Text>
                <Text style={styles.templateBudget}>
                  {template.description}
                </Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}
