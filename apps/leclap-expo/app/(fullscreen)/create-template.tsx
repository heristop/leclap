import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Alert,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { triggerHaptic } from '@/src/hooks/use-haptic-press';
import Button from '@/src/components/ui/Button';
import { colors, spacing, typography, FORM_MAX_WIDTH } from '@/src/styles/theme';
import { useUserTemplateStore, type UserTemplate } from '@/src/stores/useUserTemplateStore';
import { TransitionSheet } from '@/src/features/templates/components/TransitionSheet';
import { OverlayPositioner } from '@/src/features/templates/components/OverlayPositioner';
import { StyleAudioStep } from '@/src/features/templates/components/StyleAudioStep';
import {
  InfoStep,
  ScenesStep,
  SceneTimeline,
  activeSceneIndex,
} from '@/src/features/templates/components/WizardStepViews';
import { EditorHeader } from '@/src/features/templates/components/editor-header';
import { useEditorHistory } from '@/src/features/templates/components/useEditorHistory';
import { exportTemplate, importTemplate, previewRender } from '@/src/features/templates/components/editorIO';
import sampleClip from '../../assets/sample.mp4';
import { STEP_TITLE_KEY, saveBlocker } from '@/src/features/templates/components/wizardSteps';
import {
  buildDescriptor,
  newSection,
  newOverlay,
  toEditorState,
  reorderSection,
  duplicateSection,
  formatOf,
  setTransitionAfter,
  patchLayers,
  type EditorSection,
  type EditorState,
  type EditableTemplate,
  type TextOverlay,
} from '@/src/features/templates/model/templateEditorModel';
import type { TemplateDescriptor } from '@/src/types';

// The on-device store keeps templates under the app-local descriptor type, while the shared editor
// model speaks the core descriptor type. They are structurally identical for what the editor
// reads/writes; this adapter bridges a stored UserTemplate into the shared EditableTemplate shape.
const toEditable = (template: UserTemplate | undefined): EditableTemplate | null =>
  template ? { ...template, descriptor: template.descriptor as EditableTemplate['descriptor'] } : null;

type VideoSection = Extract<EditorSection, { kind: 'video' }>;

// A scene counts as "in view" once its card's top comes within this distance of the scroll top.
const SCENE_LEAD = 48;

// Export shares the descriptor JSON; import picks a .json, validates it, and replaces the state
// (a single history entry). Cancel is a no-op; a bad file alerts. Lifted out so the wizard hook
// stays under its statement budget.
function makeTemplateIO(state: EditorState, setState: (s: EditorState) => void, t: TFunction<'editor'>) {
  return {
    onExport: () => {
      exportTemplate(state).catch(() => {});
    },
    onImport: () => {
      importTemplate(state)
        .then((imported) => {
          if (!imported) return;

          setState(imported.state);

          if (imported.resolutionClamped) Alert.alert(t('importClamped.title'), t('importClamped.description'));

          triggerHaptic('success');
        })
        .catch(() => {
          triggerHaptic('error');
          Alert.alert(t('importError.title'), t('importError.description'));
        });
    },
  };
}

