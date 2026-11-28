import type { Filter, LookInput } from '@/core/types';
import { quantizeStrength } from '@/core/footage/lut-cube';
import { presetLutValue, urlLutValue } from './lut-spec';
import type { Grade, BackgroundLayer } from '../../schemas/template.schemas';
import { revealEnableExpr } from './text';
import { parseScale, motionToFilters } from './motion';
import { CURVES_PRESETS } from '../../schemas/effects-visual.schemas';

// motionToFilters lives in ./motion (split out to keep this file under the max-lines budget) and is
// re-exported here so importers keep a single `@/editor/presets/looks` entry point.
export { motionToFilters };

// ---------------------------------------------------------------------------
// lookToFilters
// ---------------------------------------------------------------------------

type LookEntry = Filter[];

// Retro looks. Every piece is an on-device filter (no geq/displace/eq/boxblur) and every noise is seeded, so
// a render is reproducible. Anything time-driven reads `t`, never a random state.
//
// Frame jitter: crop a window that hops to a new pseudo-random offset `JITTER_RATE` times a second (sin of
// an index times a large constant, a stateless hash), then scale back up by exactly the crop's margin, so the
// output geometry equals the input's. Flicker: `hue=b` takes a per-frame expression and adds to luma.
const JITTER_RATE = 18;

function jitter(margin: number): Filter[] {
  const half = margin / 2;

  function hop(k: number): string {
    return `'${half}+${half * 0.75}*sin(floor(t*${JITTER_RATE})*${k})'`;
  }

  return [
    { type: 'crop', value: `iw-${margin}:ih-${margin}:x=${hop(12.9898)}:y=${hop(78.233)}` },
    { type: 'scale', value: `iw+${margin}:ih+${margin}` },
    // The non-uniform scale back would otherwise write a non-square SAR into the output.
    { type: 'setsar', value: '1' },
  ];
}

function flicker(depth: number, a: number, b: number): Filter {
  return { type: 'hue', value: `b='${depth}*gt(sin(t*${a})*sin(t*${b}),0.6)'` };
}

const VHS_BASE: Filter[] = [
  { type: 'rgbashift', value: 'rh=-3:bh=3:edge=smear' },
  { type: 'gblur', value: 'sigma=1.2:sigmaV=0.01' },
  { type: 'curves', value: "all='0/0.06 0.5/0.5 1/0.94'" },
  { type: 'hue', value: 's=0.75' },
  { type: 'noise', value: 'alls=14:allf=t:all_seed=7' },
];

// drawbox reads its geometry once (no per-frame `y`), so the tracking band hops: one translucent box per
// position, each gated by `enable` to its slot of a repeating cycle. Real tracking errors jump too.
const BAND_STEPS = 16;
const BAND_STEP_SECONDS = 0.15;

const TRACKING_BAND: Filter[] = Array.from({ length: BAND_STEPS }, (_, k) => ({
  type: 'drawbox',
  values: {
    x: 0,
    y: `ih*${k}/${BAND_STEPS}`,
    w: 'iw',
    h: 'ih/14',
    c: 'white@0.2',
    t: 'fill',
    enable: `'eq(floor(mod(t,${BAND_STEPS * BAND_STEP_SECONDS})/${BAND_STEP_SECONDS}),${k})'`,
  },
}));

function filmStock(opts: {
  curves: string;
  saturation: number;
  grain: number;
  seed: number;
  vignette: string;
  margin: number;
  flicker: Filter;
}): Filter[] {
  return [
    { type: 'hue', value: `s=${opts.saturation}` },
    { type: 'curves', value: opts.curves },
    { type: 'noise', value: `alls=${opts.grain}:allf=t+u:all_seed=${opts.seed}` },
    { type: 'vignette', value: opts.vignette },
    ...jitter(opts.margin),
    opts.flicker,
  ];
}

