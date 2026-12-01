// The Info and Scenes wizard-step views, split out of the create-template screen to keep it small.
// They take typed callbacks and never mutate EditorState — the screen applies edits through the
// shared pure ops. The Style & Audio step lives in StyleAudioStep.tsx.
import React from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import type { TFunction } from 'i18next';
import { Icon, type IconName } from '@/src/components/ui/Icon';
import { colors, spacing, typography, withAlpha } from '@/src/styles/theme';
import { SceneCard } from './SceneCard';
import { EXPERIMENTAL_RESOLUTIONS, exportResolutionsFor, fourKFits } from '../orientationMeta';
import { FormatPicker } from './FormatPicker';
import { CustomAspectFields, clearAspectDraft } from './custom-aspect-fields';
import { Segmented } from './EditorControls';
// Re-exported so the create-template screen imports all scene-step views from one module (keeps its
// dependency count in check).
export { SceneTimeline } from './SceneTimeline';
import { lastVisualIndex } from './wizardSteps';
import {
  aspectPartsOf,
  aspectPatch,
  defaultCountdownFor,
  formatOf,
  formatPatch,
  authoredKeyOf,
  resolutionOf,
  frameKeyOf,
  SECTION_LABELS,
  SECTION_KINDS,
  type EditorSection,
  type EditorState,
  type BackgroundLayer,
} from '../model/templateEditorModel';

// The export resolution picker. 4K (Android) is offered only for a frame OpenH264 opens; a template already
// at 4K whose frame is too wide shows, and renders at, 1080p, with the reason below.
const ResolutionControl = ({ state, t, onPatch }: InfoStepProps) => {
  const frame = frameKeyOf(state);
  const offered = exportResolutionsFor(Platform.OS, frame);
  const tooWide = Platform.OS === 'android' && !fourKFits(frame);
  const chosen = resolutionOf(state);
  const shown = offered.includes(chosen) ? chosen : '1080p';
  const hint = (() => {
    if (tooWide) return t('orientation.resolution4kTooWide');

    if (isExperimental(shown)) return t('orientation.resolutionExperimental');

    return t('orientation.resolutionHelp');
  })();

  return (
    <>
      <Segmented
        label={t('orientation.resolution')}
        value={shown}
        options={offered.map((value) => ({ value, label: resolutionLabel(value, t) }))}
        onChange={(resolution) => {
          onPatch({ resolution });
        }}
      />
      <Text style={styles.hint}>{hint}</Text>
    </>
  );
};

const isExperimental = (resolution: string): boolean =>
  (EXPERIMENTAL_RESOLUTIONS as readonly string[]).includes(resolution);

// "4K" and "720p" are not words, so only the experimental choice carries a (translated) tag.
const resolutionLabel = (resolution: string, t: TFunction): string =>
  isExperimental(resolution) ? t('orientation.resolutionBeta', { resolution: resolution.toUpperCase() }) : resolution;

type VideoSection = Extract<EditorSection, { kind: 'video' }>;

const KIND_ICON: Record<EditorSection['kind'], IconName> = {
  video: 'video',
  form: 'type',
  color: 'palette',
  music: 'music',
  image: 'image',
  partial: 'box',
};

interface InfoStepProps {
  state: EditorState;
  t: TFunction<'editor'>;
  onPatch: (p: Partial<EditorState>) => void;
}

export const InfoStep = ({ state, t, onPatch }: InfoStepProps) => (
  <View>
    <Text style={styles.label}>{t('name.label')}</Text>
    <TextInput
      testID="tpl-name"
      style={styles.input}
      value={state.name}
      onChangeText={(name) => {
        onPatch({ name });
      }}
      placeholder={t('name.placeholder')}
      placeholderTextColor={colors.textSecondary}
    />

    <Text style={[styles.label, { marginTop: spacing.l }]}>{t('description.label')}</Text>
    <TextInput
      testID="tpl-description"
      style={[styles.input, styles.inputMultiline]}
      value={state.description}
      onChangeText={(description) => {
        onPatch({ description });
      }}
      placeholder={t('description.placeholder')}
      placeholderTextColor={colors.textSecondary}
      multiline
    />

    <View style={{ marginTop: spacing.l }}>
      <FormatPicker
        label={t('orientation.label')}
        value={formatOf(state)}
        labelOf={(format) => t(`orientation.${format}`)}
        onChange={(format) => {
          clearAspectDraft(state.id);
          onPatch(formatPatch(state, format));
        }}
        customLabel={t('orientation.custom')}
        customActive={state.aspect !== undefined}
        onCustom={() => {
          if (state.aspect !== undefined) return;

          const [width, height] = aspectPartsOf(state);

          clearAspectDraft(state.id);
          onPatch(aspectPatch(width, height));
        }}
      />
      {state.aspect === undefined ? null : <CustomAspectFields state={state} t={t} onPatch={onPatch} />}

      <ResolutionControl state={state} t={t} onPatch={onPatch} />
    </View>

    <VariablesEditor state={state} t={t} onPatch={onPatch} />
  </View>
);