// All wizard state + the pure-op mutators, lifted out of the screen so the component stays small.
// Every section edit flows through the shared pure ops — never mutating EditorState in place.
function useTemplateWizard(t: TFunction<'editor'>) {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const getById = useUserTemplateStore((s) => s.getById);
  const save = useUserTemplateStore((s) => s.save);

  const { state, setState, undo, redo, canUndo, canRedo } = useEditorHistory(() =>
    toEditorState(toEditable(id ? getById(id) : undefined))
  );
  const [transitionIndex, setTransitionIndex] = useState<number | null>(null);
  const [overlayIndex, setOverlayIndex] = useState<number | null>(null);
  // Which text overlay within the section's overlays[] is open in the positioner (a section can carry
  // several). Editing at length appends a fresh overlay first, so the "Add text" affordance reuses this.
  const [overlayLayer, setOverlayLayer] = useState(0);

  const patch = (p: Partial<EditorState>) => {
    setState((s) => ({ ...s, ...p }));
  };

  const patchSection = (i: number, p: Partial<EditorSection>) => {
    setState((s) => ({
      ...s,
      sections: s.sections.map((sec, idx) => (idx === i ? ({ ...sec, ...p } as EditorSection) : sec)),
    }));
  };

  const onSave = () => {
    const blocker = saveBlocker(state);

    if (blocker) {
      triggerHaptic('warning');
      Alert.alert(t('alerts.almostThere'), t(blocker.messageKey));

      return;
    }

    save({
      id: state.id,
      name: state.name.trim(),
      description: state.description.trim(),
      orientation: state.orientation,
      descriptor: buildDescriptor(state) as TemplateDescriptor,
    });
    triggerHaptic('success');
    router.back();
  };

  const close = () => {
    router.back();
  };

  const openOverlay = (i: number, layer: number) => {
    const target = state.sections[i];

    if (target.kind !== 'video') return;

    // Editing past the end (the "Add text" affordance) appends a fresh overlay to edit.
    if (layer >= target.overlays.length) patchSection(i, { overlays: [...target.overlays, newOverlay()] });

    setOverlayIndex(i);
    setOverlayLayer(layer);
  };

  const transitionSection = transitionIndex === null ? undefined : state.sections[transitionIndex];
  const transitionValue =
    transitionSection && transitionSection.kind !== 'music'
      ? (transitionSection as VideoSection).transitionAfter
      : undefined;
  const overlaySection = overlayIndex === null ? undefined : state.sections[overlayIndex];
  const overlay: TextOverlay | undefined =
    overlaySection?.kind === 'video' ? overlaySection.overlays[overlayLayer] : undefined;

  const io = makeTemplateIO(state, setState, t);

  return {
    state,
    setState,
    patch,
    patchSection,
    transitionIndex,
    setTransitionIndex,
    transitionValue,
    overlaySection,
    overlayIndex,
    setOverlayIndex,
    overlayLayer,
    overlay,
    onSave,
    close,
    openOverlay,
    undo,
    redo,
    canUndo,
    canRedo,
    ...io,
  };
}

