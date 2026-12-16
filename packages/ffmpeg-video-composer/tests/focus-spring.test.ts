import { describe, expect, it } from 'vitest';
import { FOCUS_SPRING_DAMPING, FOCUS_SPRING_MIN_DAMPING, focusSpring } from '@/core/motion/focus-easing';
import { easedProgressExpr } from '@/core/motion/hermite';
import { evaluateExpr } from '@/services/geometry/drawtext-expr';

// The spring easing of the walkthrough camera: a damped cosine fitted to the move's span, so a push-in settles
// instead of stopping on a cubic curve. Its overshoot stays under 3 %, and it never overshoots from critical damping.

const P = Array.from({ length: 401 }, (_, i) => i / 400);

describe('camera spring easing', () => {
  it('starts at 0, ends exactly at 1', () => {
    for (const damping of [FOCUS_SPRING_MIN_DAMPING, FOCUS_SPRING_DAMPING, 1, 1.5, 2]) {
      const spring = focusSpring(damping);

      expect(spring(0)).toBe(0);
      expect(spring(1)).toBe(1);
    }
  });

  it('overshoots by less than 3 %, and does overshoot when underdamped', () => {
    expect(FOCUS_SPRING_MIN_DAMPING).toBe(0.75);
    expect(FOCUS_SPRING_DAMPING).toBe(0.8);

    for (const damping of [0.75, 0.8, 0.9]) {
      const peak = Math.max(...P.map(focusSpring(damping)));

      expect(peak, `damping ${damping}`).toBeLessThan(1.03);
      expect(peak, `damping ${damping}`).toBeGreaterThan(1);
    }
  });

  it('is monotonic from critical damping', () => {
    for (const damping of [1, 1.2, 2]) {
      const spring = focusSpring(damping);

      for (const [i, p] of P.slice(1).entries()) expect(spring(p)).toBeGreaterThanOrEqual(spring(P[i]));
    }
  });

  it('lowers to an FFmpeg expression that follows the curve', () => {
    const spring = focusSpring(FOCUS_SPRING_DAMPING);
    const expr = easedProgressExpr({ fn: spring }, { delay: 1, duration: 0.4 }, 't');

    for (const p of [0, 0.1, 0.3, 0.5, 0.7, 0.9, 1]) {
      expect(evaluateExpr(expr, { t: 1 + p * 0.4 }) as number).toBeCloseTo(spring(p), 2);
    }

    expect(expr).not.toMatch(/exp|cos|sin/);
  });
});
