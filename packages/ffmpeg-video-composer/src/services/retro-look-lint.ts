// Advisories for tuned retro looks (schemas/retro-look.schemas.ts), on the motion-warning channel like the
// composite and mask advisories (script-lint.ts). Render-free, never errors:
// - look_strength_zero: a look at strength 0 lowers to nothing (drop it, or raise the strength).
// - vhs_tracking_off: "vhs-tracking" with its tracking off is plain "vhs".
// - retro_look_flat: every texture of the look turned off (grain/noise, marks, weave, flicker): only a
//   colour grade is left, which a LUT look does better.
// - halation_unavailable (only when the caller names the target build's capabilities): a film look asks for
//   halation on a build without alphamerge, so its glow is skipped.

import type { MotionWarning } from './motion-lint';

type Bag = Record<string, unknown>;

interface LookSite {
  look: Bag;
  path: string;
}

/** What the target build can do; unknown when omitted. */
export interface RetroLookCapabilities {
  /** alphamerge (the halation glow's alpha). */
  masks?: boolean;
}

const DEFAULT_HALATION: Partial<Record<string, number>> = { 'super-8': 0.5, 'old-film': 0.3 };

// The amounts that give each look its texture; a look with all of them at 0 is a plain grade.
const TEXTURES: Record<string, string[]> = {
  vhs: ['noise', 'bleed'],
  'vhs-tracking': ['noise', 'bleed'],
  'super-8': ['grain', 'weave', 'flicker'],
  'old-film': ['grain', 'scratches', 'dust', 'weave', 'flicker'],
};

function bag(value: unknown): Bag | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Bag) : undefined;
}

function lookSites(template: unknown): LookSite[] {
  const root = bag(template);
  const global = bag(bag(root?.global)?.look);
  const sections = Array.isArray(root?.sections) ? (root.sections as unknown[]) : [];

  return [
    ...(global ? [{ look: global, path: 'global.look' }] : []),
    ...sections.flatMap((section, index) => {
      const look = bag(bag(section)?.look);

      return look ? [{ look, path: `sections[${index}].look` }] : [];
    }),
  ];
}

function isFlat(preset: string, options: Bag): boolean {
  const textures = TEXTURES[preset];

  if (textures.some((key) => options[key] !== 0)) return false;

  if (preset === 'vhs' || preset === 'vhs-tracking') {
    const tracking = options.tracking ?? (preset === 'vhs-tracking' ? 'occasional' : 'off');

    return options.headSwitch === false && tracking === 'off';
  }

  return true;
}

function strengthZero(preset: string, path: string): MotionWarning {
  return {
    path: `${path}.strength`,
    code: 'look_strength_zero',
    severity: 'warn',
    message: `look "${preset}" at strength 0 does nothing`,
    hint: 'Drop the look, or raise strength (0.3–1).',
  };
}

function trackingOff(preset: string, options: Bag, path: string): MotionWarning[] {
  if (preset !== 'vhs-tracking' || options.tracking !== 'off') return [];

  return [
    {
      path: `${path}.options.tracking`,
      code: 'vhs_tracking_off',
      severity: 'warn',
      message: '"vhs-tracking" with tracking "off" is plain "vhs"',
      hint: 'Use the "vhs" preset, or pick a tracking frequency ("rare", "occasional", "constant").',
    },
  ];
}

function flat(preset: string, options: Bag, path: string): MotionWarning[] {
  if (!isFlat(preset, options)) return [];

  return [
    {
      path: `${path}.options`,
      code: 'retro_look_flat',
      severity: 'warn',
      message: `every texture of "${preset}" is off: only its colour grade is left`,
      hint: 'Keep at least one texture (grain, noise, marks, weave or flicker), or use a LUT look for a plain grade.',
    },
  ];
}

function halationUnavailable(
  preset: string,
  options: Bag,
  path: string,
  caps: RetroLookCapabilities | undefined
): MotionWarning[] {
  const halation = typeof options.halation === 'number' ? options.halation : DEFAULT_HALATION[preset];

  if (caps?.masks !== false || (halation ?? 0) <= 0) return [];

  return [
    {
      path: `${path}.options.halation`,
      code: 'halation_unavailable',
      severity: 'warn',
      message: `"${preset}" halation needs alphamerge, absent from the target build: the glow is skipped`,
      hint: 'Rebuild the on-device engine (scripts/ffmpeg/build-engine.sh), or set halation to 0.',
    },
  ];
}

function siteWarnings({ look, path }: LookSite, caps: RetroLookCapabilities | undefined): MotionWarning[] {
  const preset = String(look.preset);

  if (!(preset in TEXTURES)) return [];

  if (look.strength === 0) return [strengthZero(preset, path)];

  const options = bag(look.options) ?? {};

  return [
    ...trackingOff(preset, options, path),
    ...flat(preset, options, path),
    ...halationUnavailable(preset, options, path, caps),
  ];
}

export function collectRetroLookWarnings(template: unknown, caps?: RetroLookCapabilities): MotionWarning[] {
  return lookSites(template).flatMap((site) => siteWarnings(site, caps));
}
