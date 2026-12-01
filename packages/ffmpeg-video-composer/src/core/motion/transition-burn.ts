// The `film-burn` and `light-leak` designed transitions: warm light laid over the switch from the outgoing to
// the incoming scene, peaking on the cut frame.
//
// film-burn is a cut on the beat (transition-hit.ts: the incoming scene replaces the outgoing one on the
// midpoint frame) under a burn that blooms from one frame edge: an amber lobe that grows as it brightens, a
// flat warm white that takes over near the peak (the cut frame, the brightest of the clip), then the same
// lobe decaying over the next scene. light-leak keeps the crossfade (the scenes dissolve) and sweeps two
// softer lobes (amber and rose) across the frame, centred on it at the cut and never covering it.
//
// The light is the fx "leak" sprite (editor/presets/fx-leak.ts: the bell profile with a hot core, one
// `gradients` source rendered once, lightly blurred). Every level frame takes its own copy of it, its alpha
// scaled by the level (lutyuv), scaled to that frame's size and laid for exactly that frame, so there is no
// per-pixel expression. Frames outside the burn are the plain scenes. Deterministic: the edge, the place on
// it and the sweep's direction come from one seeded stream per boundary (fnv1a32 of its id). Filters: gradients,
// format, gblur, split, lutyuv, scale, setpts, color, colorchannelmixer, overlay, xfade: all on the on-device
// allowlist.

import { parseEasing, type EasingSpec } from './easing';
import { fmt } from './hermite';
import { fnv1a32, seededRandom } from '../determinism/hash';
import { cutFrame, cutSwitch, frameCount, frameGrid, frameWindow } from './transition-hit';
import { leakStops, stopColor } from '../../editor/presets/fx-leak';

/** Default curve of the rise and the decay: a soft start, a quick bloom. */
export const BURN_EASE = 'cubic-bezier(0.4, 0, 0.6, 1)';
/** Levels below this are not drawn: the frame stays the plain scene. */
const MIN_LEVEL = 0.03;
const AMBER = '#FF8A2B';
const ROSE = '#FF6A7A';
const WARM_WHITE = '0xFFF3DC';
/** Side of the sprite's one rendered frame; it is scaled up per level frame. */
const SPRITE = 96;
/** Share of the frame's long side the burn's lobe reaches at the peak. */
const BURN_REACH = 0.85;
/** The leak's lobes, as shares of the frame's long side. */
const LEAK_REACH = [0.6, 0.4];
/** Peak alpha of the leak's first lobe (the second carries LEAK_BALANCE of it). */
const LEAK_PEAK = 0.85;
const LEAK_BALANCE = 0.7;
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
    const level = frame === cut ? 1 : Math.min(0.97, Math.max(0, fn(Math.max(0, Math.min(1, u)))));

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

interface Layer {
  /** Level frame, the sprite (index into the sprites), its alpha scale, size and place (top-left, px). */
  frame: number;
  sprite: number;
  alpha: number;
  w: number;
  h: number;
  x: number;
  y: number;
}

interface Plan {
  /** Colour of each sprite. */
  sprites: string[];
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

    return {
      frame,
      sprite: 0,
      alpha: Math.min(1, 0.25 + 4 * level * level),
      w: side,
      h: side,
      x: Math.round(cx - side / 2),
      y: Math.round(cy - side / 2),
    };
  });
  const whites = levels
    .filter((l) => l.level > WHITE_FROM)
    .map(({ frame, level }) => ({ frame, level: WHITE_PEAK * ((level - WHITE_FROM) / (1 - WHITE_FROM)) ** 1.5 }));

  return { sprites: [AMBER], layers, whites };
}