// Defensive copies are returned at call-time so downstream managers that mutate
// Filter objects in place cannot corrupt the table. The table must stay
// primitives-only (strings/numbers) so that a copy of each filter and its `values` is sufficient.
const LOOK_TABLE: Record<string, LookEntry> = {
  cinematic: [
    { type: 'eq', value: 'contrast=1.12:saturation=1.18:gamma=0.95' },
    { type: 'colorbalance', value: 'bs=0.06:rs=-0.03' },
  ],
  warm: [{ type: 'colorbalance', value: 'rs=0.08:rm=0.05:bs=-0.06' }],
  cool: [{ type: 'colorbalance', value: 'bs=0.08:bm=0.04:rs=-0.05' }],
  vintage: [
    { type: 'curves', value: 'preset=vintage' },
    { type: 'eq', value: 'saturation=0.85' },
  ],
  noir: [
    { type: 'hue', value: 's=0' },
    { type: 'eq', value: 'contrast=1.25:brightness=0.02' },
  ],
  vivid: [{ type: 'eq', value: 'saturation=1.35:contrast=1.08' }],
  dreamy: [
    { type: 'gblur', value: 'sigma=0.8' },
    { type: 'eq', value: 'brightness=0.04:saturation=1.1' },
  ],
  // LUT-backed cinema looks. The value is the LUT *name*; the FormatterManager stages its generated
  // `.cube` and rewrites it to a `lut3d=file='…'`. A single 3D LUT is a bigger, cleaner grade than the
  // eq/curves stacks above and runs on every backend (lut3d is a standard LGPL filter).
  'teal-orange': [{ type: 'lut3d', value: 'teal-orange' }],
  'warm-film': [{ type: 'lut3d', value: 'warm-film' }],
  'mono-film': [{ type: 'lut3d', value: 'mono' }],
  'noir-film': [{ type: 'lut3d', value: 'noir' }],
  'vivid-pop': [{ type: 'lut3d', value: 'vivid' }],
  'golden-hour': [{ type: 'lut3d', value: 'golden-hour' }],
  cyberpunk: [{ type: 'lut3d', value: 'cyberpunk' }],
  vaporwave: [{ type: 'lut3d', value: 'vaporwave' }],
  'bleach-bypass': [{ type: 'lut3d', value: 'bleach-bypass' }],
  'classic-chrome': [{ type: 'lut3d', value: 'classic-chrome' }],
  // Stylized looks (Phase 4): each stays LGPL-safe (no eq/geq/boxblur) — contrast/brightness tweaks go
  // through eqValueToLutyuv instead of the GPL-only `eq` filter.
  duotone: [
    { type: 'hue', value: 's=0' },
    { type: 'colorchannelmixer', value: 'rr=1.1:gg=0.95:bb=0.75:rb=0.1' },
    { type: 'lutyuv', value: eqValueToLutyuv('contrast=1.08') },
  ],
  posterize: [{ type: 'lutyuv', value: "y='floor(val/48)*48':u='floor(val/48)*48':v='floor(val/48)*48'" }],
  sketch: [
    { type: 'edgedetect', value: 'mode=colormix:high=0.3:low=0.1' },
    { type: 'lutyuv', value: eqValueToLutyuv('contrast=1.15:brightness=0.05') },
  ],
  glitch: [
    { type: 'rgbashift', value: 'rh=-5:bh=5:edge=wrap' },
    { type: 'noise', value: 'alls=6:allf=t' },
  ],
  'soft-vignette': [{ type: 'vignette', value: 'angle=PI/5' }],
  vhs: VHS_BASE,
  'vhs-tracking': [...VHS_BASE, ...TRACKING_BAND],
  // Super 8: warm, faded, saturated stock with a light grain and a gentle gate weave.
  'super-8': filmStock({
    curves: "r='0/0.04 0.5/0.56 1/1':g='0/0.02 0.5/0.5 1/0.97':b='0/0 0.5/0.42 1/0.82'",
    saturation: 1.1,
    grain: 22,
    seed: 11,
    vignette: 'angle=PI/4',
    margin: 8,
    flicker: flicker(0.25, 37, 11.3),
  }),
  // Old film: sepia, heavy grain, a deeper vignette, a bigger weave and a stronger flicker.
  'old-film': filmStock({
    curves: "r='0/0.05 0.5/0.57 1/1':g='0/0.03 0.5/0.5 1/0.95':b='0/0 0.5/0.4 1/0.78'",
    saturation: 0.3,
    grain: 34,
    seed: 23,
    vignette: 'angle=PI/3.2',
    margin: 12,
    flicker: flicker(0.4, 29, 7.1),
  }),
};

/**
 * Translates a named look preset into an array of Filter objects.
 * Returns [] for undefined or unknown look (Zod rejects unknown values upstream).
 */
