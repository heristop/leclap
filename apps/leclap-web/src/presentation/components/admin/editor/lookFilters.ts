// Pure CSS-filter approximations of the engine's looks and grades, used only to make
// the builder's preview thumbnails *look* like the chosen effect. These are deliberately
// rough stand-ins — the real grade is applied by FFmpeg at compile time — but they let an
// author pick a look/grade visually instead of by name.
import type { Grade } from '../templateEditorModel';
import type { LOOK_PRESETS } from 'ffmpeg-video-composer/src/schemas/effects.schemas.ts';

export type LookName = (typeof LOOK_PRESETS)[number];

// Per-look CSS `filter` string approximating the preset's mood on a sample image.
// Typed as a partial record so an unknown look name reads `undefined` (→ 'none').
const LOOK_FILTERS: Partial<Record<string, string>> = {
  cinematic: 'contrast(1.18) saturate(1.1) brightness(0.96)',
  warm: 'sepia(0.35) saturate(1.25) hue-rotate(-12deg) brightness(1.04)',
  cool: 'saturate(1.05) hue-rotate(18deg) brightness(1.02)',
  vintage: 'sepia(0.55) contrast(0.92) saturate(0.85) brightness(1.05)',
  noir: 'grayscale(1) contrast(1.3) brightness(0.95)',
  vivid: 'saturate(1.7) contrast(1.08)',
  dreamy: 'blur(1.2px) brightness(1.12) saturate(1.15)',
  // LUT-backed looks (lut3d) — CSS stand-ins for their .cube grades.
  'teal-orange': 'contrast(1.12) saturate(1.2) sepia(0.12) hue-rotate(-6deg)',
  'warm-film': 'sepia(0.3) saturate(1.12) brightness(1.04) contrast(1.05)',
  'mono-film': 'grayscale(1) contrast(1.06)',
  'noir-film': 'grayscale(1) contrast(1.38) brightness(0.94)',
  'vivid-pop': 'saturate(1.75) contrast(1.12)',
  'golden-hour': 'sepia(0.3) saturate(1.2) hue-rotate(-8deg) brightness(1.05) contrast(1.04)',
  // sepia first gives greys a warm base that hue-rotate then swings to magenta (hue-rotate alone cannot tint neutrals).
  cyberpunk: 'sepia(0.3) hue-rotate(-95deg) saturate(1.5) contrast(1.15) brightness(0.95)',
  vaporwave: 'saturate(1.2) contrast(0.85) hue-rotate(-30deg) brightness(1.08)',
  'bleach-bypass': 'saturate(0.5) contrast(1.3)',
  'classic-chrome': 'saturate(0.75) contrast(1.05) brightness(0.98)',
  // Stylized looks (Phase 4) — CSS stand-ins for their filter stacks.
  duotone: 'grayscale(1) sepia(0.4) hue-rotate(190deg) saturate(1.8) contrast(1.1)',
  posterize: 'contrast(1.4) saturate(1.3)',
  sketch: 'grayscale(1) contrast(1.6) brightness(1.1)',
  glitch: 'saturate(1.8) hue-rotate(15deg) contrast(1.15)',
  'soft-vignette': 'brightness(0.96) contrast(1.05)',
  // Retro looks: tape is soft, lifted and a little cool; Super 8 warm, saturated and soft; old film a toned
  // monochrome print.
  vhs: 'saturate(0.9) contrast(0.88) brightness(1.05) hue-rotate(-4deg) blur(0.7px)',
  'vhs-tracking': 'saturate(0.9) contrast(0.88) brightness(1.05) hue-rotate(-4deg) blur(0.7px)',
  'super-8': 'sepia(0.4) saturate(1.6) contrast(1.08) blur(0.4px)',
  'old-film': 'grayscale(1) sepia(0.55) contrast(1.15) brightness(0.95)',
};

type Tune = { strength?: number; options?: Record<string, unknown> };

const num = (options: Record<string, unknown>, key: string, fallback: number): number =>
  typeof options[key] === 'number' ? options[key] : fallback;

const fixed = (value: number): string => String(Math.round(value * 10000) / 10000);