// Reusable {{ name }} → value pairs, inserted into any text field via the variable menu. Mirrors the
// web GlobalVariablesEditor; edits flow through onPatch so each change is one undoable step.
const VariablesEditor = ({ state, t, onPatch }: InfoStepProps) => {
  const { globalVariables } = state;

  const update = (i: number, p: Partial<EditorState['globalVariables'][number]>) => {
    onPatch({ globalVariables: globalVariables.map((v, idx) => (idx === i ? { ...v, ...p } : v)) });
  };

  return (
    <View style={{ marginTop: spacing.l }}>
      <Text style={styles.label}>{t('variables.label')}</Text>
      <Text style={styles.hint}>{t('variables.hint')}</Text>
      {globalVariables.map((variable, i) => (
        <View key={i} style={styles.varRow}>
          <TextInput
            style={[styles.input, styles.varInput]}
            value={variable.name}
            onChangeText={(name) => {
              update(i, { name });
            }}
            autoCapitalize="none"
            placeholder={t('variables.name')}
            placeholderTextColor={colors.textSecondary}
          />
          <TextInput
            style={[styles.input, styles.varInput]}
            value={variable.value}
            onChangeText={(value) => {
              update(i, { value });
            }}
            placeholder={t('variables.value')}
            placeholderTextColor={colors.textSecondary}
          />
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t('variables.remove', { n: i + 1 })}
            onPress={() => {
              onPatch({ globalVariables: globalVariables.filter((_, idx) => idx !== i) });
            }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Icon name="trash" size={18} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
      ))}
      <TouchableOpacity
        onPress={() => {
          onPatch({ globalVariables: [...globalVariables, { name: '', value: '' }] });
        }}
        style={styles.addInline}
      >
        <Icon name="plus" size={14} color={colors.primary} />
        <Text style={styles.addInlineText}>{t('variables.add')}</Text>
      </TouchableOpacity>
    </View>
  );
};

interface ScenesStepProps {
  state: EditorState;
  t: TFunction<'editor'>;
  onPatchSection: (i: number, p: Partial<EditorSection>) => void;
  onLayers: (i: number, layers: BackgroundLayer[]) => void;
  onRemove: (i: number) => void;
  onDuplicate: (i: number) => void;
  onMove: (i: number, dir: -1 | 1) => void;
  onAdd: (kind: EditorSection['kind']) => void;
  onOpenTransition: (i: number) => void;
  onEditOverlay: (sectionIndex: number, overlayIndex: number) => void;
  // Reports each scene card's y within this block so the timeline strip can scroll it into view.
  onSectionLayout?: (i: number, y: number) => void;
}

