// The marks of the retro looks (retro-looks.ts): old-film dust and scratches, the VHS head-switching tear and
// tracking band. Each is a drawbox placed from a fixed seed at compile time and gated by `enable` to its
// window of a repeating cycle, sized relative to the frame so 720p and 1080p show the same marks.

import type { Filter } from '@/core/types';
import { seededRandom } from '@/core/determinism/hash';
import { drawbox, fade, round, windowGate } from './retro-kit';

// Dust: specks (a quarter are hairs), each on screen for about one frame, spread over a repeating cycle.
// Mostly dark (dirt on the print), some light (dirt on the negative).
export function dust(seed: number, count: number, cycle: number, alpha = 1): Filter[] {
  const rand = seededRandom(seed);

  return Array.from({ length: count }, (_, k) => {
    const x = round(0.02 + rand() * 0.96);
    const y = round(0.02 + rand() * 0.96);
    const size = round(0.0015 + rand() * 0.003);
    const hair = rand() < 0.25;
    const light = rand() < 0.3;
    // Slots end 0.1 s before the cycle does, so the longest mark (a hair, 0.08 s) is never cut by the wrap.
    const start = ((k + rand() * 0.5) / count) * (cycle - 0.1);
    const speck = `'max(2,iw*${size})'`;

    return drawbox({
      x: `iw*${x}`,
      y: `ih*${y}`,
      w: hair ? "'max(1,iw/1100)'" : speck,
      h: hair ? `ih*${round(0.02 + rand() * 0.04)}` : speck,
      c: fade(light ? 'white@0.55' : 'black@0.7', alpha),
      enable: windowGate(cycle, start, start + (hair ? 0.08 : 0.042)),
    });
  });
}

const LINE_STEPS = 10;

// Scratches: thin light lines that live a few frames, and one long dark line that creeps sideways across a
// double cycle (a scratch along the reel). The line's positions come after the short scratches in the seeded
// stream, so it stays put whatever their count; no scratches at all drops it too.
export function scratches(seed: number, count: number, cycle: number, alpha = 1): Filter[] {
  if (count === 0) return [];

  const rand = seededRandom(seed);
  const short = Array.from({ length: count }, (_, k) => {
    const x = round(0.05 + rand() * 0.9);
    const length = 0.08 + rand() * 0.25;
    const start = ((k + rand() * 0.5) / count) * (cycle - 0.35);
    const top = round(rand() * 0.4);

    return drawbox({
      x: `iw*${x}`,
      y: top === 0 ? '0' : `ih*${top}`,
      w: "'max(1,iw/1000)'",
      h: `ih*${round(0.4 + rand() * 0.59)}`,
      c: fade('white@0.4', alpha),
      enable: windowGate(cycle, start, start + length),
    });
  });
  const line = Array.from({ length: LINE_STEPS }, (_, k) =>
    drawbox({
      x: `iw*${round(0.31 + k * 0.004 + rand() * 0.002)}`,
      y: '0',
      w: "'max(1,iw/900)'",
      h: 'ih',
      c: fade('black@0.45', alpha),
      enable: windowGate(cycle * 2, k * 0.25, k * 0.25 + 0.25),
    })
  );

  return [...short, ...line];
}

const HEAD_VARIANTS = 5;
const HEAD_STRIP = 'ih/45';

// Head switching: the bottom lines tear every field. A dark strip, then per frame one of a few variants: a
// black gap at its left edge and a light streak through it.
export function headSwitch(seed: number, alpha = 1): Filter[] {
  const rand = seededRandom(seed);
  const strip = drawbox({ x: 0, y: `ih-${HEAD_STRIP}`, w: 'iw', h: HEAD_STRIP, c: fade('black@0.4', alpha) });
  const variants = Array.from({ length: HEAD_VARIANTS }, (_, k) => {
    const enable = `eq(mod(floor(t*25),${HEAD_VARIANTS}),${k})`;

    return [
      drawbox({
        x: 0,
        y: `ih-${HEAD_STRIP}`,
        w: `iw*${round(0.01 + rand() * 0.04)}`,
        h: HEAD_STRIP,
        c: fade('black@0.9', alpha),
        enable,
      }),
      drawbox({
        x: `iw*${round(rand() * 0.25)}`,
        y: `ih-ih/${round(55 + rand() * 60)}`,
        w: `iw*${round(0.35 + rand() * 0.6)}`,
        h: "'max(2,ih/240)'",
        c: fade(`white@${round(0.35 + rand() * 0.25)}`, alpha),
        enable,
      }),
    ];
  });

  return [strip, ...variants.flat()];
}

// drawbox reads its geometry once (no per-frame `y`), so the tracking band hops: a washed row plus broken
// light streaks per position, each gated to its slot. It rolls down the frame in the first 1.44 s of its
// cycle and is gone for the rest of it, like a tracking error that comes and goes.
const BAND_STEPS = 12;
const BAND_STEP_SECONDS = 0.12;
/** Seconds the band takes to roll down the frame. */
export const BAND_ROLL = BAND_STEPS * BAND_STEP_SECONDS;

export function trackingBand(seed: number, cycle: number, alpha = 1): Filter[] {
  const rand = seededRandom(seed);

  return Array.from({ length: BAND_STEPS }, (_, k) => {
    const y = 0.05 + (k / BAND_STEPS) * 0.85;
    const enable = windowGate(cycle, k * BAND_STEP_SECONDS, (k + 1) * BAND_STEP_SECONDS);
    const streaks = Array.from({ length: 7 }, () =>
      drawbox({
        x: `iw*${round(rand() * 0.9)}`,
        y: `ih*${round(y + rand() * 0.036)}`,
        w: `iw*${round(0.03 + rand() * 0.25)}`,
        h: "'max(1,ih/360)'",
        c: fade(`white@${round(0.3 + rand() * 0.4)}`, alpha),
        enable,
      })
    );

    return [
      drawbox({ x: 0, y: `ih*${round(y)}`, w: 'iw', h: 'ih/26', c: fade('white@0.14', alpha), enable }),
      ...streaks,
    ];
  }).flat();
}
