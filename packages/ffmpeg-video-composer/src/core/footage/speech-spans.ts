// Where the words of a transcript are spoken, so that a silence cut never takes one: a second voice far from the
// microphone can sit under the silence threshold and still say something. Pure.

import type { KeepRange } from '../types';
import { FRAME_SECONDS } from './frame-seconds';
import type { SilenceSpan } from './keep-ranges';

// Audible is this far over the room tone, and never under what a codec leaves of digital silence.
const AUDIBLE_DB = 10;
const LOWEST_AUDIBLE = -65;
// Whisper gives short words no length and stretches others over a pause: a word is looked for this close to its times.
const REACH = 0.1;
// Speech this close together holds no pause.
const JOIN = 0.3;

function audibleRuns(levels: readonly number[]): KeepRange[] {
  const room = [...levels].sort((a, b) => a - b).at(Math.floor(levels.length * 0.05)) ?? 0;
  const floor = Math.max(LOWEST_AUDIBLE, room + AUDIBLE_DB);
  const runs: KeepRange[] = [];

  for (const [index, level] of levels.entries()) {
    if (level < floor) continue;

    const at = index * FRAME_SECONDS;
    const open = runs.at(-1);

    if (open && at - open[1] <= REACH) {
      open[1] = at + FRAME_SECONDS;

      continue;
    }

    runs.push([at, at + FRAME_SECONDS]);
  }

  return runs;
}

function rounded([from, to]: KeepRange): KeepRange {
  return [Math.round(from * 1000) / 1000, Math.round(to * 1000) / 1000];
}

/**
 * The stretches of a clip its real words are spoken in, ascending: each word by the sound heard around its times, or
 * by its times alone when nothing is heard there.
 */
export function speechSpans(
  words: ReadonlyArray<{ start: number; end: number }>,
  levels: readonly number[]
): KeepRange[] {
  const runs = audibleRuns(levels);
  const spoken = words.flatMap(({ start, end }): KeepRange[] => {
    const heard = runs.filter(([from, to]) => to > start - REACH && from < end + REACH);

    return heard.length > 0 ? heard : [[start, end]];
  });
  const spans: KeepRange[] = [];

  for (const [from, to] of spoken.sort((a, b) => a[0] - b[0])) {
    const open = spans.at(-1);

    if (open && from - open[1] <= JOIN) open[1] = Math.max(open[1], to);

    if (!open || from - open[1] > JOIN) spans.push([from, to]);
  }

  return spans.map(rounded).filter(([from, to]) => to > from);
}

/** The silences without the speech in them: a silence that holds a word is the pauses around it. */
export function silencesAroundSpeech(
  silences: readonly SilenceSpan[],
  speech: readonly KeepRange[],
  duration: number
): SilenceSpan[] {
  return silences.flatMap((silence) => {
    const end = silence.end ?? duration;
    const pieces: SilenceSpan[] = [];
    let cursor = silence.start;

    for (const [from, to] of speech) {
      if (to <= cursor || from >= end) continue;

      if (from > cursor) pieces.push({ start: cursor, end: from });

      cursor = to;
    }

    return cursor < end ? [...pieces, { start: cursor, end: silence.end }] : pieces;
  });
}