export const ScenesStep = (props: ScenesStepProps) => {
  const { state, t, onPatchSection, onLayers, onRemove, onDuplicate, onMove, onAdd, onOpenTransition, onEditOverlay } =
    props;
  const lastVisual = lastVisualIndex(state);
  // In-scope variable names insertable as `{{ name }}` tokens into titleCard/lowerThird text lines
  // (same set OverlayPositioner offers for text overlays).
  const variables = state.globalVariables.map((v) => v.name).filter((name) => name.trim() !== '');

  return (
    <View>
      {state.sections.map((section, i) => (
        <View
          key={i}
          onLayout={(e) => {
            props.onSectionLayout?.(i, e.nativeEvent.layout.y);
          }}
        >
          {/* The frame the pixels are authored in (the engine's own authoredOrientation). For an imported template
              with an orientation beside its aspect the engine letterboxes that frame into the aspect's; the phone
              previews draw the authored frame without the letterbox. Acceptable: Expo has no JSON import path, so
              the only way to such a state is a template shipped in the catalog, and positions stay exact. */}
          <SceneCard
            orientation={authoredKeyOf(state)}
            index={i}
            count={state.sections.length}
            section={section}
            t={t}
            variables={variables}
            defaultCountdownSeconds={defaultCountdownFor}
            onChange={(p) => {
              onPatchSection(i, p);
            }}
            onLayers={(layers) => {
              onLayers(i, layers);
            }}
            onRemove={() => {
              onRemove(i);
            }}
            onDuplicate={() => {
              onDuplicate(i);
            }}
            onMove={(dir) => {
              onMove(i, dir);
            }}
            onEditOverlay={(overlayIndex) => {
              onEditOverlay(i, overlayIndex);
            }}
          />
          {section.kind !== 'music' && i !== lastVisual ? (
            <TransitionConnector
              section={section}
              t={t}
              onPress={() => {
                onOpenTransition(i);
              }}
            />
          ) : null}
        </View>
      ))}

      <Text style={[styles.label, { marginTop: spacing.l }]}>{t('scenes.add')}</Text>
      <View style={styles.addRow}>
        {SECTION_KINDS.map((kind) => (
          <TouchableOpacity
            key={kind}
            testID={`add-${kind}`}
            onPress={() => {
              onAdd(kind);
            }}
            style={styles.addBtn}
          >
            <Icon name={KIND_ICON[kind]} size={16} color={colors.primary} />
            <Text style={styles.addBtnText}>{SECTION_LABELS[kind]}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
};

interface TransitionConnectorProps {
  section: EditorSection;
  t: TFunction<'editor'>;
  onPress: () => void;
}

// The tappable boundary between two scenes; shows the current transition (or "Cut").
const TransitionConnector = ({ section, t, onPress }: TransitionConnectorProps) => {
  const transition = section.kind === 'music' ? undefined : (section as VideoSection).transitionAfter;
  const label = transition ? `${transition.type} · ${transition.duration ?? 0.5}s` : t('transition.cut');

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`${t('transition.title')}: ${label}`}
      testID="open-transition"
      onPress={onPress}
      style={styles.connector}
    >
      <View style={styles.connectorLine} />
      <View style={styles.connectorChip}>
        <Icon name="arrow-up-down" size={13} color={colors.primary} />
        <Text style={styles.connectorText}>{label}</Text>
      </View>
      <View style={styles.connectorLine} />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  label: {
    ...typography.smallText,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    marginBottom: spacing.xs,
  },
  input: {
    ...typography.body,
    color: colors.text,
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.divider,
    paddingHorizontal: spacing.m,
    paddingVertical: spacing.s,
  },
  inputMultiline: { minHeight: 64, textAlignVertical: 'top' },
  hint: { ...typography.smallText, color: colors.textSecondary, marginBottom: spacing.s },
  varRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.s, marginBottom: spacing.s },
  varInput: { flex: 1 },
  addInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    minHeight: 36,
    paddingHorizontal: spacing.m,
    borderRadius: 999,
    backgroundColor: withAlpha(colors.primary, 0.08),
  },
  addInlineText: { ...typography.caption, color: colors.primary, fontWeight: '600' },
  segment: { flexDirection: 'row', gap: spacing.s },
  segmentItem: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.surface,
  },
  segmentItemActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  segmentText: { ...typography.caption, color: colors.textSecondary },
  segmentTextActive: { color: '#fff' },
  addRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.s, marginTop: spacing.s },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
    paddingHorizontal: spacing.m,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: withAlpha(colors.primary, 0.08),
  },
  addBtnText: { ...typography.caption, color: colors.primary, fontWeight: '600' },
  connector: { flexDirection: 'row', alignItems: 'center', gap: spacing.s, paddingVertical: spacing.xs },
  connectorLine: { flex: 1, height: 1, backgroundColor: colors.divider },
  connectorChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 32,
    paddingHorizontal: spacing.m,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.surface,
  },
  connectorText: { ...typography.smallText, color: colors.text, textTransform: 'capitalize' },
});
