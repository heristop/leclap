// The take drawn on the autotrim page: one spoken line, its hesitations in brackets ("So, [um,] the take is…"),
// laid out as a strip of words over their waveform. An illustration, not a measurement: widths follow the letters,
// every hesitation weighs the same, and the bars come from a hash of the word, so the prerender and the client draw
// the same strip.

export interface TakeSegment {
  text: string;
  /** A hesitation: the part autotrim cuts, picture and sound. */
  filler: boolean;
  /** Its share of the strip's width. */
  weight: number;
}

/** A hesitation is about as long as a short word; all of them weigh the same, whatever the language spells. */
const FILLER_WEIGHT = 5;

const letters = (text: string): number => text.replace(/[^\p{L}\p{N} ]/gu, '').trim().length;

/** The line's words and hesitations, in order; a bracketed run is a hesitation. */
export function parseTake(line: string): TakeSegment[] {
  return line
    .split(/(\[[^\]]+\])/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .map((part) => {
      const filler = part.startsWith('[') && part.endsWith(']');
      const text = filler ? part.slice(1, -1).trim() : part;

      return { text, filler, weight: filler ? FILLER_WEIGHT : Math.max(4, letters(text)) };
    });
}

/** What is heard: every segment before the cut, the words only after it. */
export function spokenText(segments: readonly TakeSegment[], cut: boolean): string {
  return segments
    .filter((segment) => !cut || !segment.filler)
    .map((segment) => segment.text)
    .join(' ');
}

/** FNV-1a, enough to give each word its own, stable, waveform. */
const hash = (text: string): number => {
  let value = 0x811c9dc5;

  for (const char of text) {
    value ^= char.codePointAt(0) ?? 0;
    value = Math.imul(value, 0x01000193) >>> 0;
  }

  return value;
};

/**
 * `count` bar heights in (0, 1] for `text`: speech-like peaks under an envelope that falls to a dip at both ends,
 * the quiet between two words where autotrim joins the take.
 */
export function waveform(text: string, count: number): number[] {
  let state = hash(text) || 1;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;

    return (state >>> 0) / 0xffffffff;
  };

  return Array.from({ length: count }, (_, index) => {
    const position = count === 1 ? 0.5 : index / (count - 1);
    const envelope = Math.sin(Math.PI * position) ** 0.6;
    const height = envelope * (0.45 + 0.55 * next());

    return Math.round(Math.max(0.08, Math.min(1, height)) * 100) / 100;
  });
}

/** Where the fold happens as the strip scrolls through the viewport: the CSS view timeline's range… */
export const FOLD_RANGE = 'cover 30% cover 50%';
const FOLD_FROM = 0.3;
const FOLD_TO = 0.5;

/**
 * …and the same window read from the strip's box, for the frame loop where view timelines do not exist, and for the
 * state the page keeps in step (the selected tab, the line a screen reader hears). 0 as filmed, 1 autotrimmed.
 */
export function foldProgress({ top, height }: { top: number; height: number }, viewport: number): number {
  if (viewport <= 0) return 0;

  const cover = (viewport - top) / (viewport + height);

  return Math.min(1, Math.max(0, (cover - FOLD_FROM) / (FOLD_TO - FOLD_FROM)));
}
