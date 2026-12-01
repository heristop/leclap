// The `film-burn` and `light-leak` designed transitions: warm light laid over the switch from the outgoing to
// the incoming scene, peaking on the cut frame.
//
// film-burn is a cut on the beat (transition-hit.ts: the incoming scene replaces the outgoing one on the
// midpoint frame) under a burn that blooms from one frame edge: an amber lobe that grows as it brightens, a
// flat warm white that takes over near the peak (the cut frame, the brightest of the clip), then the same
// lobe decaying over the next scene. light-leak keeps the crossfade (the scenes dissolve) and sweeps one soft
// lobe (amber core, rose rim) across the frame, centred on it at the cut and never opaque.
//
// The light is the fx "leak" sprite (editor/presets/fx-leak.ts: the bell profile with a hot core, one
// `gradients` source rendered once, lightly blurred). Each distinct light (level, size, crop, place) takes one
// copy of it, its alpha scaled by the level (lutyuv), cropped to the part that lands on the frame, scaled to
// that size and laid for exactly its frames (frames of equal light share the copy through a split), so there
// is no per-pixel expression and no buffer ever outgrows the frame. Frames outside the burn are the plain
// scenes. Deterministic: the edge, the place on it and the sweep's direction come from one seeded stream per
// boundary (fnv1a32 of its id). Filters: gradients, format, gblur, split, lutyuv, scale, setpts, color,
// colorchannelmixer, overlay, xfade: all on the on-device allowlist.

import { parseEasing, type EasingSpec } from './easing';
import { fmt } from './hermite';
import { fnv1a32, seededRandom } from '../determinism/hash';
import { cutFrame, cutSwitch, frameCount, frameGrid, frameWindow } from './transition-hit';
import { leakStops, stopColor } from '../../editor/presets/fx-leak';
import { hexOf, mix, rgbOf, type Rgb } from '../../editor/presets/fx-light-kit';

/** Default curve of the rise and the decay: a soft start, a quick bloom. */
export const BURN_EASE = 'cubic-bezier(0.4, 0, 0.6, 1)';
/** Levels below this are not drawn: the frame stays the plain scene. */
const MIN_LEVEL = 0.03;
const AMBER = '#FF8A2B';
const ROSE = '#FF6A7A';
const WARM_WHITE = '0xFFF3DC';
/** Side of the sprite's one rendered frame; it is scaled up per level frame. */
const SPRITE = 96;
/** Pedestal of the alpha dither. */
const DITHER = 8;
/** Stops of the sprite's bell profile (fx-leak's). */
const STOPS = 8;
/** Share of the frame's long side the burn's lobe reaches at the peak. */
const BURN_REACH = 0.85;
/** The leak's lobe radius, as a share of the frame's long side. */
const LEAK_REACH = 0.55;
/** Peak alpha of the leak's lobe: never opaque, and the bell thins toward its rim. */
const LEAK_PEAK = 0.85;
/** Levels are drawn in this many steps: frames of equal level share one sprite copy. */
const LEVEL_STEPS = 10;
/** The flat white of the burn: from this level it fades in, reaching WHITE_PEAK at the peak. */
const WHITE_FROM = 0.55;
const WHITE_PEAK = 0.94;

export interface BurnLevel {
  /** 0-based frame of the transition. */
  frame: number;
  /** Strength of the light on that frame, 0..1; 1 only on the cut frame. */
  level: number;
}

interface BurnTiming {
  duration: number;
  fps: number;
  ease?: EasingSpec;
}

/** The light's strength per frame: 0 on the first and last frame, rising to 1 on the cut frame, then decaying. */
export function burnLevels(timing: BurnTiming): BurnLevel[] {
  const count = frameCount(timing.duration, timing.fps);
  const cut = Math.min(cutFrame(timing.duration, timing.fps), count - 1);
  const fn = parseEasing(timing.ease ?? BURN_EASE).fn;
  const levels: BurnLevel[] = [];

  for (let frame = 0; frame < count; frame++) {
    const u = frame <= cut ? frame / Math.max(1, cut) : (count - 1 - frame) / Math.max(1, count - 1 - cut);
    // A spring can overshoot: the peak stays the cut frame's, 1.
    const eased = Math.min(1, Math.max(0, fn(Math.max(0, Math.min(1, u)))));
    const level = frame === cut ? 1 : Math.min(1 - 1 / LEVEL_STEPS, Math.round(eased * LEVEL_STEPS) / LEVEL_STEPS);

    if (level >= MIN_LEVEL) levels.push({ frame, level });
  }

  return levels;
}

