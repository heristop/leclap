// A bottom sheet built on RN Modal (no @gorhom/bottom-sheet in the app). Dismissible via the
// backdrop, the header's close button, or the hardware back button. Content scrolls.
//
// Motion is ours, not the Modal's: the Modal presents without animation and stays up while the panel
// springs in (motion.spring.sheet, the web BottomSheet's spring) over a fading scrim, and while it
// leaves (220 ms ease-in, down the path it came). The Modal unmounts from the exit animation's own
// completion callback, never from a timer. Reduce motion: a short cross-fade only.
import React, { useState, type ReactNode } from 'react';
import { Modal, View, Text, TouchableWithoutFeedback, ScrollView, StyleSheet } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, ReduceMotion, SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Icon } from '@/src/components/ui/Icon';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useMotionPreferences } from '@/src/hooks/use-motion-preferences';
import { PressableScale } from '@/src/components/kinetic/pressable-scale';
import { useTranslation } from 'react-i18next';
import { colors, radii, spacing, typography } from '@/src/styles/theme';
import { motion } from '@/src/styles/motion';

const EASE_IN = Easing.bezier(0.4, 0, 1, 1);
const SHEET_EXIT_MS = 220;
const { sheet } = motion.spring;

// The transitions are chosen from the live preference, so they never defer to the system again.
const PANEL_IN = SlideInDown.springify()
  .stiffness(sheet.stiffness)
  .damping(sheet.damping)
  .mass(sheet.mass)
  .reduceMotion(ReduceMotion.Never);
const SCRIM_IN = FadeIn.duration(motion.duration.base).reduceMotion(ReduceMotion.Never);
const SCRIM_OUT = FadeOut.duration(motion.duration.fast).reduceMotion(ReduceMotion.Never);
const STILL_IN = FadeIn.duration(150).reduceMotion(ReduceMotion.Never);
const STILL_OUT_MS = 120;

const panelExit = (reduced: boolean, onExited: () => void) => {
  const base = reduced ? FadeOut.duration(STILL_OUT_MS) : SlideOutDown.duration(SHEET_EXIT_MS).easing(EASE_IN);

  return base.reduceMotion(ReduceMotion.Never).withCallback(() => {
    'worklet';
    scheduleOnRN(onExited);
  });
};

interface SheetProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}

export const Sheet = ({ visible, title, onClose, children }: SheetProps) => {
  const { reducedMotion, appActive } = useMotionPreferences();
  const reduced = reducedMotion || !appActive;
  const { t } = useTranslation('preview');
  // The Modal stays presented until the panel's exit has played. Opening mounts it during render.
  const [mounted, setMounted] = useState(visible);

  if (visible && !mounted) setMounted(true);

  const onExited = () => {
    setMounted(false);
  };

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose}>
      {visible ? (
        <Animated.View
          entering={reduced ? STILL_IN : SCRIM_IN}
          exiting={reduced ? FadeOut.duration(STILL_OUT_MS).reduceMotion(ReduceMotion.Never) : SCRIM_OUT}
          style={StyleSheet.absoluteFill}
        >
          <TouchableWithoutFeedback onPress={onClose} accessibilityLabel={t('sheet.dismiss')}>
            <View style={styles.backdrop} />
          </TouchableWithoutFeedback>
        </Animated.View>
      ) : null}
      <SafeAreaProvider pointerEvents="box-none">
        <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeFrame} pointerEvents="box-none">
          {visible ? (
            <Animated.View
              entering={reduced ? STILL_IN : PANEL_IN}
              exiting={panelExit(reduced, onExited)}
              style={styles.panel}
            >
              <SafeAreaView edges={['bottom']} accessibilityViewIsModal style={styles.sheet}>
                <View style={styles.handle} />
                <View style={styles.header}>
                  <Text style={styles.title}>{title}</Text>
                  <PressableScale
                    onPress={onClose}
                    accessibilityRole="button"
                    accessibilityLabel={t('sheet.close')}
                    style={styles.closeBtn}
                    scaleTo={0.9}
                    haptic={false}
                  >
                    <Icon name="x" size={22} color={colors.textSecondary} />
                  </PressableScale>
                </View>
                <ScrollView
                  contentContainerStyle={styles.body}
                  keyboardShouldPersistTaps="handled"
                  automaticallyAdjustKeyboardInsets
                >
                  {children}
                </ScrollView>
              </SafeAreaView>
            </Animated.View>
          ) : null}
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim },
  safeFrame: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  panel: { width: '100%', maxWidth: 640, maxHeight: '82%', alignSelf: 'center' },
  sheet: {
    flexShrink: 1,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii['2xl'],
    borderTopRightRadius: radii['2xl'],
    paddingBottom: spacing.xl,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 6,
    borderRadius: radii.full,
    backgroundColor: colors.divider,
    marginTop: spacing.s,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.l,
    paddingTop: spacing.s,
    paddingBottom: spacing.s,
  },
  title: { ...typography.subtitle, color: colors.text, flex: 1 },
  closeBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: spacing.l },
});