export function lookToFilters(look?: LookInput): Filter[] {
  if (!look) {
    return [];
  }

  // `{ preset, strength }` blends a LUT look toward identity inside its generated `.cube` (still one
  // lut3d; strength 0 drops it). The string form and strength 1 lower exactly as before. Strength on a
  // non-LUT preset is rejected by validation (look_strength_unsupported) and ignored here.
  const { preset, strength } = typeof look === 'string' ? { preset: look, strength: undefined } : look;
  const filters = (LOOK_TABLE[preset] ?? []).map((filter) => ({
    ...filter,
    ...(filter.values && { values: { ...filter.values } }),
  }));
  const amount = quantizeStrength(strength);

  if (amount === 1 || !filters.every((filter) => filter.type === 'lut3d')) {
    return filters;
  }

  return amount === 0
    ? []
    : filters.map((filter) => ({ ...filter, value: presetLutValue(String(filter.value), amount) }));
}

// ---------------------------------------------------------------------------
// gradeToFilters
// ---------------------------------------------------------------------------

type EqField = 'brightness' | 'contrast' | 'saturation' | 'gamma';

const EQ_FIELDS: EqField[] = ['brightness', 'contrast', 'saturation', 'gamma'];

type RangeKey = 'shadows' | 'midtones' | 'highlights';
type ChannelKey = 'r' | 'g' | 'b';

const CB_RANGES: [RangeKey, string][] = [
  ['shadows', 's'],
  ['midtones', 'm'],
  ['highlights', 'h'],
];

const CB_CHANNELS: [ChannelKey, string][] = [
  ['r', 'r'],
  ['g', 'g'],
  ['b', 'b'],
];

function buildEqParts(grade: Grade): string[] {
  return EQ_FIELDS.flatMap((field) => {
    const val = grade[field];

    return val === undefined ? [] : [`${field}=${val}`];
  });
}

/**
 * Translate an `eq` filter value (`contrast`/`brightness`/`saturation`/`gamma`) into an equivalent
 * LGPL `lutyuv` expression. The `eq` filter is GPL-only, so the on-device LGPL engine can't run it;
 * lutyuv replicates eq's per-channel LUT math — luma = pow((y-0.5)·contrast+0.5+brightness, 1/gamma),
 * chroma = (c-128)·saturation+128 — within ~50 dB PSNR of eq. Unknown keys fall back to identity.
 */
export function eqValueToLutyuv(eqValue: string): string {
  const params: Record<string, number> = { contrast: 1, brightness: 0, saturation: 1, gamma: 1 };

  for (const part of eqValue.split(':')) {
    const [key, raw] = part.split('=');
    const value = Number(raw);

    if (key in params && Number.isFinite(value)) {
      params[key] = value;
    }
  }

  const luma = `clip(pow(clip((val/255-0.5)*${params.contrast}+0.5+${params.brightness},0,1),1/${params.gamma})*255,0,255)`;
  const chroma = `clip((val-128)*${params.saturation}+128,0,255)`;

  return `y='${luma}':u='${chroma}':v='${chroma}'`;
}

function buildCbParts(grade: Grade): string[] {
  const { colorBalance } = grade;

  if (!colorBalance) {
    return [];
  }

  const parts: string[] = [];

  for (const [range, rangeSuffix] of CB_RANGES) {
    const rangeObj = colorBalance[range];

    for (const [channel, channelPrefix] of CB_CHANNELS) {
      const value = rangeObj?.[channel];

      if (value !== undefined) {
        parts.push(`${channelPrefix}${rangeSuffix}=${value}`);
      }
    }
  }

  return parts;
}

// The preset lands unquoted in `curves=preset=<name>`: one of FFmpeg's names, checked again here so a
// descriptor that skipped validation cannot chain a filter through it.
function curvesPreset(name: string): string {
  if (!(CURVES_PRESETS as readonly string[]).includes(name)) {
    throw new Error(`Unsafe grade.curvesPreset "${name}": use one of ${CURVES_PRESETS.join(', ')}`);
  }

  return name;
}

/**
 * Translates a Grade descriptor object into an ordered array of Filter objects.
 * Emission order: atadenoise, bilateral (luma), bilateral (chroma), lut3d, eq, hue, colorbalance, unsharp, gblur, noise,
 * curves.
 * Returns [] for undefined or empty grade.
 */
