// Output aspect ratios. Seven named formats (`global.orientation`) and any custom `global.aspect: "W:H"`.
// Pure, no imports: the resolution pass, the format resolver, the validator and the CLI all read it.
//
// A frame is described by an "orientation string": a format name ("feed") or a custom ratio ("5:4").
// A custom ratio equal to a named one (8:10, 4:5) is that format. Every format has a BASE: the one of
// landscape / portrait / square it is authored from and falls back to in `$format` markers.

export const BASE_FORMATS = ['landscape', 'portrait', 'square'] as const;

export type BaseFormat = (typeof BASE_FORMATS)[number];

/** Every named format with its W:H ratio, in the order findings and multi-format renders list them. */
export const FORMAT_RATIOS = {
  landscape: [16, 9],
  portrait: [9, 16],
  square: [1, 1],
  feed: [4, 5],
  classic: [4, 3],
  cinema: [21, 9],
  tall: [2, 3],
} as const satisfies Record<string, readonly [number, number]>;

export type NamedFormat = keyof typeof FORMAT_RATIOS;

export const NAMED_FORMATS = Object.keys(FORMAT_RATIOS) as NamedFormat[];

/** The base format each named format resolves through when a `$format` marker or override does not name it. */
export const FORMAT_FALLBACK: Record<NamedFormat, BaseFormat> = {
  landscape: 'landscape',
  portrait: 'portrait',
  square: 'square',
  feed: 'portrait',
  tall: 'portrait',
  classic: 'landscape',
  cinema: 'landscape',
};

/** A custom ratio's integers stay within 1:4 .. 4:1. */
export const ASPECT_LIMITS = { minRatio: 1 / 4, maxRatio: 4, maxTerm: 1000 } as const;

export type AspectCode = 'aspect_invalid' | 'aspect_out_of_range';

export interface Ratio {
  width: number;
  height: number;
}

export function isNamedFormat(value: unknown): value is NamedFormat {
  return typeof value === 'string' && Object.hasOwn(FORMAT_RATIOS, value);
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** The reduced ratio of "W:H", or the error code and message a malformed or out-of-bounds one earns. */
export function parseAspect(value: unknown): { ratio: Ratio } | { code: AspectCode; message: string } {
  const match = typeof value === 'string' ? /^\s*(\d+)\s*:\s*(\d+)\s*$/.exec(value) : null;

  if (!match) {
    return {
      code: 'aspect_invalid',
      message: `global.aspect must be an integer ratio "W:H" (e.g. "5:4"), got ${JSON.stringify(value)}.`,
    };
  }

  const [width, height] = [Number(match[1]), Number(match[2])];

  if (width === 0 || height === 0 || width > ASPECT_LIMITS.maxTerm || height > ASPECT_LIMITS.maxTerm) {
    return {
      code: 'aspect_invalid',
      message: `global.aspect "${width}:${height}" needs both terms between 1 and ${ASPECT_LIMITS.maxTerm}.`,
    };
  }

  const ratio = width / height;

  if (ratio < ASPECT_LIMITS.minRatio || ratio > ASPECT_LIMITS.maxRatio) {
    return {
      code: 'aspect_out_of_range',
      message: `global.aspect "${width}:${height}" is outside 1:4 to 4:1.`,
    };
  }

  const divisor = gcd(width, height);

  return { ratio: { width: width / divisor, height: height / divisor } };
}

/** The named format whose ratio is exactly `ratio`, if any. */
export function namedFormatOf(ratio: Ratio): NamedFormat | undefined {
  return NAMED_FORMATS.find((name) => {
    const [width, height] = FORMAT_RATIOS[name];

    return width * ratio.height === height * ratio.width;
  });
}

/** The ratio of an orientation string (a format name or "W:H"); landscape for anything else. */
export function ratioOf(orientation: string | undefined): Ratio {
  if (isNamedFormat(orientation)) {
    const [width, height] = FORMAT_RATIOS[orientation];

    return { width, height };
  }

  const parsed = orientation === undefined ? undefined : parseAspect(orientation);

  return parsed !== undefined && 'ratio' in parsed ? parsed.ratio : { width: 16, height: 9 };
}

/** The orientation string a descriptor's `global.aspect` stands for: a format name when the ratio is one. */
export function aspectOrientation(aspect: unknown): string | undefined {
  const parsed = parseAspect(aspect);

  if (!('ratio' in parsed)) return undefined;

  return namedFormatOf(parsed.ratio) ?? `${parsed.ratio.width}:${parsed.ratio.height}`;
}

function distance(a: Ratio, b: Ratio): number {
  return Math.abs(Math.log(a.width / a.height) - Math.log(b.width / b.height));
}

/**
 * The base format (landscape, portrait or square) an orientation falls back to: the table above for a
 * named format, else the nearest of the three by aspect (ties go to landscape, then portrait).
 */
export function baseFormatOf(orientation: string | undefined): BaseFormat {
  if (isNamedFormat(orientation)) return FORMAT_FALLBACK[orientation];

  const ratio = ratioOf(orientation);
  // The first of the closest (a tie keeps the earlier one). A plain loop: this runs on the phone, and Hermes has
  // no Array.prototype.toSorted.
  let nearest: BaseFormat = BASE_FORMATS[0];
  let nearestGap = Infinity;

  for (const name of BASE_FORMATS) {
    const gap = distance(ratio, ratioOf(name));

    if (gap < nearestGap) {
      nearest = name;
      nearestGap = gap;
    }
  }

  return nearest;
}

/** Whether `orientation` is one of the three formats that always had a fixed preset. */
export function isBaseFormat(orientation: string | undefined): orientation is BaseFormat {
  return orientation === 'landscape' || orientation === 'portrait' || orientation === 'square';
}

function evenRound(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}

/** The "W:H" frame whose SHORT side is `short`, the long side rounded to an even number. */
export function frameFromShortSide(orientation: string | undefined, short: number): string {
  const { width, height } = ratioOf(orientation);

  if (width === height) return `${short}:${short}`;

  const long = evenRound((short * Math.max(width, height)) / Math.min(width, height));

  return width > height ? `${long}:${short}` : `${short}:${long}`;
}