export default function CreateTemplateScreen() {
  const { t } = useTranslation('editor');
  const router = useRouter();
  const [rendering, setRendering] = useState(false);
  const {
    state,
    setState,
    patch,
    patchSection,
    transitionIndex,
    setTransitionIndex,
    transitionValue,
    overlaySection,
    overlayIndex,
    setOverlayIndex,
    overlayLayer,
    overlay,
    onSave,
    close,
    openOverlay,
    undo,
    redo,
    canUndo,
    canRedo,
    onImport,
    onExport,
  } = useTemplateWizard(t);

  // Timeline → scroll a scene card into view. Each card reports its y within the Scenes block; the block
  // reports its own offset in the scroll content, so absolute target = block offset + card y.
  const scrollRef = useRef<ScrollView>(null);
  const scenesRootY = useRef(0);
  const sectionYs = useRef<(number | undefined)[]>([]);
  // The scene in view, marked on the timeline. A tap sets it at once and hands the scroll to the
  // program; scrolling follows it again from the user's next drag (and its momentum), so the animated
  // scroll a tap starts cannot overrule the tap.
  const [activeScene, setActiveScene] = useState(0);
  const userScrolling = useRef(false);
  const scrollToSection = (i: number) => {
    userScrolling.current = false;
    setActiveScene(i);
    scrollRef.current?.scrollTo({ y: scenesRootY.current + (sectionYs.current[i] ?? 0), animated: true });
  };
  const followScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!userScrolling.current) return;

    const tops = sectionYs.current
      .slice(0, state.sections.length)
      .map((y) => (y === undefined ? undefined : scenesRootY.current + y));
    setActiveScene(activeSceneIndex(tops, e.nativeEvent.contentOffset.y, SCENE_LEAD));
  };
  const startUserScroll = () => {
    userScrolling.current = true;
  };

  // Compile the draft on-device with placeholder clips, then open the shared preview screen — the
  // Expo twin of the web "Test render". The button's own spinner covers the wait.
  const onPreview = () => {
    if (rendering) return;

    setRendering(true);
    previewRender(state, sampleClip)
      .then((result) => {
        if (result.success && result.outputUri) {
          router.push({
            pathname: '/(fullscreen)/preview',
            params: { videoUri: result.outputUri, orientation: state.orientation },
          });

          return;
        }

        triggerHaptic('error');
        Alert.alert(t('previewError.title'), result.error ?? t('previewError.description'));
      })
      .catch(() => {
        triggerHaptic('error');
        Alert.alert(t('previewError.title'), t('previewError.description'));
      })
      .finally(() => {
        setRendering(false);
      });
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={{ flex: 1, width: '100%', maxWidth: FORM_MAX_WIDTH, alignSelf: 'center' }}>
        <EditorHeader
          t={t}
          canUndo={canUndo}
          canRedo={canRedo}
          onClose={close}
          onUndo={undo}
          onRedo={redo}
          onImport={onImport}
          onExport={onExport}
        />

        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          scrollEventThrottle={32}
          onScroll={followScroll}
          onScrollBeginDrag={startUserScroll}
        >
          <Text style={styles.sectionHeading}>{t(STEP_TITLE_KEY.info)}</Text>
          <InfoStep state={state} t={t} onPatch={patch} />

          <Text style={styles.sectionHeading}>{t(STEP_TITLE_KEY.scenes)}</Text>
          <SceneTimeline state={state} t={t} activeIndex={activeScene} onSelect={scrollToSection} />
          <View
            onLayout={(e) => {
              scenesRootY.current = e.nativeEvent.layout.y;
            }}
          >
            <ScenesStep
              state={state}
              t={t}
              onSectionLayout={(i, y) => {
                sectionYs.current[i] = y;
              }}
              onPatchSection={patchSection}
              onLayers={(i, layers) => {
                setState((s) => patchLayers(s, i, layers));
              }}
              onRemove={(i) => {
                setState((s) => ({ ...s, sections: s.sections.filter((_, idx) => idx !== i) }));
              }}
              onDuplicate={(i) => {
                setState((s) => duplicateSection(s, i));
              }}
              onMove={(i, dir) => {
                setState((s) => reorderSection(s, i, i + dir));
              }}
              onAdd={(kind) => {
                setState((s) => ({ ...s, sections: [...s.sections, newSection(kind)] }));
              }}
              onOpenTransition={setTransitionIndex}
              onEditOverlay={openOverlay}
            />
          </View>

          <Text style={styles.sectionHeading}>{t(STEP_TITLE_KEY.style)}</Text>
          <StyleAudioStep state={state} t={t} onPatch={patch} />

          <View style={{ height: spacing.xl }} />
        </ScrollView>

        <View style={styles.footer} testID="save-template">
          <View style={styles.footerRow}>
            <View style={styles.footerCol}>
              <Button
                variant="secondary"
                size="large"
                icon="play"
                fullWidth
                loading={rendering}
                disabled={rendering}
                onPress={onPreview}
              >
                {t('preview')}
              </Button>
            </View>
            <View style={styles.footerCol}>
              <Button
                variant="primary"
                size="large"
                icon="save"
                fullWidth
                haptic="medium"
                disabled={rendering}
                onPress={onSave}
              >
                {t('save')}
              </Button>
            </View>
          </View>
        </View>

        <TransitionSheet
          visible={transitionIndex !== null}
          t={t}
          transition={transitionValue}
          onClose={() => {
            setTransitionIndex(null);
          }}
          onChange={(transition) => {
            if (transitionIndex !== null) setState((s) => setTransitionAfter(s, transitionIndex, transition));
          }}
        />

        <OverlayPositioner
          visible={overlayIndex !== null && overlay !== undefined}
          overlay={overlay}
          orientation={state.orientation}
          format={formatOf(state)}
          variables={state.globalVariables.map((v) => v.name).filter((name) => name.trim() !== '')}
          t={t}
          onClose={() => {
            setOverlayIndex(null);
          }}
          onChange={(next) => {
            if (overlayIndex === null || overlaySection?.kind !== 'video') return;

            patchSection(overlayIndex, {
              overlays: overlaySection.overlays.map((o, idx) => (idx === overlayLayer ? next : o)),
            });
          }}
          onRemove={() => {
            if (overlayIndex === null || overlaySection?.kind !== 'video') return;

            patchSection(overlayIndex, { overlays: overlaySection.overlays.filter((_, idx) => idx !== overlayLayer) });
            setOverlayIndex(null);
          }}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { padding: spacing.m },
  sectionHeading: { ...typography.title, color: colors.text, marginTop: spacing.l, marginBottom: spacing.s },
  footer: {
    padding: spacing.m,
    paddingBottom: spacing.l,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.surface,
  },
  footerRow: { flexDirection: 'row', gap: spacing.s },
  footerCol: { flex: 1 },
});
