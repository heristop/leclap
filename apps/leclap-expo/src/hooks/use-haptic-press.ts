import * as Haptics from 'expo-haptics';
import { hapticPhase, type HapticStyle, type ImpactHaptic, type OutcomeHaptic } from '@/src/hooks/haptics.logic';

export { isOutcomeHaptic, hapticPhase, type HapticStyle } from '@/src/hooks/haptics.logic';

const IMPACT: Record<ImpactHaptic, Haptics.ImpactFeedbackStyle> = {
  light: Haptics.ImpactFeedbackStyle.Light,
  medium: Haptics.ImpactFeedbackStyle.Medium,
  heavy: Haptics.ImpactFeedbackStyle.Heavy,
};

const NOTIFICATION: Record<OutcomeHaptic, Haptics.NotificationFeedbackType> = {
  success: Haptics.NotificationFeedbackType.Success,
  warning: Haptics.NotificationFeedbackType.Warning,
  error: Haptics.NotificationFeedbackType.Error,
};

// Devices without a taptic engine (and the web build) reject the call; feedback is optional there.
const ignoreUnsupported = () => {};

// One place that maps the shared vocabulary onto expo-haptics: selection → selectionAsync, impacts →
// impactAsync, outcomes → notificationAsync.
export const triggerHaptic = (style: HapticStyle): void => {
  if (style === false) return;

  if (style === 'selection') {
    Haptics.selectionAsync().catch(ignoreUnsupported);

    return;
  }

  if (style === 'success' || style === 'warning' || style === 'error') {
    Haptics.notificationAsync(NOTIFICATION[style]).catch(ignoreUnsupported);

    return;
  }

  Haptics.impactAsync(IMPACT[style]).catch(ignoreUnsupported);
};

// Press-in half of a control's feedback: selection and impacts land on the same frame as the scale dip.
export const pressInHaptic = (style: HapticStyle): void => {
  if (hapticPhase(style) === 'press-in') triggerHaptic(style);
};

// Returns the release handler: fires an outcome haptic (if that is the style), then runs `onPress`
// (sync or async), never letting a rejected promise escape as an unhandled rejection; the action
// reports its own failure. Press feedback already fired on press-in via `pressInHaptic`.
export const useHapticPress =
  (onPress?: () => void | Promise<void>, haptic: HapticStyle = 'light') =>
  () => {
    if (hapticPhase(haptic) === 'commit') triggerHaptic(haptic);

    const result = onPress?.();

    if (result instanceof Promise) result.catch(() => {});
  };
