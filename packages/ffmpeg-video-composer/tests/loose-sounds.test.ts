import { describe, expect, it } from 'vitest';
import { planFillerCuts } from '@/core/footage/filler-refine';
import { framePitch } from '@/core/footage/frame-pitch';
import { frameTone } from '@/core/footage/loose-sounds';
import { REFINE_DEFAULTS } from '@/core/footage/refine-params';
import { frameLevels } from '@/core/footage/sound-levels';

// An "um" often opens on a pulse of the voice, then a gap of a few hundredths of a second, then the "um" itself. A cut that starts in the gap
// leaves the pulse alone in the silence, where it is heard as a tick.

const RATE = 16000;
const DURATION = 3;

type Sound = [from: number, to: number, hertz: number, level?: number];

// A low hum all along for the room, and the sounds given.
function take(sounds: Sound[]): Float32Array {
  const samples = Float32Array.from(
    { length: RATE * DURATION },
    (_, index) => 0.003 * Math.sin((2 * Math.PI * 60 * index) / RATE)
  );

  for (const [from, to, hertz, level = 0.3] of sounds) {
    for (let index = Math.round(from * RATE); index < Math.round(to * RATE); index++) {
      samples[index] += level * Math.sin((2 * Math.PI * hertz * index) / RATE);
    }
  }

  return samples;
}

function cutsOf(sounds: Sound[]) {
  const samples = take(sounds);

  return planFillerCuts({
    hints: [{ start: 1.35, end: 1.7 }],
    real: [
      { start: 0.5, end: 0.9, text: 'that' },
      { start: 2.2, end: 2.6, text: 'then' },
    ],
    levels: frameLevels(samples, RATE),
    pitch: framePitch(samples, RATE),
    tone: frameTone(samples, RATE),
    duration: DURATION,
    params: REFINE_DEFAULTS,
  }).cuts;
}

const WORDS: Sound[] = [
  [0.5, 0.9, 150],
  [2.2, 2.6, 150],
];
const UM: Sound = [1.35, 1.7, 120];

describe('a pulse of the voice next to a hesitation', () => {
  it('goes with the hesitation it opens', () => {
    expect(cutsOf([...WORDS, [1.28, 1.31, 200, 0.05], UM])).toEqual([[1.27, 1.7]]);
  });

  it('goes with the hesitation it closes', () => {
    expect(cutsOf([...WORDS, UM, [1.74, 1.77, 200, 0.05]])).toEqual([[1.35, 1.78]]);
  });

  it('stays when it is the released "t" of the word before', () => {
    expect(cutsOf([...WORDS, [1.28, 1.31, 4500, 0.05], UM])).toEqual([[1.35, 1.7]]);
  });

  it('stays when the word before is too close: it is a part of it', () => {
    const close: Sound = [0.9, 1.22, 150];

    expect(cutsOf([...WORDS, close, [1.28, 1.31, 200, 0.05], UM])).toEqual([[1.35, 1.7]]);
  });

  it('stays when it lasts as long as a word, or stands further away', () => {
    expect(cutsOf([...WORDS, [1.25, 1.31, 200, 0.05], UM])).toEqual([[1.35, 1.7]]);
    expect(cutsOf([...WORDS, [1.26, 1.29, 200, 0.05], UM])).toEqual([[1.35, 1.7]]);
  });

  it('stays when it is as faint as a breath', () => {
    expect(cutsOf([...WORDS, [1.28, 1.31, 200, 0.008], UM])).toEqual([[1.35, 1.7]]);
  });
});
