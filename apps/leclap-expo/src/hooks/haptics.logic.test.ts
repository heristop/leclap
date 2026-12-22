import { hapticPhase, isOutcomeHaptic } from '@/src/hooks/haptics.logic';

describe('isOutcomeHaptic', () => {
  it('marks the notification styles as outcomes', () => {
    expect(isOutcomeHaptic('success')).toBe(true);
    expect(isOutcomeHaptic('warning')).toBe(true);
    expect(isOutcomeHaptic('error')).toBe(true);
  });

  it('treats selection and impacts as press feedback, and false as nothing', () => {
    expect(isOutcomeHaptic('selection')).toBe(false);
    expect(isOutcomeHaptic('light')).toBe(false);
    expect(isOutcomeHaptic('medium')).toBe(false);
    expect(isOutcomeHaptic('heavy')).toBe(false);
    expect(isOutcomeHaptic(false)).toBe(false);
  });
});

describe('hapticPhase', () => {
  it('fires selection and impacts on press-in, with the scale', () => {
    expect(hapticPhase('selection')).toBe('press-in');
    expect(hapticPhase('light')).toBe('press-in');
    expect(hapticPhase('heavy')).toBe('press-in');
  });

  it('fires outcomes on commit', () => {
    expect(hapticPhase('success')).toBe('commit');
    expect(hapticPhase('error')).toBe('commit');
  });

  it('fires nothing when haptics are off', () => {
    expect(hapticPhase(false)).toBe('none');
  });
});