// A tuned retro look's preview: the same CSS stand-in, each amount scaled by strength and its options
// (warmth → sepia, tone → sepia/hue, bleed → blur, halation → a touch of brightness).
const RETRO_PREVIEWS: Partial<Record<string, (s: number, o: Record<string, unknown>) => string>> = {
  vhs: (s, o) =>
    `saturate(${fixed(1 - 0.1 * s)}) contrast(${fixed(1 - 0.12 * s)}) brightness(${fixed(1 + 0.05 * s)}) hue-rotate(${fixed(-4 * s)}deg) blur(${fixed((0.35 + 0.35 * num(o, 'bleed', 1)) * s)}px)`,
  'super-8': (s, o) =>
    `sepia(${fixed(0.4 * num(o, 'warmth', 1) * s)}) saturate(${fixed(1 + 0.6 * s)}) contrast(${fixed(1 + 0.08 * s)}) brightness(${fixed(1 + 0.06 * num(o, 'halation', 0.5) * s)}) blur(${fixed(0.4 * s)}px)`,
  'old-film': (s, o) => {
    const tone = typeof o.tone === 'string' ? o.tone : 'sepia';
    const sepia = tone === 'mono' ? 0 : 0.55 * s;
    const hue = tone === 'cyan' ? ` hue-rotate(${fixed(170 * s)}deg)` : '';

    return `grayscale(${fixed(s)}) sepia(${fixed(sepia)})${hue} contrast(${fixed(1 + 0.15 * s)}) brightness(${fixed(1 - 0.05 * num(o, 'vignette', 1) * s)})`;
  },
};
RETRO_PREVIEWS['vhs-tracking'] = RETRO_PREVIEWS.vhs;

// The CSS filter for a look name (and its tuned strength/options), or 'none' for an unknown/cleared look.
export function lookFilter(look: string | undefined, tune?: Tune): string {
  if (!look) return 'none';

  const preview = RETRO_PREVIEWS[look];

  if (!preview || !isTuned(tune)) return LOOK_FILTERS[look] ?? 'none';

  const strength = tune.strength ?? 1;

  return strength <= 0 ? 'none' : preview(strength, tune.options ?? {});
}

function isTuned(tune: Tune | undefined): tune is Tune {
  return tune?.strength !== undefined || Object.keys(tune?.options ?? {}).length > 0;
}

// The default value for each grade field (matches the schema's documented defaults).
// Used both to seed sliders and to omit unchanged fields from the descriptor.
export const GRADE_DEFAULTS = {
  brightness: 0,
  contrast: 1,
  saturation: 1,
  gamma: 1,
  hue: 0,
  blur: 0,
  // Film-grain strength (effects-pack) — lowered to the FFmpeg `noise` filter; 0 = no grain.
  grain: 0,
  // White balance: -1 cool .. +1 warm, and -1 green .. +1 magenta; lowered to one colorbalance.
  temperature: 0,
  tint: 0,
} as const;

export type GradeKey = keyof typeof GRADE_DEFAULTS;

// The engine's white balance (looks.ts buildWhiteBalanceParts): temperature and tint move the RGB channels by
// the same offsets over every tonal range, with the green/red-blue offset that keeps a neutral's luma.
// Duplicated here (the web bundle does not import the engine's lowering); lookFilters.test.ts checks the parity.
const TEMPERATURE_STRENGTH = 0.12;
const TINT_STRENGTH = 0.1;
// FFmpeg's colorbalance scales every offset it is given by 0.7 before adding it, so the effective shift of a
// parameter p is 0.7 p (0.12 reads as about 21 levels). The preview matrix carries the effective shift.
const COLORBALANCE_SCALE = 0.7;

/** The effective 0..1 channel shifts the engine's white balance applies (colorbalance's 0.7 scale included). */
export function whiteBalanceOffsets(temperature: number, tint: number): [number, number, number] {
  const t = temperature * TEMPERATURE_STRENGTH;
  const n = tint * TINT_STRENGTH;
  const cancel = (n * 0.587) / (0.299 + 0.114);

  return [t + cancel, (-t * (0.299 - 0.114)) / 0.587 - n, -t + cancel].map((offset) => offset * COLORBALANCE_SCALE) as [
    number,
    number,
    number,
  ];
}

