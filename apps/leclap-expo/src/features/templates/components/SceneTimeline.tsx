// A proportional overview strip of the template's scenes: each scene is a cell whose width tracks its
// duration, tinted by kind (color scenes show their colour). Tapping a cell scrolls its card into view;
// the cell of the scene in view carries the active state (brand top bar, primary border and tint), the
// same answer to "where am I" as the web SceneCell. Purely a navigation aid: no reorder here, the cards
// have up/down controls.
import React, { useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Animated, {
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import type { TFunction } from 'i18next';
import { Icon, type IconName } from '@/src/components/ui/Icon';
import { PressableScale } from '@/src/components/kinetic/pressable-scale';
import { useMotionPreferences } from '@/src/hooks/use-motion-preferences';
import { colors, radii, spacing, typography, withAlpha } from '@/src/styles/theme';
import { gradientDir, gradients } from '@/src/styles/gradients';
import { motion } from '@/src/styles/motion';
import { isVisualKind } from './wizardSteps';
import type { EditorSection, EditorState } from '../model/templateEditorModel';

const KIND_ICON: Record<EditorSection['kind'], IconName> = {
  video: 'video',
  form: 'type',
  color: 'palette',
  music: 'music',
  image: 'image',
  partial: 'box',
};

const EASE_OUT_EXPO = Easing.bezier(0.16, 1, 0.3, 1);

// A visual scene's duration drives its cell width; non-visual scenes (form/music/partial) have no
// duration, so they get a fixed minimum so they stay tappable.
const durationOf = (section: EditorSection): number =>
  isVisualKind(section.kind) && 'duration' in section ? section.duration : 1;

const colorOf = (section: EditorSection): string | undefined =>
  section.kind === 'color' && 'color' in section ? section.color : undefined;

interface SceneCellProps {
  section: EditorSection;
  index: number;
  active: boolean;
  t: TFunction<'editor'>;
  onSelect: (index: number) => void;
}

// One scene cell. The border and fill cross over `fast` with ease-out-expo; the 1 pt border is always
// there (hairline when inactive), so turning active never shifts the layout.
const SceneCell = ({ section, index, active, t, onSelect }: SceneCellProps) => {
  const { reducedMotion, appActive } = useMotionPreferences();
  const animate = !reducedMotion && appActive;
  const progress = useSharedValue(active ? 1 : 0);
  const swatch = colorOf(section);
  const restFill = swatch ?? colors.surface;
  const activeFill = swatch ?? withAlpha(colors.primary, 0.1);

  useEffect(() => {
    const target = active ? 1 : 0;
    progress.set(animate ? withTiming(target, { duration: motion.duration.fast, easing: EASE_OUT_EXPO }) : target);
  }, [active, animate, progress]);

  const cellStyle = useAnimatedStyle(() => ({
    borderColor: interpolateColor(progress.get(), [0, 1], [colors.hairline, colors.primary]),
    backgroundColor: interpolateColor(progress.get(), [0, 1], [restFill, activeFill]),
  }));
  const barStyle = useAnimatedStyle(() => ({ opacity: progress.get() }));
  const ink = swatch ? colors.onPrimary : colors.primary;

  return (
    <PressableScale
      onPress={() => {
        onSelect(index);
      }}
      scaleTo={0.96}
      haptic="selection"
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={t('timeline.goTo', { n: index + 1 })}
      style={[styles.cellHit, { flexGrow: durationOf(section) }]}
    >
      <Animated.View style={[styles.cell, cellStyle]}>
        <Animated.View style={[styles.topBar, barStyle]} pointerEvents="none">
          <LinearGradient colors={[...gradients.brand]} {...gradientDir.horizontal} style={StyleSheet.absoluteFill} />
        </Animated.View>
        <Icon name={KIND_ICON[section.kind]} size={12} color={ink} />
        <Text style={[styles.cellNum, { color: ink }]}>{index + 1}</Text>
      </Animated.View>
    </PressableScale>
  );
};

interface SceneTimelineProps {
  state: EditorState;
  t: TFunction<'editor'>;
  // The scene in view (or the last one tapped); its cell carries the active state.
  activeIndex: number;
  onSelect: (index: number) => void;
}

export const SceneTimeline = ({ state, t, activeIndex, onSelect }: SceneTimelineProps) => {
  if (state.sections.length < 2) return null;

  return (
    <View style={styles.strip} accessibilityRole="tablist" accessibilityLabel={t('timeline.label')}>
      {state.sections.map((section, i) => (
        <SceneCell key={i} section={section} index={i} active={i === activeIndex} t={t} onSelect={onSelect} />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.s },
  cellHit: { flexBasis: 0, minWidth: 32 },
  cell: {
    minHeight: 44,
    borderRadius: radii.lg,
    borderWidth: 1,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, height: 2 },
  cellNum: { ...typography.smallText, fontWeight: '700' },
});