export function gradeToFilters(grade?: Grade): Filter[] {
  if (!grade) {
    return [];
  }

  const filters: Filter[] = [];

  // Denoise runs first, on the untouched pixels: the colour steps below would amplify the noise it removes.
  if (grade.denoise !== undefined && grade.denoise > 0) filters.push(...denoiseFilters(grade.denoise));
  // A user LUT (camera Log → Rec.709, a colourist's cube) converts the footage next, so the eq/balance/
  // curves adjustments below work on display-referred pixels.
  addMapped(filters, grade.lut, (lut) => ({ type: 'lut3d', value: urlLutValue(lut.url, lut.strength) }));
  addParts(filters, buildEqParts(grade), 'eq');
  addMapped(filters, grade.hue, (hue) => ({ type: 'hue', value: `h=${hue}` }));
  addParts(filters, buildCbParts(grade), 'colorbalance');
  addPositive(filters, grade.sharpen, sharpenFilter);
  addPositive(filters, grade.blur, (blur) => ({ type: 'gblur', value: `sigma=${blur}` }));
  // A grain that rounds to strength 0 is a no-op: no noise filter.
  addPositive(filters, grade.grain === undefined ? undefined : Math.round(grade.grain * 20), (strength) => ({
    type: 'noise',
    value: `alls=${strength}:allf=t+u`,
  }));
  addMapped(filters, grade.curvesPreset, (preset) => ({
    type: 'curves',
    value: `preset=${curvesPreset(preset)}`,
  }));

  return filters;
}

/** The filters grade.denoise lowers to: they all run first (see `mergeBackgroundSugar`), before any colour step. */
export const DENOISE_FILTER_TYPES: readonly string[] = ['atadenoise', 'bilateral'];

/**
 * grade.denoise → a temporal pass, then two edge-preserving spatial passes (hqdn3d is GPL-only):
 * - atadenoise, adaptive temporal averaging. Strength scales the thresholds linearly from 0 (A up to 0.05,
 *   B twice A) and the window (5, or 7 from half strength: frames held in memory, capped for the phone). A stays
 *   under 13 luma levels so a hard cut between two clearly different frames (16+ levels apart) is never
 *   averaged: no ghost; a cut under that blends over a few frames (3 at 6 levels, 2 at 10, 0 from 14 with the
 *   7-frame window). That ceiling is also why it alone barely touches grain above ~13 levels.
 * - bilateral on luma, then on chroma (`planes=1`, `planes=6`): spatial, so no motion smear and no cut ghost
 *   whatever the grain. sigmaR (the range a pixel may differ and still be averaged) sits above the grain and
 *   below real edges, so detail survives. Chroma, the worst noise of a phone and cheap to flatten (colour
 *   detail is low), gets a larger radius and range than luma.
 * At 1080p a full-strength denoise costs about 75 ms of CPU per frame net of decode and scale (window 7 about
 * 28, luma bilateral 25, chroma 12; desktop arm64, single thread): 1.9x the 39 ms of the temporal-only
 * version (window 9) it replaces.
 */
function denoiseFilters(strength: number): Filter[] {
  const a = (0.05 * strength).toFixed(3);
  const b = (0.1 * strength).toFixed(3);
  const planes = [0, 1, 2].map((plane) => `${plane}a=${a}:${plane}b=${b}`).join(':');
  const window = 5 + 2 * Math.round(strength);
  const luma = `sigmaS=${(0.5 + 2 * strength).toFixed(2)}:sigmaR=${(0.04 + 0.08 * strength).toFixed(3)}:planes=1`;
  const chroma = `sigmaS=${(1 + 2 * strength).toFixed(2)}:sigmaR=${(0.1 + 0.25 * strength).toFixed(3)}:planes=6`;

  return [
    { type: 'atadenoise', value: `${planes}:s=${window}` },
    { type: 'bilateral', value: luma },
    { type: 'bilateral', value: chroma },
  ];
}

/**
 * grade.sharpen → unsharp on luma only (5x5 kernel, amount up to 1.2: past that the edges halo), chroma
 * untouched (ca=0). The amount is explicit because unsharp's own default is 1.
 */
function sharpenFilter(strength: number): Filter | undefined {
  const amount = (strength * 1.2).toFixed(2);

  // An amount that rounds to 0.00 changes nothing: no filter.
  if (Number(amount) === 0) return undefined;

  return { type: 'unsharp', value: `lx=5:ly=5:la=${amount}:cx=5:cy=5:ca=0` };
}

function addMapped<T>(filters: Filter[], value: T | undefined, create: (value: T) => Filter): void {
  if (value !== undefined) filters.push(create(value));
}

function addParts(filters: Filter[], parts: string[], type: string): void {
  if (parts.length > 0) filters.push({ type, value: parts.join(':') });
}

