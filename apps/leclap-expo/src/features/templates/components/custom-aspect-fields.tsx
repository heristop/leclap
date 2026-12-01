// The two integers of a custom `global.aspect` "W:H". Each valid pair is saved as it is typed; an invalid one keeps
// the last valid aspect and shows the engine's own verdict (aspect_invalid / aspect_out_of_range) inline.
import React, { useRef, useState } from 'react';
import { View, Text, TextInput, StyleSheet } from 'react-native';
import type { TFunction } from 'i18next';
import { ASPECT_LIMITS, type AspectCode } from 'ffmpeg-video-composer/src/core/aspect.ts';
import { colors, spacing, typography } from '@/src/styles/theme';
import {
  aspectInputError,
  aspectPartsOf,
  commitAspectDraft,
  createAspectDraftStore,
  createPairFocus,
  type PairFocus,
  type AspectDraft,
  type EditorState,
} from '../model/templateEditorModel';

interface ViewProps {
  t: TFunction<'editor'>;
  width: string;
  height: string;
  error: AspectCode | undefined;
  onWidth: (value: string) => void;
  onHeight: (value: string) => void;
  // Saves the pair when focus leaves it or on Done: never per keystroke, never between W and H.
  pair?: PairFocus;
}

// Focus, blur and Done of either field, routed through the pair so W to H never commits.
const pairProps = (pair: PairFocus | undefined) => ({
  onFocus: pair?.focus,
  onBlur: pair?.blur,
  onSubmitEditing: pair?.submit,
});

export const CustomAspectFieldsView = ({ t, width, height, error, onWidth, onHeight, pair }: ViewProps) => (
  <View style={styles.wrap}>
    <View style={styles.row}>
      <TextInput
        testID="aspect-width"
        accessibilityHint={error ? t(`orientation.aspectError.${error}`, { max: ASPECT_LIMITS.maxTerm }) : undefined}
        {...pairProps(pair)}
        returnKeyType="done"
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
        accessibilityHint={error ? t(`orientation.aspectError.${error}`, { max: ASPECT_LIMITS.maxTerm }) : undefined}
        {...pairProps(pair)}
        returnKeyType="done"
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

// Typed pairs that are not saved yet (refused, or pending), kept so a screen remount does not lose them.
const drafts = createAspectDraftStore();

/** Forgets a template's unsaved pair: a format pick or a fresh Custom choice starts from the saved ratio. */
export const clearAspectDraft = (id: string): void => {
  drafts.clear(id);
};

export const CustomAspectFields = ({ state, t, onPatch }: FieldsProps) => {
  const [savedWidth, savedHeight] = aspectPartsOf(state);
  const kept = drafts.get(state.id, state.aspect);
  const [draft, setDraft] = useState<AspectDraft>(kept ?? { width: savedWidth, height: savedHeight });
  const [failed, setFailed] = useState(kept !== null && aspectInputError(kept.width, kept.height) !== undefined);
  const [seen, setSeen] = useState(state.aspect);

  // The aspect changed from outside (an import, a format pick and back): show it.
  if (state.aspect !== seen) {
    setSeen(state.aspect);
    setDraft({ width: savedWidth, height: savedHeight });
    setFailed(false);
    drafts.clear(state.id);
  }

  const edit = (next: AspectDraft) => {
    setDraft(next);
    drafts.set(state.id, state.aspect, next);
  };

  const commit = () => {
    const result = commitAspectDraft(state, draft);

    setFailed(result.error !== undefined);

    if (result.error) return;

    drafts.clear(state.id);

    if (!result.patch) return;

    const [width, height] = String(result.patch.aspect).split(':');

    setSeen(result.patch.aspect);
    setDraft({ width, height });
    onPatch(result.patch);
  };

  // The pair commits the latest draft, whenever its deferred blur lands.
  const commitRef = useRef(commit);
  commitRef.current = commit;
  const [pair] = useState(() =>
    createPairFocus(() => {
      commitRef.current();
    })
  );

  return (
    <CustomAspectFieldsView
      t={t}
      width={draft.width}
      height={draft.height}
      error={failed ? aspectInputError(draft.width, draft.height)?.code : undefined}
      onWidth={(width) => {
        edit({ ...draft, width });
      }}
      onHeight={(height) => {
        edit({ ...draft, height });
      }}
      pair={pair}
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
