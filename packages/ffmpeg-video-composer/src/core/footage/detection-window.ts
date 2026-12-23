// Which stretches of a clip to listen to for its spoken language. Whisper reads the first 30 s only, which may be a
// silent or musical opening: the middle of the clip comes first, then its later and earlier parts. Pure.

/** Seconds Whisper reads to name a language. */
export const DETECTION_SECONDS = 30;
/** One window this sure is enough. */
export const SURE_LANGUAGE = 0.9;
/** Averaged over the windows, less than this names no language. */
export const MIN_LANGUAGE_CONFIDENCE = 0.5;

const LEVELS_PER_SECOND = 100;
// Frames this far under the clip's loudest speech are not speech.
const VOICED_DB = 25;
const MIN_VOICED_SHARE = 0.2;

export interface DetectedLanguage {
  language: string;
  /** 0..1, averaged over the windows listened to. */
  confidence: number;
}

function voicedFloor(levels: readonly number[]): number {
  const sorted = [...levels].sort((a, b) => a - b);

  return Math.max(-70, (sorted.at(Math.floor((sorted.length - 1) * 0.95)) ?? -70) - VOICED_DB);
}

/** Window starts in seconds, in the order to listen; windows that are mostly quiet are left out. */
export function detectionWindows(levels: readonly number[]): number[] {
  const floor = voicedFloor(levels);
  const first = levels.findIndex((level) => level > floor);

  if (first === -1) return [];

  const opening = first / LEVELS_PER_SECOND;
  const last = Math.max(opening, levels.length / LEVELS_PER_SECOND - DETECTION_SECONDS);
  const starts = [...new Set([(opening + last) / 2, last, opening].map((start) => Number(start.toFixed(2))))];

  return starts.filter((start) => {
    const from = Math.round(start * LEVELS_PER_SECOND);
    const window = levels.slice(from, from + DETECTION_SECONDS * LEVELS_PER_SECOND);

    return window.filter((level) => level > floor).length >= window.length * MIN_VOICED_SHARE;
  });
}

/** The language the windows agree on, with its confidence averaged over all of them. */
export function agreedLanguage(heard: readonly DetectedLanguage[]): DetectedLanguage | null {
  const totals = new Map<string, number>();

  for (const { language, confidence } of heard) totals.set(language, (totals.get(language) ?? 0) + confidence);

  const best = [...totals].sort((a, b) => b[1] - a[1]).at(0);

  return best ? { language: best[0], confidence: Number((best[1] / heard.length).toFixed(3)) } : null;
}