export interface BurnSpec {
  id: string;
  duration: number;
  fps: number;
  width: number;
  height: number;
  ease?: EasingSpec;
  tail: string;
  in: string;
  mix: string;
}

export interface Layer {
  /** Level frame, its alpha scale, the lobe's size and centre (canvas px). */
  frame: number;
  alpha: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

export interface Plan {
  /** The sprite's core and rim colours. */
  core: string;
  rim: string;
  layers: Layer[];
  /** Frame → alpha of the flat warm white (burn only). */
  whites: BurnLevel[];
}

function even(value: number): number {
  return Math.max(2, 2 * Math.round(value / 2));
}

// The burn: one lobe centred on an edge, bigger and brighter as the level rises.
function burnPlan(spec: BurnSpec, levels: BurnLevel[], random: () => number): Plan {
  const { width: w, height: h } = spec;
  const wide = w >= h;
  const far = random() < 0.5;
  const along = 0.25 + random() * 0.5;
  const [cx, cy] = wide ? [far ? w : 0, along * h] : [along * w, far ? h : 0];
  const reach = BURN_REACH * Math.max(w, h);
  const layers = levels.map(({ frame, level }): Layer => {
    const side = even(2 * reach * (0.5 + 0.5 * level));

    return { frame, alpha: Math.min(1, 0.25 + 4 * level * level), w: side, h: side, cx, cy };
  });
  const whites = levels
    .filter((l) => l.level > WHITE_FROM)
    .map(({ frame, level }) => ({
      frame,
      level: Math.round(WHITE_PEAK * ((level - WHITE_FROM) / (1 - WHITE_FROM)) ** 1.5 * 100) / 100,
    }));

  return { core: AMBER, rim: AMBER, layers, whites };
}

// The leak: one lobe (amber core, rose rim) sweeping along the frame's long side, centred on the cut frame.
function leakPlan(spec: BurnSpec, levels: BurnLevel[], random: () => number): Plan {
  const { width: w, height: h, duration, fps } = spec;
  const wide = w >= h;
  const sign = random() < 0.5 ? 1 : -1;
  const across = 0.35 + random() * 0.3;
  const long = Math.max(w, h);
  const count = frameCount(duration, fps);
  const cut = Math.min(cutFrame(duration, fps), count - 1);
  const side = even(2 * LEAK_REACH * long);
  const layers = levels.map(({ frame, level }): Layer => {
    // 0 → 1 over the transition, 0.5 on the cut frame.
    const p =
      frame <= cut ? (0.5 * frame) / Math.max(1, cut) : 0.5 + (0.5 * (frame - cut)) / Math.max(1, count - 1 - cut);
    const along = (0.5 + sign * (p - 0.5) * 1.5) * long;
    const [cx, cy] = wide ? [along, across * h] : [across * w, along];

    return { frame, alpha: LEAK_PEAK * level, w: side, h: side, cx: Math.round(cx), cy: Math.round(cy) };
  });

  return { core: AMBER, rim: ROSE, layers, whites: [] };
}

interface Placed {
  frame: number;
  alpha: number;
  /** The part of the sprite (SPRITE px square) that lands on the canvas. */
  crop: [number, number, number, number];
  /** The scaled size of that part, then the exact part of it kept, and where it is laid. */
  scale: [number, number];
  keep: [number, number, number, number];
  at: [number, number];
}

// Clips a lobe to the canvas before it is scaled: nothing bigger than the frame (plus the sprite pixel the
// crop rounds out by) is ever scaled, whatever the frame size or how far off-canvas the lobe sits.
function place(layer: Layer, width: number, height: number): Placed | null {
  const left = layer.cx - layer.w / 2;
  const top = layer.cy - layer.h / 2;
  const [vl, vr] = [Math.max(0, left), Math.min(width, left + layer.w)];
  const [vt, vb] = [Math.max(0, top), Math.min(height, top + layer.h)];

  if (vr - vl < 1 || vb - vt < 1) return null;

  const [cl, cr] = [Math.floor(((vl - left) * SPRITE) / layer.w), Math.ceil(((vr - left) * SPRITE) / layer.w)];
  const [ct, cb] = [Math.floor(((vt - top) * SPRITE) / layer.h), Math.ceil(((vb - top) * SPRITE) / layer.h)];
  const [w, h] = [Math.round(((cr - cl) * layer.w) / SPRITE), Math.round(((cb - ct) * layer.h) / SPRITE)];
  const [px, py] = [Math.round(left + (cl * layer.w) / SPRITE), Math.round(top + (ct * layer.h) / SPRITE)];
  const [x0, y0] = [Math.max(0, px), Math.max(0, py)];
  const keep: Placed['keep'] = [x0 - px, y0 - py, Math.min(width, px + w) - x0, Math.min(height, py + h) - y0];

  return {
    frame: layer.frame,
    alpha: layer.alpha,
    crop: [cl, ct, cr - cl, cb - ct],
    scale: [w, h],
    keep,
    at: [x0, y0],
  };
}

function spriteSource(spec: BurnSpec, plan: Plan, seed: number, out: string): string {
  const core = rgbOf(plan.core) ?? ([255, 138, 43] as Rgb);
  const rim = rgbOf(plan.rim) ?? core;
  const stops = leakStops(1)
    .map((alpha, i) => {
      const u = i / (STOPS - 1);
      const color = hexOf(mix(core, rim, u));

      return `c${i}=${stopColor(color, u)}@${fmt(alpha)}`;
    })
    .join(':');
  const half = SPRITE / 2;
  const sigma = fmt((half / (STOPS - 1)) * 0.35);

  return (
    `gradients=s=${SPRITE}x${SPRITE}:type=radial:${stops}:nb_colors=${STOPS}:x0=${half}:y0=${half}:x1=${SPRITE - 1}:y1=${half}` +
    `:speed=0.00001:seed=${seed % 2147483647}:r=${spec.fps}:d=${fmt(1 / spec.fps)},` +
    `trim=end_frame=1,format=yuva444p,gblur=sigma=${sigma}[${out}]`
  );
}

// Static seeded dither on the light's alpha (fx-light-kit's softDither, as text): a slow falloff would otherwise
// draw clean 1-code-value contours on a dark scene. Lit pixels keep their mean alpha, empty ones stay empty.
function dither(seed: number): string {
  return (
    `lutyuv=a='if(gt(val,0),val+${DITHER},0)',noise=c0s=7:c0f=u:c3s=${2 * DITHER + 1}:c3f=u:all_seed=${seed % 2147483647},` +
    `gblur=sigma=0.7:planes=8,lutyuv=a='max(val-${DITHER},0)'`
  );
}

export interface Light {
  /** Shared filter chain text from the stream it is fed to the label it ends on (without brackets). */
  chain: (input: string, output: string) => string;
  frames: number[];
  at: string;
}

// Groups the frames that draw the same light, so each distinct light is built once and split.
export function lightsOf(spec: BurnSpec, plan: Plan, seed: number): Light[] {
  const groups = new Map<string, Light>();

  for (const layer of plan.layers) {
    const placed = place(layer, spec.width, spec.height);

    if (!placed) continue;

    const key = JSON.stringify([placed.alpha, placed.crop, placed.scale, placed.keep, placed.at]);
    const found = groups.get(key);

    if (found) {
      found.frames.push(placed.frame);
      continue;
    }

    const [cw, ch, cx, cy] = [placed.crop[2], placed.crop[3], placed.crop[0], placed.crop[1]];
    const [kx, ky, kw, kh] = placed.keep;

    groups.set(key, {
      frames: [placed.frame],
      at: `${placed.at[0]}:${placed.at[1]}`,
      chain: (input, output) =>
        `[${input}]lutyuv=a='clip(val*${fmt(placed.alpha)},0,255)',crop=${cw}:${ch}:${cx}:${cy},` +
        `scale=${placed.scale[0]}:${placed.scale[1]}:flags=bilinear,crop=${kw}:${kh}:${kx}:${ky},${dither(seed)},format=yuva420p[${output}]`,
    });
  }

  return [...groups.values()];
}

// The flat warm white of the burn: one colour frame, split per distinct alpha.
function whiteLights(plan: Plan): Light[] {
  const byAlpha = new Map<number, number[]>();

  for (const white of plan.whites) byAlpha.set(white.level, [...(byAlpha.get(white.level) ?? []), white.frame]);

  return [...byAlpha].map(([level, frames]) => ({
    frames,
    at: '0:0',
    chain: (input, output) => `[${input}]colorchannelmixer=aa=${fmt(level)}[${output}]`,
  }));
}

// Every light as a one-frame stream laid for exactly its frames: split into one stream per frame, each stamped
// on the frame grid at its own time.
function lightChains(
  spec: BurnSpec,
  source: string,
  lights: Light[],
  tag: string
): { text: string[]; layers: Array<{ label: string; at: string; frame: number }> } {
  const { id, fps } = spec;

  if (lights.length === 0) return { text: [], layers: [] };

  const text: string[] = [];
  const layers: Array<{ label: string; at: string; frame: number }> = [];
  const forks = lights.map((_, i) => `${id}${tag}f${i}`);

  text.push(
    lights.length === 1
      ? `[${source}]null[${forks[0]}]`
      : `[${source}]split=${lights.length}${forks.map((f) => `[${f}]`).join('')}`
  );

  for (const [i, light] of lights.entries()) {
    const built = `${id}${tag}b${i}`;

    text.push(light.chain(forks[i], built));

    const copies = light.frames.map((_, k) => `${id}${tag}c${i}_${k}`);

    text.push(
      light.frames.length === 1
        ? `[${built}]null[${copies[0]}]`
        : `[${built}]split=${copies.length}${copies.map((c) => `[${c}]`).join('')}`
    );

    for (const [k, frame] of light.frames.entries()) {
      const label = `${id}${tag}L${i}_${k}`;

      text.push(`[${copies[k]}]setpts=${frame}/(${fps}*TB)[${label}]`);
      layers.push({ label, at: light.at, frame });
    }
  }

  return { text, layers };
}

function lightGraph(spec: BurnSpec, base: string, plan: Plan, seed: number): string {
  const { id, fps } = spec;
  const sprite = spriteSource(spec, plan, seed, `${id}sp`);
  const lit = lightChains(spec, `${id}sp`, lightsOf(spec, plan, seed), 'a');
  const white =
    plan.whites.length > 0
      ? `color=c=${WARM_WHITE}:s=${spec.width}x${spec.height}:r=${fps}:d=${fmt(1 / fps)},format=rgba,trim=end_frame=1[${id}ws]`
      : null;
  const whites = lightChains(spec, `${id}ws`, whiteLights(plan), 'w');
  const overlays = [...lit.layers, ...whites.layers].sort((a, b) => a.frame - b.frame);
  const chain = overlays.map((o, i) => {
    const under = i === 0 ? base : `${id}o${i}`;
    const out = i === overlays.length - 1 ? spec.mix : `${id}o${i + 1}`;
    const enable = frameWindow(o.frame, o.frame + 1, fps, fmt);

    return `[${under}][${o.label}]overlay=${o.at}:enable=${enable}:eof_action=pass[${out}]`;
  });

  if (overlays.length === 0) return `[${base}]null[${spec.mix}]`;

  return [sprite, ...lit.text, ...(white ? [white] : []), ...whites.text, ...chain].join(';');
}

function seedOf(spec: BurnSpec): number {
  return fnv1a32(spec.id);
}

/** The film-burn composite: [tail] + [in] → [mix]. */
export function filmBurnGraph(spec: BurnSpec): string {
  const levels = burnLevels(spec);
  const seed = seedOf(spec);
  const base = cutSwitch({ ...spec, format: fmt, out: `${spec.id}k0` });

  if (levels.length === 0) return base.replace(`[${spec.id}k0]`, `[${spec.mix}]`);

  return `${base};${lightGraph(spec, `${spec.id}k0`, burnPlan(spec, levels, seededRandom(seed)), seed)}`;
}

/** The light-leak composite: [tail] + [in] → [mix]. */
export function lightLeakGraph(spec: BurnSpec): string {
  const { id, fps } = spec;
  const levels = burnLevels(spec);
  const seed = seedOf(spec);
  const fade =
    `[${spec.tail}]settb=AVTB,${frameGrid(fps)}[${id}tg];[${spec.in}]settb=AVTB,${frameGrid(fps)}[${id}ig];` +
    `[${id}tg][${id}ig]xfade=transition=fade:duration=${fmt(spec.duration)}:offset=0,${frameGrid(fps)}`;

  if (levels.length === 0) return `${fade}[${spec.mix}]`;

  return `${fade}[${id}k0];${lightGraph(spec, `${id}k0`, leakPlan(spec, levels, seededRandom(seed)), seed)}`;
}
