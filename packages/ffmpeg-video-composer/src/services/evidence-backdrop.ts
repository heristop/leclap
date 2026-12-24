// The picture behind an evidence video (`evidence.theme.backdrop`) against the text drawn on it. Pure: the merged house
// style and a decoded picture in, findings out. The host reads the file.

import { contrastRatio, parseColor, type Rgb } from '../core/color-contrast';
import { mergedScopes } from '../core/scopes';
import { parseThemeRef, resolveTheme, resolveThemeRef, type ThemeSpec } from '../core/theme';

/** WCAG AA for text below 24 px, the size of a description. */
const READABLE = 4.5;
// A word is lost where the picture is at its worst behind it, not on average.
const WORST_SHARE = 0.05;
const INKS = ['ink', 'inkSubtle'] as const;

export interface EvidenceBackdrop {
  file: string;
  /** The colours of the text drawn on it, by their `theme` key, as hex. */
  inks: Record<string, string>;
}

export interface BackdropFinding {
  path: string;
  code: 'evidence_backdrop_contrast';
  message: string;
  hint: string;
}

interface Picture {
  /** Packed rgb24. */
  data: ArrayLike<number>;
}

type Bag = Record<string, unknown>;

function themed(value: unknown, spec: ThemeSpec | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;

  const ref = parseThemeRef(value);
  const theme = resolveTheme(spec);

  return ref && theme ? resolveThemeRef(ref, theme) : value;
}

/** The backdrop the house style sets and the colours of the text on it; null when there is none. */
export function evidenceBackdrop(
  template: unknown,
  inputs: { fields?: Bag; project?: Bag } = {}
): EvidenceBackdrop | null {
  const evidence = mergedScopes(template, inputs.fields, inputs.project).evidence as { theme?: Bag } | undefined;
  const file = evidence?.theme?.backdrop;

  if (typeof file !== 'string') return null;

  const spec = (template as { global?: { theme?: ThemeSpec } }).global?.theme;
  const inks = INKS.flatMap((key) => {
    const colour = themed(evidence?.theme?.[key] ?? (key === 'ink' ? '$color.fg' : '$color.muted'), spec);

    return colour === undefined ? [] : [[key, colour]];
  });

  return { file, inks: Object.fromEntries(inks) as Record<string, string> };
}

// The contrast the text has over the worst share of the picture.
function worstContrast(ink: Rgb, { data }: Picture): number {
  const ratios: number[] = [];

  for (let at = 0; at + 2 < data.length; at += 3) {
    ratios.push(contrastRatio(ink, { r: data[at], g: data[at + 1], b: data[at + 2] }));
  }

  return ratios.sort((a, b) => a - b)[Math.floor(ratios.length * WORST_SHARE)] ?? Infinity;
}

/** The text colours that do not read on the picture. */
export function backdropContrast({ inks }: EvidenceBackdrop, picture: Picture): BackdropFinding[] {
  return Object.entries(inks).flatMap(([key, colour]) => {
    const paint = parseColor(colour);
    const ratio = paint ? worstContrast(paint.rgb, picture) : Infinity;

    if (ratio >= READABLE) return [];

    return [
      {
        path: `evidence.theme.${key}`,
        code: 'evidence_backdrop_contrast' as const,
        message: `text in theme.${key} (${colour}) has a contrast of ${ratio.toFixed(1)}:1 on part of theme.backdrop, under ${READABLE}:1`,
        hint: 'Use a calmer or darker (lighter, for dark text) picture, or change the colour of the text.',
      },
    ];
  });
}
