import type { Filter } from '@/core/types';
import { seededRandom } from '@/core/determinism/hash';

// Retro looks: vhs, vhs-tracking, super-8, old-film. Every piece is an on-device filter (no geq/displace/eq/
// boxblur), every noise is seeded and every mark is placed from a fixed seed at compile time, so a render is
// reproducible. Anything time-driven reads `t`, never a random state.
//
// Where it goes, the grain is added before the blur and the tone curve: the blur clumps it like film grain
// instead of per-pixel digital noise, and the curve's flat toe and shoulder quieten it in the blacks and
// highlights, as film does. Marks (dust, scratches, tape tears) are drawn before the blur too, so they soften
// into the picture.

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** fract(sin(i·k)·43758.5453): a stateless per-step hash in [0, 1) that FFmpeg's evaluator can compute. */
function hash(step: string, k: number): string {
  return `mod(sin(${step}*${k})*43758.5453,1)`;
}

type BoxSpec = { x: string | number; y: string; w: string; h: string; c: string; enable?: string };

function drawbox({ x, y, w, h, c, enable }: BoxSpec): Filter {
  return {
    type: 'drawbox',
    values: { x, y, w, h, c, t: 'fill', ...(enable !== undefined && { enable: `'${enable}'` }) },
  };
}

function windowGate(cycle: number, from: number, to: number): string {
  return `between(mod(t,${round(cycle)}),${round(from)},${round(to)})`;
}

// ---------------------------------------------------------------------------
// Film: gate weave and exposure flicker
// ---------------------------------------------------------------------------

// Gate weave: a crop window that drifts slowly (two incommensurate sines) plus a small per-frame jump at the
// camera's cadence, clipped to the crop margin, then scaled back up by exactly that margin so the output
// geometry equals the input's. `exact=1` keeps 1-pixel steps on 4:2:0 input.
function weave(opts: { margin: number; drift: number; jump: number; fps: number }): Filter[] {
  const { margin, drift, jump, fps } = opts;
  const half = margin / 2;
  const step = `floor(t*${fps})`;
  const x = `${half}+${drift}*(0.6*sin(t*2.3)+0.4*sin(t*5.9+1.3))+${jump / 2}*(${hash(step, 12.9898)}-0.5)`;
  const y = `${half}+${drift / 2}*sin(t*1.7+0.4)+${jump}*(${hash(step, 78.233)}-0.5)`;

  return [
    {
      type: 'crop',
      value: `w=iw-${margin}:h=ih-${margin}:x='clip(${x},0,${margin})':y='clip(${y},0,${margin})':exact=1`,
    },
    { type: 'scale', value: `iw+${margin}:ih+${margin}` },
    // The non-uniform scale back would otherwise write a non-square SAR into the output.
    { type: 'setsar', value: '1' },
  ];
}

// Exposure flicker for `hue=b` (per-frame expression, added to luma): an irregular step every camera frame
// plus a slow breathing, both symmetric around the graded exposure.
function flicker(step: number, breathe: number, fps: number): string {
  return `b='${step}*(${hash(`floor(t*${fps})`, 91.7)}-0.5)+${breathe}*sin(t*1.9)*sin(t*0.73)'`;
}

// Dust: specks (a quarter are hairs), each on screen for about one frame, spread over a repeating cycle.
// Mostly dark (dirt on the print), some light (dirt on the negative).
function dust(seed: number, count: number, cycle: number): Filter[] {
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
      c: light ? 'white@0.55' : 'black@0.7',
      enable: windowGate(cycle, start, start + (hair ? 0.08 : 0.042)),
    });
  });
}

// Scratches: thin light lines that live a few frames, and one long dark line that creeps sideways across a
// double cycle (a scratch along the reel).
function scratches(seed: number, count: number, cycle: number): Filter[] {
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
      c: 'white@0.4',
      enable: windowGate(cycle, start, start + length),
    });
  });
  const line = Array.from({ length: 10 }, (_, k) =>
    drawbox({
      x: `iw*${round(0.31 + k * 0.004 + rand() * 0.002)}`,
      y: '0',
      w: "'max(1,iw/900)'",
      h: 'ih',
      c: 'black@0.45',
      enable: windowGate(cycle * 2, k * 0.25, k * 0.25 + 0.25),
    })
  );

  return [...short, ...line];
}

// ---------------------------------------------------------------------------
// VHS: tape grade, head switching, tracking band, tape resolution
// ---------------------------------------------------------------------------

// Lifted blacks with a blue cast, a soft highlight roll-off, a slight red/blue misregistration.
const VHS_GRADE: Filter[] = [
  { type: 'curves', value: "r='0/0.06 0.5/0.52 1/0.94':g='0/0.06 0.5/0.5 1/0.93':b='0/0.1 0.5/0.5 1/0.88'" },
  { type: 'rgbashift', value: 'rh=2:bh=-1:edge=smear' },
  { type: 'hue', value: 's=0.9' },
];

// Tape resolution: luma and chroma noise on the yuv planes, then a horizontal luma smear (it streaks the
// noise) and a much wider chroma-only blur (planes=6: U and V), so colour bleeds past the edges in blotches.
const VHS_TAPE: Filter[] = [
  { type: 'format', value: 'yuv420p' },
  { type: 'noise', value: 'c0s=18:c1s=28:c2s=28:allf=t:all_seed=7' },
  { type: 'gblur', value: 'sigma=1.5:sigmaV=0.25:planes=1' },
  { type: 'gblur', value: 'sigma=5:sigmaV=0.6:planes=6' },
];

