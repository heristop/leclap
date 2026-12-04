import { describe, expect, it } from 'vitest';
import {
  CURSOR_SMOOTHING_LEVELS,
  boundedKeys,
  clipEvents,
  cursorSamples,
  interpolate,
  pressWindows,
  simplifyTrack,
  visibilityKeys,
  type CursorSample,
} from '@/core/cursor/cursor-path';
import type { CursorEvent } from '@/core/cursor/cursor-track';

// The cursor's motion, at compile time: the recorded events smoothed by a critically damped spring (the cursor
// glides, never overshoots), pinned on every press and release (the hotspot is on the target at the click frame),
// sampled per output frame, then simplified to a short list of keys the overlay expression interpolates linearly.

const FPS = 30;
const move = (t: number, x: number, y = 0): CursorEvent => ({ t, x, y, type: 'move' });
const down = (t: number, x: number, y = 0): CursorEvent => ({ t, x, y, type: 'down' });
const up = (t: number, x: number, y = 0): CursorEvent => ({ t, x, y, type: 'up' });
const medium = CURSOR_SMOOTHING_LEVELS.medium;

function steps(samples: CursorSample[]): number[] {
  return samples.slice(1).map((s, i) => Math.hypot(s.x - samples[i].x, s.y - samples[i].y));
}

