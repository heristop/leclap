// fx "strobe": a pulse train over the target's own pixels (schemas/fx-pulse.schemas.ts for the fields).
//
// A copy of the target region (a kit tap) is moved toward a pulse colour by a share of the way (`amount`), in
// frame-long windows: a flash toward the light colour, a flicker dip toward black, an rgb tint toward red, green
// or blue (the chroma pushed twice as far as the luma, so a tint is a colour, not a flash). One `lutyuv` per
// distinct pulse look, enabled for all of its windows at once; outside the windows the filter is skipped and the
// tap is the untouched picture, so rest frames stay byte-identical to the source.
//
// Photosensitivity is a hard constraint, whatever the fields ask for: pulse starts are at least STROBE_MIN_GAP
// frames apart across ALL passes (so at most STROBE_MAX_RATE in any second, even when passes run back to back),
// and `amount` never exceeds the ceiling (0.3). A pulse needs `lutyuv` (on-device allowlist). Absent under
// reduced motion; skipped on a target too small to show it.

import type { Filter } from '@/core/types';
import { fnv1a32, seededRandom } from '@/core/determinism/hash';
import { fmt } from '@/core/motion/hermite';
import { STROBE_MAX_RATE } from '../../schemas/fx-pulse.schemas';
import type { FxContext, FxEffect, FxLayer } from './fx-kit';
import { fromWindow, rgbOf, withAlpha, type Rgb } from './fx-light-kit';

/** One pulse: frames [from, to) in section seconds, moved `amount` of the way toward `color` (chroma `chroma`). */
export interface StrobePulse {
  from: number;
  to: number;
  /** Share of the way to `color` in luma, 0..ceiling. */
  amount: number;
  /** Share of the way in chroma. */
  chroma: number;
  /** "#RRGGBB" the pixels move toward. */
  color: string;
}

/** Smallest short side, px, a strobe shows on. */
const MIN_SIDE = 8;
const BLACK = '#000000';
const TINTS = ['#FF2020', '#20FF20', '#2060FF'];
/** Flicker dips come in these shares of the pulse strength. */
const DIPS = [0.5, 0.75, 1];

/** Frames between two pulse starts at the very least, so no second holds more than STROBE_MAX_RATE. */
function minGap(fps: number): number {
  return Math.ceil(fps / STROBE_MAX_RATE);
}

function alphaOf(color: string | undefined): number {
  const alpha = Number(/@(\d*\.?\d+)\s*$/.exec(color ?? '')?.[1] ?? 1);

  return Math.min(1, Math.max(0, alpha));
}

/** Limited-range BT.709 Y, U, V of an sRGB colour (what lutyuv sees in a yuv420p frame). */
function yuvOf(color: string): Rgb {
  const [r, g, b] = (rgbOf(color) ?? [255, 255, 255]).map((value) => value / 255);
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;

  return [16 + 219 * y, 128 + (224 * (b - y)) / 1.8556, 128 + (224 * (r - y)) / 1.5748];
}

function lerp(target: string, share: number): string {
  return `'val+(${target}-val)*${fmt(share)}'`;
}

function show(fx: FxContext<'strobe'>): boolean {
  return Math.min(fx.target.w, fx.target.h) >= MIN_SIDE;
}

interface Look {
  mode: 'flash' | 'flicker' | 'rgb';
  /** Frames between two pulse starts at the least (the rate, floored by the cap). */
  base: number;
  width: number;
  jitter: number;
  strength: number;
}

function lookOf(fx: FxContext<'strobe'>): Look {
  const mode = fx.graphic.mode ?? 'flash';

  return {
    mode,
    base: Math.max(minGap(fx.frame.fps), Math.round(fx.frame.fps / (fx.graphic.rate ?? 2))),
    width: fx.graphic.width ?? 0.3,
    jitter: fx.graphic.jitter ?? (mode === 'flicker' ? 0.8 : 0),
    strength: fx.peak * alphaOf(fx.graphic.color),
  };
}

/** What a pulse moves toward: the light colour, black for a flicker dip, the pass's next tint for rgb. */
function colorOf(fx: FxContext<'strobe'>, look: Look, index: number): string {
  if (look.mode === 'flicker') return BLACK;

  return look.mode === 'rgb' ? TINTS[index % TINTS.length] : fx.color;
}

