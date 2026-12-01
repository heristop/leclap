// The two integers of a custom `global.aspect` "W:H". Each valid pair is saved as it is typed; an invalid one keeps
// the last valid aspect and shows the engine's own verdict (aspect_invalid / aspect_out_of_range) inline.
import React, { useState } from 'react';
import { View, Text, TextInput, StyleSheet } from 'react-native';
import type { TFunction } from 'i18next';
import { ASPECT_LIMITS, type AspectCode } from 'ffmpeg-video-composer/src/core/aspect.ts';
import { colors, spacing, typography } from '@/src/styles/theme';
import { aspectInputError, aspectPartsOf, aspectPatch, type EditorState } from '../model/templateEditorModel';

interface ViewProps {
  t: TFunction<'editor'>;
  width: string;
  height: string;
  error: AspectCode | undefined;
  onWidth: (value: string) => void;
  onHeight: (value: string) => void;
}

export const CustomAspectFieldsView = ({ t, width, height, error, onWidth, onHeight }: ViewProps) => (
  <View style={styles.wrap}>
    <View style={styles.row}>
      <TextInput
        testID="aspect-width"
        accessibilityLabel={t('orientation.customWidth')}
        style={[styles.input, error ? styles.inputError : null]}
        value={width}
        onChangeText={onWidth}
        keyboardType="number-pad"
        maxLength={4}
        selectTextOnFocus
      />
      <Text style={styles.colon}>:</Text>
      <TextInput
        testID="aspect-height"
        accessibilityLabel={t('orientation.customHeight')}
        style={[styles.input, error ? styles.inputError : null]}
        value={height}
        onChangeText={onHeight}
        keyboardType="number-pad"
        maxLength={4}
        selectTextOnFocus
      />
    </View>
    <Text style={styles.hint}>{t('orientation.customHint')}</Text>
    {error ? (
      <Text testID="aspect-error" accessibilityRole="alert" style={styles.error}>
        {t(`orientation.aspectError.${error}`, { max: ASPECT_LIMITS.maxTerm })}
      </Text>
    ) : null}
  </View>
);

interface FieldsProps {
  state: EditorState;
  t: TFunction<'editor'>;
  onPatch: (p: Partial<EditorState>) => void;
}

export const CustomAspectFields = ({ state, t, onPatch }: FieldsProps) => {
  const [initialWidth, initialHeight] = aspectPartsOf(state);
  const [draft, setDraft] = useState({ width: initialWidth, height: initialHeight });
  const [seen, setSeen] = useState(state.aspect);

  // The aspect changed from outside (an import, a format pick and back): show it.
  if (state.aspect !== seen) {
    setSeen(state.aspect);
    setDraft({ width: initialWidth, height: initialHeight });
  }

  const edit = (next: { width: string; height: string }) => {
    setDraft(next);

    if (aspectInputError(next.width, next.height)) return;

    const saved = aspectPatch(next.width, next.height);

    setSeen(saved.aspect);
    onPatch(saved);
  };

  return (
    <CustomAspectFieldsView
      t={t}
      width={draft.width}
      height={draft.height}
      error={aspectInputError(draft.width, draft.height)?.code}
      onWidth={(width) => {
        edit({ ...draft, width });
      }}
      onHeight={(height) => {
        edit({ ...draft, height });
      }}
    />
  );
};

const styles = StyleSheet.create({
  wrap: { marginTop: spacing.s },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.s },
  input: {
    ...typography.body,
    flex: 1,
    textAlign: 'center',
    color: colors.text,
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.divider,
    paddingHorizontal: spacing.m,
    paddingVertical: spacing.s,
  },
  inputError: { borderColor: colors.error },
  colon: { ...typography.body, color: colors.textSecondary },
  hint: { ...typography.smallText, color: colors.textSecondary, marginTop: spacing.s },
  error: { ...typography.smallText, color: colors.error, marginTop: spacing.xs },
});