function addPositive(
  filters: Filter[],
  value: number | undefined,
  create: (value: number) => Filter | undefined
): void {
  if (value === undefined || value <= 0) return;

  const filter = create(value);

  if (filter) filters.push(filter);
}

// ---------------------------------------------------------------------------
// letterboxToFilters
// ---------------------------------------------------------------------------

type LetterboxContext = {
  /** Output scale as 'W:H', e.g. '1280:720' — used only to decide whether bars are needed. */
  scale: string;
};

/**
 * Translates a Letterbox descriptor into two drawbox filters simulating a wider aspect ratio via
 * horizontal bars, top and bottom. A no-op ([]) when the target aspect is narrower than or equal to
 * the frame's own aspect ratio, OR when it's wide enough that the resulting bar rounds to less than
 * a pixel — FFmpeg's drawbox treats an `h` that truncates to 0 as "full input height", so a
 * sub-pixel bar would fill the ENTIRE frame with the bar colour instead of doing nothing.
 */
export function letterboxToFilters(
  letterbox: { aspect: number; color?: string } | undefined,
  ctx: LetterboxContext
): Filter[] {
  if (!letterbox) {
    return [];
  }

  const { w, h } = parseScale(ctx.scale);

  if (letterbox.aspect <= w / h) {
    return [];
  }

  if ((h - w / letterbox.aspect) / 2 < 1) {
    return [];
  }

  const color = letterbox.color ?? 'black';
  const barHeight = `(ih-iw/${letterbox.aspect})/2`;

  return [
    { type: 'drawbox', values: { x: 0, y: 0, w: 'iw', h: barHeight, c: `${color}@1`, t: 'fill' } },
    { type: 'drawbox', values: { x: 0, y: `ih-${barHeight}`, w: 'iw', h: barHeight, c: `${color}@1`, t: 'fill' } },
  ];
}

// ---------------------------------------------------------------------------
// layersToFilters
// ---------------------------------------------------------------------------

/**
 * Translates an array of BackgroundLayer descriptors into drawbox Filter objects.
 *
 * NOTE: Gradient layers need a `gradients` lavfi source input and an overlay map,
 * which cannot be expressed as a plain section filter — they are intentionally
 * skipped here and compiled by the input/maps pipeline.
 *
 * Layers without a color AND without a border AND without a gradient are also skipped
 * (nothing to draw). A layer with a `border` emits a second drawbox with a numeric
 * thickness `t=<width>` after the fill — or alone for outline-only layers.
 *
 * A layer `reveal` gates the fill AND border drawboxes with `enable='gte(t,delay)'` — drawbox has
 * no alpha expression, so a solid layer POPS in at the reveal delay (the timeline gate is core
 * LGPL, on-device-safe). Gradient layers get the full fade/slide entrance instead, via the
 * overlay-motion machinery in MapManager.addGradientOverlay.
 */
// Drawbox filters for a single background layer: nothing for a gradient (compiled by the input/maps
// pipeline), a `fill` drawbox for a color, and a numeric-thickness drawbox for a border — each gated
// by the layer `reveal` timeline. See layersToFilters for the full contract.
function layerToDrawboxFilters(layer: BackgroundLayer): Filter[] {
  if (layer.gradient) {
    // Gradient layers are compiled by the input/maps pipeline, not as section filters.
    return [];
  }

  const opacity = layer.opacity ?? 1;
  const geometry = {
    x: layer.x ?? 0,
    y: layer.y ?? 0,
    w: layer.w ?? 'iw',
    h: layer.h ?? 'ih',
  };
  const enable = revealEnableExpr(layer.reveal);
  const gate = enable === undefined ? {} : { enable };

  const filters: Filter[] = [];

  if (layer.color) {
    filters.push({
      type: 'drawbox',
      values: { ...geometry, c: `${layer.color}@${opacity}`, t: 'fill', ...gate },
    });
  }

  if (layer.border) {
    filters.push({
      type: 'drawbox',
      values: { ...geometry, c: `${layer.border.color}@${opacity}`, t: layer.border.width, ...gate },
    });
  }

  return filters;
}

export function layersToFilters(layers: BackgroundLayer[] | undefined): Filter[] {
  if (!layers || layers.length === 0) {
    return [];
  }

  const filters: Filter[] = [];

  for (const layer of layers) {
    filters.push(...layerToDrawboxFilters(layer));
  }

  return filters;
}
