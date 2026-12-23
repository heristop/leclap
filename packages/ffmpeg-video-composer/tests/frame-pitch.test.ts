import { describe, expect, it } from 'vitest';
import { framePitch } from '@/core/footage/frame-pitch';

const RATE = 16000;

function signal(sample: (seconds: number) => number): Float32Array {
  return Float32Array.from({ length: RATE / 2 }, (_, index) => sample(index / RATE));
}

describe('framePitch', () => {
  it.each([85, 120, 220])('hears a held voice at %i Hz', (hertz) => {
    const voice = signal((time) => [1, 2, 3].reduce((sum, n) => sum + Math.sin(2 * Math.PI * hertz * n * time) / n, 0));
    const measured = framePitch(voice, RATE)(20);

    expect(Math.abs(measured - hertz) / hertz).toBeLessThan(0.02);
  });

  it('hears none in a hiss, in silence, or past the ends of the signal', () => {
    // A fixed pseudo-random sequence: the same noise on every run.
    let state = 1;
    const hiss = signal(() => {
      state = (state * 48271) % 2147483647;

      return state / 1073741823 - 1;
    });

    expect(framePitch(hiss, RATE)(20)).toBe(0);
    expect(framePitch(new Float32Array(RATE / 2), RATE)(20)).toBe(0);
    expect(framePitch(hiss, RATE)(0)).toBe(0);
    expect(framePitch(hiss, RATE)(500)).toBe(0);
  });
});
