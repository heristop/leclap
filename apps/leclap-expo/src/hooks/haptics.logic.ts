// The builder's haptic vocabulary, named as on web (lib/haptics.ts, web-haptics). Selection and the
// impacts answer the touch itself, so they fire on press-in with the scale; the notification styles
// report an outcome, so they fire when the action commits or its result lands.
export type ImpactHaptic = 'light' | 'medium' | 'heavy';
export type OutcomeHaptic = 'success' | 'warning' | 'error';
export type HapticStyle = 'selection' | ImpactHaptic | OutcomeHaptic | false;

const OUTCOMES: ReadonlySet<HapticStyle> = new Set<HapticStyle>(['success', 'warning', 'error']);

export const isOutcomeHaptic = (style: HapticStyle): style is OutcomeHaptic => OUTCOMES.has(style);

export const hapticPhase = (style: HapticStyle): 'press-in' | 'commit' | 'none' => {
  if (style === false) return 'none';

  if (isOutcomeHaptic(style)) return 'commit';

  return 'press-in';
};