describe('cursor path', () => {
  it('shifts the events into clip time: minus the trim, plus the offset', () => {
    expect(clipEvents([move(1, 5), down(2.5, 5)], 1, -0.04).map((e) => e.t)).toEqual([-0.04, 1.46]);
  });

  it('samples one position per output frame, from the clip start to its end', () => {
    const samples = cursorSamples([move(0, 10, 20)], { fps: FPS, duration: 2, smoothing: medium });

    expect(samples).toHaveLength(61);
    expect(samples[0]).toEqual({ t: 0, x: 10, y: 20 });
    expect(samples.at(-1)).toEqual({ t: 2, x: 10, y: 20 });
  });

  it('glides to a new position without overshoot, and settles within half a second', () => {
    const samples = cursorSamples([move(0, 0), move(0.5, 300)], { fps: FPS, duration: 2, smoothing: medium });
    const xs = samples.map((s) => s.x);

    expect(xs.slice(0, 16).every((x) => x === 0)).toBe(true);
    expect(xs.every((x, i) => i === 0 || x >= xs[i - 1] - 1e-9)).toBe(true);
    expect(Math.max(...xs)).toBeLessThanOrEqual(300);
    // Within 1.5 % of the distance half a second after the move.
    expect(300 - xs[FPS]).toBeLessThan(4.5);
    // A spring, not a cut: the first frame after the move covers well under the whole distance.
    expect(xs[16]).toBeLessThan(150);
  });

  it('a softer level lags more than a firmer one', () => {
    const events = [move(0, 0), move(0.2, 300)];
    const at = (level: keyof typeof CURSOR_SMOOTHING_LEVELS) =>
      cursorSamples(events, { fps: FPS, duration: 1, smoothing: CURSOR_SMOOTHING_LEVELS[level] })[12].x;

    expect(at('low')).toBeGreaterThan(at('medium'));
    expect(at('medium')).toBeGreaterThan(at('high'));
  });

  it('follows the recording itself with smoothing off, linearly between events', () => {
    const samples = cursorSamples([move(0, 0), move(1, 300)], { fps: FPS, duration: 1, smoothing: null });

    expect(samples[15].x).toBeCloseTo(150, 6);
  });

  it('pins the press on its target, easing into it rather than snapping', () => {
    // A recorded glide (20 steps over 0.32 s, as capture-cursor.mjs writes it), pressed 0.1 s after it ends: the
    // spring alone would still be tens of pixels behind.
    const glide = Array.from({ length: 20 }, (_, i) => move(0.3 + (i + 1) * 0.016, (i + 1) * 15));
    const events = [move(0, 0), ...glide, down(0.72, 300), up(0.81, 300)];
    const samples = cursorSamples(events, { fps: FPS, duration: 1.5, smoothing: medium });
    const pressFrame = samples.findIndex((s) => s.t >= 0.72 - 1e-9);
    const free = cursorSamples([move(0, 0), ...glide], { fps: FPS, duration: 1.5, smoothing: medium });

    expect(300 - free[pressFrame].x).toBeGreaterThan(20);
    expect(samples[pressFrame].x).toBe(300);
    // Arrives at rest: the last frame into the press barely moves.
    expect(samples[pressFrame].x - samples[pressFrame - 1].x).toBeLessThan(3);
    // Never faster than a well-eased move (smootherstep from the start of the glide to the press) by much: the ease
    // starts where the motion does, so the catch-up is spread over the whole glide.
    const eased = (1.875 * 300) / (0.72 - 0.316) / FPS;

    expect(Math.max(...steps(samples))).toBeLessThanOrEqual(eased * 1.2);
    // And it does not leave before the glide does.
    expect(samples.filter((s) => s.t < 0.3).every((s) => s.x === 0)).toBe(true);
    // Held still while the button is down.
    expect(samples.filter((s) => s.t >= 0.72 && s.t <= 0.81).every((s) => s.x === 300)).toBe(true);
  });

  it('keeps every key it must and stays within the tolerance of every sample', () => {
    const samples = cursorSamples([move(0, 0), move(0.3, 200, 80), move(1.2, 40, 300)], {
      fps: FPS,
      duration: 3,
      smoothing: medium,
    });
    const keys = simplifyTrack(samples, 0.5, [1]);

    expect(keys.length).toBeLessThan(samples.length / 2);
    expect(keys[0]).toEqual(samples[0]);
    expect(keys.at(-1)).toEqual(samples.at(-1));
    expect(keys.some((k) => k.t === 1)).toBe(true);

    for (const sample of samples) {
      const at = interpolate(keys, sample.t);

      expect(Math.abs(at.x - sample.x)).toBeLessThanOrEqual(0.5 + 1e-9);
      expect(Math.abs(at.y - sample.y)).toBeLessThanOrEqual(0.5 + 1e-9);
    }
  });

  it('collapses a hold and a straight run to their ends', () => {
    const line = Array.from({ length: 31 }, (_, n) => ({ t: n / FPS, x: n * 4, y: 10 }));
    const hold = Array.from({ length: 31 }, (_, n) => ({ t: 1 + n / FPS, x: 120, y: 10 }));

    expect(simplifyTrack([...line, ...hold.slice(1)], 0.5)).toEqual([line[0], line[30], hold[30]]);
  });

  it('loosens the tolerance until the keys fit the cap', () => {
    const wobble = Array.from({ length: 301 }, (_, n) => ({ t: n / FPS, x: (n % 7) * 3, y: (n % 5) * 3 }));
    const keys = boundedKeys(wobble, { tolerance: 0.5, target: 48, max: 96 });

    expect(keys.length).toBeLessThanOrEqual(96);
    expect(keys[0]).toEqual(wobble[0]);
    expect(keys.at(-1)).toEqual(wobble.at(-1));
  });

  it('pairs each press with its release, at the release point', () => {
    expect(pressWindows([move(0, 1), down(1, 5, 6), up(1.1, 5, 6), down(2, 7, 8), up(2.3, 9, 9)])).toEqual([
      { down: 1, up: 1.1, x: 5, y: 6 },
      { down: 2, up: 2.3, x: 9, y: 9 },
    ]);
  });

  it('fades in before the first event, out after a still spell, and back in before the next move', () => {
    const keys = visibilityKeys([move(1, 0), move(1.2, 50), move(5, 60)], {
      duration: 8,
      idle: { after: 1.5, fade: 0.25 },
    });

    expect(keys).toEqual([
      { t: 0, v: 0 },
      { t: 0.85, v: 0 },
      { t: 1, v: 1 },
      { t: 2.7, v: 1 },
      { t: 2.95, v: 0 },
      { t: 4.85, v: 0 },
      { t: 5, v: 1 },
      { t: 6.5, v: 1 },
      { t: 6.75, v: 0 },
    ]);
  });

  it('stays on from the first event without an idle hide, and from the start when it moved before the clip', () => {
    expect(visibilityKeys([move(-1, 0), move(3, 5)], { duration: 8, idle: null })).toEqual([{ t: 0, v: 1 }]);
    expect(visibilityKeys([move(-3, 0), move(4, 5)], { duration: 8, idle: { after: 1.5, fade: 0.25 } })).toEqual([
      { t: 0, v: 0 },
      { t: 3.85, v: 0 },
      { t: 4, v: 1 },
      { t: 5.5, v: 1 },
      { t: 5.75, v: 0 },
    ]);
  });

  it('stops loosening when the forced keys alone exceed the budget, and on a non-finite tolerance', () => {
    const samples = Array.from({ length: 301 }, (_, n) => ({ t: n / FPS, x: (n * 37) % 101, y: 0 }));
    const keep = samples.filter((_, n) => n % 2 === 0).map((sample) => sample.t);
    const started = performance.now();
    const keys = boundedKeys(samples, { tolerance: 0.5, target: 48, max: 96, keep });

    expect(performance.now() - started).toBeLessThan(2000);
    expect(keys.length).toBeGreaterThanOrEqual(keep.length);
    expect(boundedKeys(samples, { tolerance: Number.POSITIVE_INFINITY, target: 2, max: 2 }).length).toBeGreaterThan(0);
    expect(boundedKeys(samples, { tolerance: Number.NaN, target: 2, max: 2 }).length).toBeGreaterThan(0);
  });

  it('follows the recorded path while the button is held: a drag is not smoothed', () => {
    const events = [move(0, 0), down(0.5, 100), move(0.75, 200), move(1, 300), up(1.25, 400)];
    const samples = cursorSamples(events, { fps: FPS, duration: 2, smoothing: medium });
    const at = (t: number) => samples[Math.round(t * FPS)];

    expect(at(0.5).x).toBeCloseTo(100, 6);
    expect(at(0.8).x).toBeCloseTo(220, 6);
    expect(at(1.2).x).toBeCloseTo(380, 6);
    expect(at(1.25).x).toBeCloseTo(400, 6);
    // At rest on the release afterwards: no jump back to a lagging spring.
    expect(at(1.4).x).toBeCloseTo(400, 6);
  });

  it('keeps at most the given idle cycles: past the last one the cursor stays on to the end of its events', () => {
    const events = Array.from({ length: 100 }, (_, i) => move(i * 2, 10));
    const keys = visibilityKeys(events, { duration: 200, idle: { after: 1.5, fade: 0.25 }, maxCycles: 24 });

    expect(keys.length).toBeLessThanOrEqual(24 * 4 + 1);
    expect(keys.at(-1)?.v).toBe(0);
    // Between two late moves, past the cap, nothing fades.
    expect(keys.some((key) => key.t > 50 && key.t < 197 && key.v < 1)).toBe(false);
  });

  it('keeps the budget of a track too busy for it, in a bounded number of rounds and without collapsing it', () => {
    // 300 reversals across the frame in 18,000 frames: no tolerance under the frame fits them in 96 keys.
    const zigzag = Array.from({ length: 18_001 }, (_, n) => {
      const p = (n % 60) / 60;

      return { t: n / FPS, x: 1000 * (Math.floor(n / 60) % 2 ? 1 - p : p), y: 0 };
    });
    const started = performance.now();
    const keys = boundedKeys(zigzag, { tolerance: 0.5, target: 48, max: 96 });

    expect(performance.now() - started).toBeLessThan(1000);
    expect(keys.length).toBeLessThanOrEqual(96);
    expect(keys.length).toBeGreaterThanOrEqual(48);
    expect(keys[0]).toEqual(zigzag[0]);
    expect(keys.at(-1)).toEqual(zigzag.at(-1));
  });

  it('keeps the budget at a zero, NaN or infinite tolerance', () => {
    const wobble = Array.from({ length: 301 }, (_, n) => ({ t: n / FPS, x: (n % 7) * 3, y: (n % 5) * 3 }));

    for (const tolerance of [0, Number.NaN, Number.POSITIVE_INFINITY]) {
      const keys = boundedKeys(wobble, { tolerance, target: 48, max: 96 });

      expect(keys.length).toBeLessThanOrEqual(96);
      expect(keys[0]).toEqual(wobble[0]);
      expect(keys.at(-1)).toEqual(wobble.at(-1));
    }
  });
});