/** Frames a pulse stays on, always shorter than the gap that follows it. */
function lengthOf(look: Look, long: number): number {
  const frames =
    look.mode === 'flicker'
      ? 1 + Math.floor(long * Math.max(1, Math.round(2 * look.width * look.base)))
      : look.width * look.base;

  return Math.max(1, Math.min(look.base - 1, Math.round(frames)));
}

/** One pass's pulses in frames: the first on the pass start, then a gap of at least the cap and the rate. */
function passPulses(fx: FxContext<'strobe'>, first: number, last: number, random: () => number): StrobePulse[] {
  const look = lookOf(fx);
  const out: StrobePulse[] = [];

  for (let start = first, index = 0; start < last; index++) {
    // Drawn in a fixed order for every pulse, used or not, so a tweak changes only what it names.
    const gap = random();
    const long = random();
    const level = random();
    const dip = DIPS[Math.min(DIPS.length - 1, Math.floor(level * DIPS.length))];
    const amount = (look.mode === 'flicker' ? dip : 1) * look.strength;

    out.push({
      from: start / fx.frame.fps,
      to: Math.min(start + lengthOf(look, long), last) / fx.frame.fps,
      amount,
      chroma: look.mode === 'rgb' ? Math.min(1, 2 * amount) : amount,
      color: colorOf(fx, look, index),
    });
    start += look.base + Math.round(look.jitter * gap * look.base);
  }

  return out;
}

/** Every pulse of the element, sorted, passes gated apart and the second-wise cap applied across them. */
export function strobePlan(fx: FxContext<'strobe'>): StrobePulse[] {
  if (fx.reduced || !show(fx) || fx.peak <= 0) return [];

  const fps = fx.frame.fps;
  const random = seededRandom(fnv1a32(`${fx.seed}:strobe`));
  const gap = minGap(fps) / fps;
  const all = Array.from({ length: fx.passes }, (_, k) => fx.at + k * fx.every)
    .filter((start) => start < fx.end)
    .flatMap((start) =>
      passPulses(fx, Math.round(start * fps), Math.round(Math.min(start + fx.duration, fx.end) * fps), random)
    );

  // The cap spans passes: a pulse closer than the minimum gap to the last kept one is dropped (half a frame of slack).
  return all.reduce<StrobePulse[]>((kept, pulse) => {
    const last = kept.at(-1);

    if (last && pulse.from - last.from < gap - 0.5 / fps) return kept;

    return [...kept, pulse];
  }, []);
}

/** One lutyuv per pulse look, enabled in all its windows (mid-frame bounds: a frame never sits on an edge). */
export function strobeSteps(fx: FxContext<'strobe'>): Filter[] {
  const half = 0.5 / fx.frame.fps;
  const looks = new Map<string, StrobePulse[]>();

  for (const pulse of strobePlan(fx)) {
    const key = `${pulse.color}|${fmt(pulse.amount)}|${fmt(pulse.chroma)}`;

    looks.set(key, [...(looks.get(key) ?? []), pulse]);
  }

  return [...looks.values()].map((group) => {
    const [y, u, v] = yuvOf(group[0].color).map((value) => fmt(Math.round(value * 100) / 100));
    const windows = group.map((pulse) => `between(t,${fmt(pulse.from - half)},${fmt(pulse.to - half)})`).join('+');
    const colors = `y=${lerp(y, group[0].amount)}:u=${lerp(u, group[0].chroma)}:v=${lerp(v, group[0].chroma)}`;

    return { type: 'lutyuv', value: `${colors}:enable='${windows}'` };
  });
}

function lower(fx: FxContext<'strobe'>): FxLayer[] | null {
  if (fx.reduced || !show(fx)) return [];

  if (!fx.has('lutyuv')) return null;

  const steps = strobeSteps(fx);

  if (steps.length === 0) return [];

  const p = fx.prefix;

  return [
    {
      chains: [{ inputs: [`${p}tap`], filters: [fromWindow(fx), ...steps, ...withAlpha(1)], outputs: [`${p}sb`] }],
      label: `${p}sb`,
      x: '0',
      y: '0',
      taps: [`${p}tap`],
    },
  ];
}

export const STROBE: FxEffect<'strobe'> = { lower };