const HEAD_VARIANTS = 5;
const HEAD_STRIP = 'ih/45';

// Head switching: the bottom lines tear every field. A dark strip, then per frame one of a few variants: a
// black gap at its left edge and a light streak through it.
function headSwitch(seed: number): Filter[] {
  const rand = seededRandom(seed);
  const strip = drawbox({ x: 0, y: `ih-${HEAD_STRIP}`, w: 'iw', h: HEAD_STRIP, c: 'black@0.4' });
  const variants = Array.from({ length: HEAD_VARIANTS }, (_, k) => {
    const enable = `eq(mod(floor(t*25),${HEAD_VARIANTS}),${k})`;

    return [
      drawbox({
        x: 0,
        y: `ih-${HEAD_STRIP}`,
        w: `iw*${round(0.01 + rand() * 0.04)}`,
        h: HEAD_STRIP,
        c: 'black@0.9',
        enable,
      }),
      drawbox({
        x: `iw*${round(rand() * 0.25)}`,
        y: `ih-ih/${round(55 + rand() * 60)}`,
        w: `iw*${round(0.35 + rand() * 0.6)}`,
        h: "'max(2,ih/240)'",
        c: `white@${round(0.35 + rand() * 0.25)}`,
        enable,
      }),
    ];
  });

  return [strip, ...variants.flat()];
}

// drawbox reads its geometry once (no per-frame `y`), so the tracking band hops: a washed row plus broken
// light streaks per position, each gated to its slot. It rolls down in the first half of the cycle and is
// gone in the second, like a tracking error that comes and goes.
const BAND_STEPS = 12;
const BAND_STEP_SECONDS = 0.12;
const BAND_CYCLE = 2 * BAND_STEPS * BAND_STEP_SECONDS;

function trackingBand(seed: number): Filter[] {
  const rand = seededRandom(seed);

  return Array.from({ length: BAND_STEPS }, (_, k) => {
    const y = 0.05 + (k / BAND_STEPS) * 0.85;
    const enable = windowGate(BAND_CYCLE, k * BAND_STEP_SECONDS, (k + 1) * BAND_STEP_SECONDS);
    const streaks = Array.from({ length: 7 }, () =>
      drawbox({
        x: `iw*${round(rand() * 0.9)}`,
        y: `ih*${round(y + rand() * 0.036)}`,
        w: `iw*${round(0.03 + rand() * 0.25)}`,
        h: "'max(1,ih/360)'",
        c: `white@${round(0.3 + rand() * 0.4)}`,
        enable,
      })
    );

    return [drawbox({ x: 0, y: `ih*${round(y)}`, w: 'iw', h: 'ih/26', c: 'white@0.14', enable }), ...streaks];
  }).flat();
}

const HEAD_SWITCH = headSwitch(5);

// ---------------------------------------------------------------------------
// The looks
// ---------------------------------------------------------------------------

export const RETRO_LOOKS: Record<string, Filter[]> = {
  vhs: [...VHS_GRADE, ...HEAD_SWITCH, ...VHS_TAPE],
  'vhs-tracking': [...VHS_GRADE, ...HEAD_SWITCH, ...trackingBand(9), ...VHS_TAPE],
  // Super 8: soft, warm, saturated reversal stock (dense blacks, golden highlights, blue pulled down), a
  // clumped colour grain, a soft vignette, an 18 fps flicker and gate weave.
  'super-8': [
    { type: 'format', value: 'yuv420p' },
    { type: 'noise', value: 'c0s=20:c1s=6:c2s=6:allf=t:all_seed=11' },
    { type: 'gblur', value: 'sigma=0.9:planes=1' },
    {
      type: 'curves',
      value:
        "r='0/0.03 0.25/0.28 0.5/0.65 0.8/0.95 1/1':g='0/0.01 0.25/0.21 0.5/0.53 0.8/0.85 1/0.95':b='0/0.02 0.25/0.14 0.5/0.36 0.8/0.6 1/0.74'",
    },
    { type: 'hue', value: `s=1.3:${flicker(0.4, 0.15, 18)}` },
    { type: 'vignette', value: 'angle=PI/4' },
    ...weave({ margin: 8, drift: 2, jump: 2.5, fps: 18 }),
  ],
  // Old film: monochrome, then dust and scratches, a heavy luma grain, a contrasty sepia print curve, a deep
  // vignette, a 16 fps weave and a strong flicker.
  'old-film': [
    { type: 'hue', value: 's=0' },
    ...scratches(23, 7, 3),
    ...dust(29, 22, 2),
    { type: 'format', value: 'yuv420p' },
    { type: 'noise', value: 'c0s=30:allf=t:all_seed=23' },
    { type: 'gblur', value: 'sigma=0.8:planes=1' },
    {
      type: 'curves',
      value:
        "r='0/0.05 0.2/0.21 0.5/0.7 0.85/0.97 1/1':g='0/0.04 0.2/0.18 0.5/0.62 0.85/0.9 1/0.95':b='0/0.03 0.2/0.13 0.5/0.5 0.85/0.77 1/0.83'",
    },
    { type: 'vignette', value: 'angle=PI/3' },
    ...weave({ margin: 12, drift: 2, jump: 4, fps: 16 }),
    { type: 'hue', value: flicker(0.55, 0.25, 16) },
  ],
};
