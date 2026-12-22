import { useEffect, type ReactNode } from 'react';
import { Pressable, type AccessibilityRole, type Insets, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { motion } from '@/src/styles/motion';
import { pressInHaptic, useHapticPress, type HapticStyle } from '@/src/hooks/use-haptic-press';
import { useMotionPreferences } from '@/src/hooks/use-motion-preferences';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface PressableScaleProps {
  children: ReactNode;
  onPress?: () => void | Promise<void>;
  onLongPress?: () => void;
  scaleTo?: number;
  haptic?: HapticStyle;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityRole?: AccessibilityRole;
  accessibilityState?: { disabled?: boolean; selected?: boolean; checked?: boolean; expanded?: boolean };
  accessibilityHint?: string;
  // Extends the touch target past the visual bounds (a 36 pt icon + 4 on each side = 44 pt).
  hitSlop?: number | Insets;
  testID?: string;
}

// Tactile tap for anything that isn't a Tamagui Button — cards, tiles, rows, icon buttons, the record
// button. On press-in it dips with the shared `tap` spring and fires its selection/impact haptic on the
// same frame; the action (and any outcome haptic) commits on release. Scale only, no dim: a dimmed
// control reads as disabled. The scale lives on the UI thread so it stays smooth inside scroll views.
export function PressableScale({
  children,
  onPress,
  onLongPress,
  scaleTo = 0.96,
  haptic = 'light',
  disabled = false,
  style,
  accessibilityLabel,
  accessibilityRole = 'button',
  accessibilityState,
  accessibilityHint,
  hitSlop,
  testID,
}: PressableScaleProps) {
  const scale = useSharedValue(1);
  const { reducedMotion, appActive } = useMotionPreferences();
  const animate = !reducedMotion && appActive;
  const handlePress = useHapticPress(onPress, haptic);
  useEffect(() => {
    if (!animate || disabled) {
      cancelAnimation(scale);
      scale.set(1);
    }

    return () => {
      cancelAnimation(scale);
    };
  }, [animate, disabled, scale]);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: animate && !disabled ? scale.get() : 1 }],
    opacity: disabled ? 0.5 : 1,
  }));

  return (
    <AnimatedPressable
      onPressIn={() => {
        if (disabled) return;

        pressInHaptic(haptic);
        scale.set(animate ? withSpring(scaleTo, { ...motion.spring.tap, reduceMotion: ReduceMotion.Never }) : 1);
      }}
      onPressOut={() => {
        scale.set(animate ? withSpring(1, { ...motion.spring.tap, reduceMotion: ReduceMotion.Never }) : 1);
      }}
      onPress={disabled ? undefined : handlePress}
      onLongPress={disabled ? undefined : onLongPress}
      disabled={disabled}
      style={[style, animatedStyle]}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={accessibilityRole}
      accessibilityState={{ disabled, ...accessibilityState }}
      accessibilityHint={accessibilityHint}
      hitSlop={hitSlop}
      testID={testID}
    >
      {children}
    </AnimatedPressable>
  );
}

export default PressableScale;
