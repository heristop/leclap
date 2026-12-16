import { describe, expect, it } from 'vitest';
import { FOCUS_SETTLE_GAIN, settleBounce, settleScale } from '@/core/motion/focus-easing';

// The settle of a spotlight look: on arrival the region grows to 1 + 0.0375 × settle, springing slightly past it.

describe('focus settle', () => {
  it('springs from 0 past 1 and lands exactly on 1', () => {
    const curve = Array.from({ length: 101 }, (_, i) => settleBounce(i / 100));
    const peak = Math.max(...curve);

    expect(settleBounce(0)).toBe(0);
    expect(settleBounce(1)).toBe(1);
    // Slightly past: a visible bounce, never a wobble.
    expect(peak).toBeGreaterThan(1.03);
    expect(peak).toBeLessThan(1.2);
    // Settled well before the end of its span.
    expect(Math.abs(settleBounce(0.6) - 1)).toBeLessThan(0.02);
  });

  it('scales the region by 1.015 at the rounded look’s 0.4', () => {
    expect(FOCUS_SETTLE_GAIN).toBe(0.0375);
    expect(settleScale(0.4)).toBeCloseTo(1.015, 9);
    expect(settleScale(0)).toBe(1);
  });
});
