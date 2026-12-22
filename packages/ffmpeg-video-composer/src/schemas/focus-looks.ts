// The looks of a walkthrough spotlight. Pure. A `look` names a preset that gives every value; each explicit key of
// the focus adjusts one of them, inside the bounds the schema validates. classic is the spotlight as it always was
// (layout-walkthrough-marks.ts) and the engine default; the other looks are drawn by layout-walkthrough-looks.ts.

export const FOCUS_LOOKS = ['classic', 'soft', 'rounded', 'ring', 'lift'] as const;
export type FocusLook = (typeof FOCUS_LOOKS)[number];

/** The bounds of each look key, shared by the walkthrough schema and the evidence config. */
export const FOCUS_LOOK_BOUNDS = {
  radius: { min: 0, max: 40 },
  feather: { min: 0, max: 30 },
  ringWidth: { min: 0, max: 8 },
  ringDelay: { min: 0, max: 1 },
  liftScale: { min: 1, max: 1.06 },
} as const;

export interface FocusRing {
  /** Stroke in px (0: no ring). */
  width: number;
  color: string;
  /** Strength of the glow around the stroke, 0 to 1. */
  glow: number;
  /** Seconds the ring arrives after the dim, at an entry. */
  delay: number;
}

export interface FocusLift {
  /** Scale the region rises to (1: it does not rise). */
  scale: number;
  /** Strength of the shadow under the risen region, 0 to 1. */
  shadow: number;
}

export interface ResolvedFocusLook {
  look: FocusLook;
  /** Darkness around the region. */
  dim: number;
  /** How much colour the surroundings lose, 0 to 1. */
  desaturate: number;
  /** Corner radius of the hole, in frame px. */
  radius: number;
  /** Soft edge of the hole, in frame px. */
  feather: number;
  /** Glide from one region to the next (false: fade out, then in). */
  glide: boolean;
  ring: FocusRing;
  lift: FocusLift;
  /** The light bounce of the region on arrival, 0 to 1. */
  settle: number;
}

type Preset = Omit<ResolvedFocusLook, 'look'>;

// Without a stroke, but with the house ring's colour, glow and delay: a ring width alone turns it on.
const NO_RING: FocusRing = { width: 0, color: '#7C83FD', glow: 0.55, delay: 0.08 };
const NO_LIFT: FocusLift = { scale: 1, shadow: 0 };
const SOFT: Preset = {
  dim: 0.3,
  desaturate: 0.85,
  radius: 0,
  feather: 0,
  glide: true,
  ring: NO_RING,
  lift: NO_LIFT,
  settle: 0,
};
const ROUNDED: Preset = { ...SOFT, radius: 14, feather: 10, settle: 0.4 };
const RING: Preset = { ...ROUNDED, ring: { ...NO_RING, width: 2 } };

export const FOCUS_LOOK_PRESETS: Record<FocusLook, Preset> = {
  classic: { dim: 0.5, desaturate: 0, radius: 0, feather: 0, glide: false, ring: NO_RING, lift: NO_LIFT, settle: 0 },
  soft: SOFT,
  rounded: ROUNDED,
  ring: RING,
  lift: { ...RING, lift: { scale: 1.02, shadow: 0.35 }, settle: 0.6 },
};

/** The highlight's stroke in px, when the focus names none. */
export const DEFAULT_FOCUS_THICKNESS = 3;

/** The look keys of a walkthrough focus (layout-walkthrough.schemas.ts), as it validates them. */
export interface FocusLookKeys {
  look?: FocusLook;
  dim?: number;
  desaturate?: number;
  radius?: number;
  feather?: number;
  glide?: boolean;
  ring?: Partial<FocusRing>;
  lift?: Partial<FocusLift>;
  settle?: number;
}

type Focus = FocusLookKeys;

/** The look's values: its preset, each explicit key of the focus winning over it. */
export function resolveFocusLook(focus: Focus): ResolvedFocusLook {
  const look = focus.look ?? 'classic';
  const preset = FOCUS_LOOK_PRESETS[look];

  return {
    look,
    dim: focus.dim ?? preset.dim,
    desaturate: focus.desaturate ?? preset.desaturate,
    radius: focus.radius ?? preset.radius,
    feather: focus.feather ?? preset.feather,
    glide: focus.glide ?? preset.glide,
    ring: { ...preset.ring, ...definedOf(focus.ring) },
    lift: { ...preset.lift, ...definedOf(focus.lift) },
    settle: focus.settle ?? preset.settle,
  };
}

const LOOK_KEYS = ['desaturate', 'radius', 'feather', 'glide', 'ring', 'lift', 'settle'] as const;

/** The look keys a classic spotlight does not draw (it reads `dim` and `color` only). */
export function ignoredByClassic(focus: Focus): string[] {
  if ((focus.look ?? 'classic') !== 'classic') return [];

  return LOOK_KEYS.filter((key) => isSet(focus[key]));
}

// A key is set when it holds a value; a ring or a lift only when one of its own keys does.
function isSet(value: unknown): boolean {
  if (value === undefined) return false;

  return typeof value !== 'object' || value === null || Object.keys(definedOf(value)).length > 0;
}

function definedOf<T extends object>(value: T | undefined): Partial<T> {
  return Object.fromEntries(Object.entries(value ?? {}).filter(([, v]) => v !== undefined)) as Partial<T>;
}
