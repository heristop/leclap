// The geometry of the interview shown on the autotrim page: what stays, what goes, and the few seconds heard around
// each join. Shared by the page and by scripts/autotrim-take.ts, which writes autotrim-take.json from a real run.

export interface TakeCut {
  word: string;
  /** Seconds in the take as filmed. */
  from: number;
  to: number;
}

export interface TakeWord {
  text: string;
  start: number;
}

export interface TakePart {
  from: number;
  to: number;
  /** Which cut removes this part; absent for a part that stays. */
  cut?: number;
}

export interface SpokenWord {
  text: string;
  cut?: number;
}

const round = (value: number): number => Math.round(value * 1000) / 1000;

/** The speech heard on each side of a cut, at least. */
const CONTEXT = 1.2;

/** Where a moment of the take as filmed lands once the cuts are made. */
export function trimmedTime(time: number, cuts: readonly TakeCut[]): number {
  return round(cuts.reduce((left, cut) => left - Math.max(0, Math.min(time, cut.to) - cut.from), time));
}

/** The take from end to end, split at its cuts. */
export function keptParts(cuts: readonly TakeCut[], duration: number): TakePart[] {
  const parts = cuts.flatMap((cut, index): TakePart[] => [
    { from: cuts[index - 1]?.to ?? 0, to: cut.from },
    { from: cut.from, to: cut.to, cut: index },
  ]);

  return [...parts, { from: cuts.at(-1)?.to ?? 0, to: duration }].filter((part) => part.to > part.from);
}

/** What is played around each cut: from the start of a word to the start of another, never into a neighbouring cut. */
export function joinWindows(
  words: readonly TakeWord[],
  cuts: readonly TakeCut[],
  duration: number
): { from: number; to: number }[] {
  return cuts.map((cut, index) => {
    const opening = words.findLast((word) => word.start <= cut.from - CONTEXT)?.start ?? 0;
    const closing = words.find((word) => word.start >= cut.to + CONTEXT)?.start ?? duration;

    return {
      from: Math.max(opening, cuts[index - 1]?.to ?? 0),
      to: Math.min(closing, cuts[index + 1]?.from ?? duration),
    };
  });
}

/** The words in the order they were said, hesitations included. */
export function spokenWords(words: readonly TakeWord[], cuts: readonly TakeCut[]): SpokenWord[] {
  return [
    ...words.map(({ text, start }) => ({ start, spoken: { text } as SpokenWord })),
    ...cuts.map(({ word, from }, cut) => ({ start: from, spoken: { text: word, cut } })),
  ]
    .toSorted((a, b) => a.start - b.start)
    .map(({ spoken }) => spoken);
}

/** A bar fills this much of its slot; the lowest one still shows. */
const BAR = 0.6;
const HAIRLINE = 3;

/** The levels (0 to 100, `rate` a second) heard between two moments, as one path: seconds across, 100 high. */
export function levelPath(levels: readonly number[], rate: number, from: number, to: number): string {
  const first = Math.round(from * rate);
  const width = round(BAR / rate);

  return levels
    .slice(first, Math.round(to * rate))
    .map((level, index) => {
      const height = Math.max(HAIRLINE, level);

      return `M${round((first + index + (1 - BAR) / 2) / rate)} ${50 - height / 2}h${width}v${height}h-${width}z`;
    })
    .join('');
}
