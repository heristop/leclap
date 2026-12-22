// A collapsible advanced-options row: a tappable header (icon + title + chevron) that reveals its
// children. Keeps each scene card tidy — the basics stay visible, the depth is one tap away. The
// chevron turns over `fast` with ease-out-expo and the body settles in with a short fade, the RN twin
// of the web panel-swap; the card's layout transition (ScenesStep) glides the cards below.
import React, { useEffect, useState, type ReactNode } from 'react';
import { Text, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Icon, type IconName } from '@/src/components/ui/Icon';
import { PressableScale } from '@/src/components/kinetic/pressable-scale';
import { useMotionPreferences } from '@/src/hooks/use-motion-preferences';
import { colors, spacing, typography } from '@/src/styles/theme';
import { motion } from '@/src/styles/motion';

const EASE_OUT_EXPO = Easing.bezier(0.16, 1, 0.3, 1);
// Chosen from the live preference like the scene cards' transitions: none at all under reduce motion.
const BODY_IN = FadeIn.duration(motion.duration.fast).reduceMotion(ReduceMotion.Never);
const BODY_OUT = FadeOut.duration(motion.duration.instant).reduceMotion(ReduceMotion.Never);

interface DisclosureProps {
  title: string;
  icon: IconName;
  defaultOpen?: boolean;
  children: ReactNode;
}

export const Disclosure = ({ title, icon, defaultOpen = false, children }: DisclosureProps) => {
  const [open, setOpen] = useState(defaultOpen);
  const { reducedMotion, appActive } = useMotionPreferences();
  const animate = !reducedMotion && appActive;
  const turn = useSharedValue(defaultOpen ? 1 : 0);

  useEffect(() => {
    const target = open ? 1 : 0;
    turn.set(animate ? withTiming(target, { duration: motion.duration.fast, easing: EASE_OUT_EXPO }) : target);
  }, [open, animate, turn]);

  const chevronStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get() * 180}deg` }] }));

  return (
    <View style={styles.wrap}>
      <PressableScale
        scaleTo={0.98}
        haptic="selection"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={title}
        onPress={() => {
          setOpen((o) => !o);
        }}
        style={styles.header}
      >
        <Icon name={icon} size={16} color={colors.primary} />
        <Text style={styles.title}>{title}</Text>
        <Animated.View style={chevronStyle}>
          <Icon name="chevron-down" size={16} color={colors.textSecondary} />
        </Animated.View>
      </PressableScale>
      {open ? (
        <Animated.View
          entering={animate ? BODY_IN : undefined}
          exiting={animate ? BODY_OUT : undefined}
          style={styles.body}
        >
          {children}
        </Animated.View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { marginTop: spacing.s, borderTopWidth: 1, borderTopColor: colors.divider },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.s, minHeight: 44 },
  title: { ...typography.button, color: colors.text, flex: 1 },
  body: { paddingBottom: spacing.s },
});
