import { describe, expect, it } from 'vitest';
import { computeKeepRanges, resolveTrimSilence, silenceCuts } from '@/core/footage/keep-ranges';
import { splitFillers } from '@/core/footage/fillers';
import { silencesAroundSpeech, speechSpans } from '@/core/footage/speech-spans';

// One level per 10 ms: the room at -70 dB, speech at the given level.
function levels(seconds: number, voiced: Array<[number, number, number]>): number[] {
  const frames = Array.from({ length: seconds * 100 }, () => -70);

  for (const [from, to, level] of voiced) frames.fill(level, Math.round(from * 100), Math.round(to * 100));

  return frames;
}

// The main voice at -20 dB, and a second one 20 dB down, alone in a long pause: silencedetect at -38 dB hears one silence.
const TAKE = levels(10, [
  [0, 2, -20],
  [5, 5.6, -40],
  [8, 10, -20],
]);
const PAUSE = [{ start: 2, end: 8 }];

describe('speechSpans', () => {
  it('follows the sound of a word Whisper timed with no length, or stretched over the pause', () => {
    expect(speechSpans([{ start: 5.2, end: 5.2 }], TAKE)).toEqual([[5, 5.6]]);
    expect(speechSpans([{ start: 5.1, end: 7.5 }], TAKE)).toEqual([[5, 5.6]]);
  });

  it('keeps the times of a word nothing is heard under', () => {
    expect(speechSpans([{ start: 3, end: 3.4 }], TAKE)).toEqual([[3, 3.4]]);
  });

  it('joins the words of a sentence', () => {
    expect(
      speechSpans(
        [
          { start: 0.1, end: 0.4 },
          { start: 1, end: 1.9 },
          { start: 5, end: 5.6 },
        ],
        TAKE
      )
    ).toEqual([
      [0, 2],
      [5, 5.6],
    ]);
  });
});

describe('the phrases of a language written without spaces', () => {
  it('covers all the voice of a phrase, on both sides of a pause inside it, and not the hesitation next to it', () => {
    const take = levels(10, [
      [0, 1, -20],
      [1.5, 2, -20],
      [4, 4.5, -40],
      [7, 9, -20],
    ]);
    const clauses = [
      { text: '今日は、', start: 0, end: 1, confidence: 0.9 },
      { text: 'えーと、', start: 1.5, end: 2, confidence: 0.9 },
      { text: '新しい話です。', start: 4, end: 9, confidence: 0.9 },
    ];
    const { fillers, real } = splitFillers(clauses, { language: 'ja' });

    expect(fillers.map(({ text }) => text)).toEqual(['えーと、']);
    expect(speechSpans(real, take)).toEqual([
      [0, 1],
      [4, 4.5],
      [7, 9],
    ]);
  });
});

describe('silencesAroundSpeech', () => {
  const params = resolveTrimSilence(true);

  it('cuts the pauses around a voice 20 dB under the main one, never its words', () => {
    const speech = speechSpans([{ start: 5, end: 5.4 }], TAKE);
    const silences = silencesAroundSpeech(PAUSE, speech, 10);

    expect(silenceCuts(PAUSE, 10, params)).toEqual([[2.15, 7.85]]);
    expect(silenceCuts(silences, 10, params)).toEqual([
      [2.15, 4.85],
      [5.75, 7.85],
    ]);
    expect(computeKeepRanges(silences, 10, params)).toContainEqual([4.85, 5.75]);
  });

  it('leaves the silences as they are without a transcript', () => {
    expect(silencesAroundSpeech(PAUSE, [], 10)).toEqual(PAUSE);
    expect(silencesAroundSpeech([{ start: 8, end: null }], [], 10)).toEqual([{ start: 8, end: null }]);
  });
});
