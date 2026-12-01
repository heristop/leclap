// The builder's format picker: the seven named formats as an even grid of equal-width tiles (two columns on a
// phone, four from tablet widths), each with the frame glyph and its full label on up to two lines, so nothing
// truncates in any locale. Selected and unselected tiles share the same border and padding; only colours change.
// Radio semantics and a 52pt minimum height keep it accessible.
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { Icon } from '@/src/components/ui/Icon';
import { colors, spacing, typography } from '@/src/styles/theme';
import { FORMAT_CHOICES, FORMAT_ICON } from '../orientationMeta';
import type { FrameFormat } from '../model/templateEditorModel';

const TABLET_WIDTH = 700;
const GAP = 8;

interface FormatPickerProps {
  label: string;
  // The chosen named format; ignored while a custom aspect is active.
  value: FrameFormat | undefined;
  labelOf: (format: FrameFormat) => string;
  onChange: (format: FrameFormat) => void;
  // The Custom tile: opens the W and H fields, selected while a custom `global.aspect` is saved.
  customLabel: string;
  customActive: boolean;
  onCustom: () => void;
}

export const FormatPicker = ({
  label,
  value,
  labelOf,
  onChange,
  customLabel,
  customActive,
  onCustom,
}: FormatPickerProps) => {
  const { width } = useWindowDimensions();
  const cell = { width: `${100 / (width >= TABLET_WIDTH ? 4 : 2)}%` } as const;

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.grid} accessibilityRole="radiogroup">
        {FORMAT_CHOICES.map((format) => {
          const active = format === value && !customActive;
          const tint = active ? '#fff' : colors.textSecondary;

          return (
            <View key={format} style={[styles.cell, cell]}>
              <TouchableOpacity
                testID={`format-${format}`}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                accessibilityLabel={labelOf(format)}
                onPress={() => {
                  onChange(format);
                }}
                style={[styles.tile, active && styles.tileActive]}
              >
                <Icon name={FORMAT_ICON[format]} size={18} color={tint} />
                <Text style={[styles.text, active && styles.textActive]} numberOfLines={2}>
                  {labelOf(format)}
                </Text>
              </TouchableOpacity>
            </View>
          );
        })}
        <View style={[styles.cell, cell]}>
          <TouchableOpacity
            testID="format-custom"
            accessibilityRole="radio"
            accessibilityState={{ selected: customActive }}
            accessibilityLabel={customLabel}
            onPress={onCustom}
            style={[styles.tile, customActive && styles.tileActive]}
          >
            <Icon name="square" size={18} color={customActive ? '#fff' : colors.textSecondary} />
            <Text style={[styles.text, customActive && styles.textActive]} numberOfLines={2}>
              {customLabel}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { marginTop: spacing.m },
  label: { ...typography.smallText, color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -GAP / 2, marginTop: GAP },
  cell: { padding: GAP / 2 },
  tile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    minHeight: 52,
    paddingHorizontal: spacing.m,
    paddingVertical: spacing.s,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.surface,
  },
  tileActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  text: { ...typography.caption, flexShrink: 1, color: colors.textSecondary },
  textActive: { color: '#fff' },
});