// The leak: two lobes sweeping along the frame's long side, centred on it on the cut frame.
function leakPlan(spec: BurnSpec, levels: BurnLevel[], random: () => number): Plan {
  const { width: w, height: h, duration, fps } = spec;
  const wide = w >= h;
  const sign = random() < 0.5 ? 1 : -1;
  const across = 0.35 + random() * 0.3;
  const long = Math.max(w, h);
  const count = frameCount(duration, fps);
  const cut = Math.min(cutFrame(duration, fps), count - 1);
  const layers = levels.flatMap(({ frame, level }) => {
    // 0 → 1 over the transition, 0.5 on the cut frame.
    const p =
      frame <= cut ? (0.5 * frame) / Math.max(1, cut) : 0.5 + (0.5 * (frame - cut)) / Math.max(1, count - 1 - cut);
    const sweep = sign * (p - 0.5);

    return LEAK_REACH.map((share, sprite): Layer => {
      const rx = share * long;
      const lag = sprite === 0 ? 0 : -0.14 * sign;
      const along = (0.5 + (sweep + lag) * 1.5) * long;
      const [cx, cy] = wide ? [along, across * h] : [across * w, along];
      const side = even(2 * rx);
      const alpha = LEAK_PEAK * level * (sprite === 0 ? 1 : LEAK_BALANCE);

      return { frame, sprite, alpha, w: side, h: side, x: Math.round(cx - side / 2), y: Math.round(cy - side / 2) };
    });
  });

  return { sprites: [AMBER, ROSE], layers, whites: [] };
}

function spriteSource(spec: BurnSpec, color: string, index: number, seed: number, out: string): string {
  const stops = leakStops(1)
    .map((alpha, i) => `c${i}=${stopColor(color, i / 7)}@${fmt(alpha)}`)
    .join(':');
  const half = SPRITE / 2;
  const sigma = fmt((half / 7) * 0.35);

  return (
    `gradients=s=${SPRITE}x${SPRITE}:type=radial:${stops}:nb_colors=8:x0=${half}:y0=${half}:x1=${SPRITE - 1}:y1=${half}` +
    `:speed=0.00001:seed=${(seed + index) % 2147483647}:r=${spec.fps}:d=${fmt(1 / spec.fps)},` +
    `trim=end_frame=1,format=yuva444p,gblur=sigma=${sigma}[${out}]`
  );
}

function lightGraph(spec: BurnSpec, base: string, plan: Plan, seed: number): string {
  const { id, fps } = spec;
  const sources = plan.sprites.map((color, i) => spriteSource(spec, color, i, seed, `${id}sp${i}`));
  const forks = plan.sprites.map((_, i) => {
    const users = plan.layers.filter((l) => l.sprite === i).length;

    return `[${id}sp${i}]split=${Math.max(1, users)}${Array.from({ length: Math.max(1, users) }, (_, k) => `[${id}s${i}_${k}]`).join('')}`;
  });
  const used = plan.sprites.map(() => 0);
  const lights = plan.layers.map((layer, n) => {
    const k = used[layer.sprite]++;

    return (
      `[${id}s${layer.sprite}_${k}]lutyuv=a='clip(val*${fmt(layer.alpha)},0,255)',scale=${layer.w}:${layer.h}:flags=bilinear,` +
      `setpts=${layer.frame}/(${fps}*TB)[${id}L${n}]`
    );
  });
  const whiteSources = plan.whites.map(
    (l, i) =>
      `color=c=${WARM_WHITE}:s=${spec.width}x${spec.height}:r=${fps}:d=${fmt((frameCount(spec.duration, fps) + 1) / fps)},` +
      `format=rgba,colorchannelmixer=aa=${fmt(l.level)},${frameGrid(fps)}[${id}W${i}]`
  );
  const overlays = [
    ...plan.layers.map((layer, n) => ({
      top: `${id}L${n}`,
      at: `${layer.x}:${layer.y}`,
      frame: layer.frame,
    })),
    ...plan.whites.map((l, i) => ({ top: `${id}W${i}`, at: '0:0', frame: l.frame })),
  ].sort((a, b) => a.frame - b.frame);
  const chain = overlays.map((o, i) => {
    const under = i === 0 ? base : `${id}o${i}`;
    const out = i === overlays.length - 1 ? spec.mix : `${id}o${i + 1}`;
    const enable = frameWindow(o.frame, o.frame + 1, fps, fmt);

    return `[${under}][${o.top}]overlay=${o.at}:enable=${enable}:eof_action=pass[${out}]`;
  });

  return [...sources, ...forks, ...lights, ...whiteSources, ...chain].join(';');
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