// A CSS stand-in for grade.temperature / grade.tint: an SVG feColorMatrix (in a data URI, so the filter string
// stays self-contained) that adds the engine's per-channel offsets. Unlike hue-rotate or sepia it moves greys and
// leaves other hues in place, as the engine does.
function whiteBalancePreview(temperature: number, tint: number): string[] {
  if (temperature === 0 && tint === 0) return [];

  const [r, g, b] = whiteBalanceOffsets(temperature, tint);
  const row = (i: number, offset: number): string =>
    [0, 1, 2, 3].map((col) => (col === i ? 1 : 0)).join(' ') + ` ${fixed(offset)}`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg"><filter id="wb" color-interpolation-filters="sRGB">` +
    `<feColorMatrix type="matrix" values="${row(0, r)} ${row(1, g)} ${row(2, b)} 0 0 0 1 0"/></filter></svg>`;

  return [`url("data:image/svg+xml,${encodeURIComponent(svg)}#wb")`];
}

// A CSS `filter` string approximating a grade. gamma has no direct CSS analogue, so
// it is folded into brightness (gamma<1 darkens, >1 brightens) for the preview only.
export function gradeFilter(grade: Grade | undefined): string {
  if (!grade) return 'none';

  const brightness = (grade.brightness ?? 0) + 1;
  const gammaAsBrightness = 1 / (grade.gamma ?? 1);
  const parts = [
    `brightness(${(brightness * gammaAsBrightness).toFixed(3)})`,
    `contrast(${grade.contrast ?? 1})`,
    `saturate(${grade.saturation ?? 1})`,
    `hue-rotate(${grade.hue ?? 0}deg)`,
    `blur(${grade.blur ?? 0}px)`,
    ...whiteBalancePreview(grade.temperature ?? 0, grade.tint ?? 0),
  ];

  return parts.join(' ');
}

// One colour treatment (a look preset and/or a fine-tune grade) — either a section's own or the
// whole-video one authored in the Advanced panel (EditorState.globalLook/globalGrade).
export interface LookGradeTreatment {
  look?: string;
  /** A tuned look's strength and options (EditorSection.lookTune). */
  lookTune?: Tune;
  grade?: Grade;
}

// The combined CSS filter for a backdrop: the section's look+grade first, THEN the whole-video
// look+grade — mirroring SegmentBuilder.injectSugarFilters, which appends the global decorations
// after the section's own background sugar (CSS filters apply left-to-right, like the chain).
// Returns undefined when nothing is set so callers can skip the style entirely.
export function combinedLookGradeFilter(section: LookGradeTreatment, global: LookGradeTreatment): string | undefined {
  const parts = [
    lookFilter(section.look, section.lookTune),
    gradeFilter(section.grade),
    lookFilter(global.look, global.lookTune),
    gradeFilter(global.grade),
  ].filter((part) => part !== 'none');

  if (parts.length === 0) return undefined;

  return parts.join(' ');
}

export type ColorBalance = NonNullable<Grade['colorBalance']>;
export type ColorBalanceRange = keyof ColorBalance;
export type ColorChannel = 'r' | 'g' | 'b';

export const COLOR_BALANCE_RANGES: ColorBalanceRange[] = ['shadows', 'midtones', 'highlights'];
export const COLOR_CHANNELS: ColorChannel[] = ['r', 'g', 'b'];

// Drop colorBalance ranges whose every channel is 0 (a no-op shift), then the whole object when
// nothing remains — so nudging a slider to zero cleans the descriptor back up.
function pruneColorBalance(balance: ColorBalance | undefined): ColorBalance | undefined {
  if (!balance) return undefined;

  const out: ColorBalance = {};

  for (const range of COLOR_BALANCE_RANGES) {
    const shift = balance[range];

    if (shift && COLOR_CHANNELS.some((ch) => (shift[ch] ?? 0) !== 0)) out[range] = shift;
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

// Drop any slider field still at its default, an all-zero colorBalance and an empty curvesPreset,
// returning `undefined` when nothing remains — so buildDescriptor never writes a no-op grade. Keys
// the sliders do not manage (denoise, sharpen, lut) pass through untouched.
export function pruneGrade(grade: Grade): Grade | undefined {
  const out: Grade = { ...grade };
  const colorBalance = pruneColorBalance(grade.colorBalance);

  delete out.colorBalance;

  if (colorBalance) out.colorBalance = colorBalance;

  if (!grade.curvesPreset) delete out.curvesPreset;

  for (const key of Object.keys(GRADE_DEFAULTS) as GradeKey[]) {
    if (out[key] === undefined || out[key] === GRADE_DEFAULTS[key]) delete out[key];
  }

  return Object.keys(out).length > 0 ? out : undefined;
}
