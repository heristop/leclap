import { describe, expect, it } from 'vitest';
import { planFillerCuts, refineFillerCut } from '@/core/footage/filler-refine';
import { REAL_JOINS } from './fixtures/real-joins';
import type { FramePitch } from '@/core/footage/frame-pitch';
import { FRAME_SECONDS } from '@/core/footage/frame-seconds';
import { REFINE_DEFAULTS } from '@/core/footage/refine-params';
import { frameLevels } from '@/core/footage/sound-levels';

// One level per 10 ms frame: `quiet` dB everywhere, `loud` dB inside each [from, to] stretch.
function levels(seconds: number, voiced: Array<[number, number, number?]>, quiet = -70): number[] {
  const frames = Array.from({ length: Math.round(seconds / FRAME_SECONDS) }, () => quiet);

  for (const [from, to, level = -20] of voiced) {
    for (let i = Math.round(from / FRAME_SECONDS); i < Math.round(to / FRAME_SECONDS); i++) frames[i] = level;
  }

  return frames;
}

const near = (value: number | undefined, expected: number) => expect(value).toBeCloseTo(expected, 2);

describe('frameLevels', () => {
  it('reports one dB level per 10 ms of signal', () => {
    const rate = 16000;
    const samples = new Float32Array(rate / 2).fill(0.5);
    const result = frameLevels(samples, rate);

    expect(result).toHaveLength(50);
    expect(result[0]).toBeCloseTo(-6.02, 1);
  });

  it('reads silence as a very low level', () => {
    expect(frameLevels(new Float32Array(1600), 16000)[0]).toBeLessThan(-100);
  });
});

describe('refineFillerCut', () => {
  const bounds = { from: 0, to: 5 };

  it('snaps a late hint onto the voiced hesitation around it', () => {
    // Real hesitation voiced 1.00 to 1.40 s; Whisper put it at 0.90 to 1.20.
    const cut = refineFillerCut({ start: 0.9, end: 1.2 }, levels(3, [[1, 1.4]]), bounds, REFINE_DEFAULTS);

    near(cut?.[0], 1);
    near(cut?.[1], 1.4);
  });

  it('finds the hesitation from a zero-length hint', () => {
    const cut = refineFillerCut({ start: 1.15, end: 1.15 }, levels(3, [[1, 1.4]]), bounds, REFINE_DEFAULTS);

    near(cut?.[0], 1);
    near(cut?.[1], 1.4);
  });

  it('still cuts a stretch the room cuts short when nothing else is near: the nearest voiced stretch', () => {
    // Voiced from 0.95 to 2.0 after a dip; the next word starts at 1.5, so the room ends at 1.47 mid-voice.
    const cut = refineFillerCut(
      { start: 1, end: 1.4 },
      levels(3, [
        [0.5, 0.85],
        [0.95, 2],
      ]),
      { from: 0.9 + REFINE_DEFAULTS.margin, to: 1.5 - REFINE_DEFAULTS.margin },
      REFINE_DEFAULTS
    );

    near(cut?.[0], 0.95);
    near(cut?.[1], 1.47);
  });

  it('drops a stretch that runs into speech on both sides with no dip: the join would be heard', () => {
    // Voiced from 0.5 to 2.0 at one level: nowhere to put a cut that a listener would not notice.
    const cut = refineFillerCut(
      { start: 1, end: 1.4 },
      levels(3, [[0.5, 2]]),
      { from: 0.9 + REFINE_DEFAULTS.margin, to: 1.5 - REFINE_DEFAULTS.margin },
      REFINE_DEFAULTS
    );

    expect(cut).toBeNull();
  });

  it('never cuts into a louder word when the hesitation is soft and the words around it have no timing', () => {
    // A word at -20 dB from 1.2 to 1.6, a soft "uh" at -36 dB from 1.6 to 2.4, a word at -20 dB from 2.4 to 2.8.
    // The words carry no length (Whisper small does this), so the room reaches into both words.
    const cut = refineFillerCut(
      { start: 2, end: 2 },
      levels(4, [
        [1.2, 1.6, -20],
        [1.6, 2.4, -36],
        [2.4, 2.8, -20],
      ]),
      { from: 1.0, to: 3.0 },
      REFINE_DEFAULTS
    );

    expect(cut?.[0]).toBeCloseTo(1.6, 1);
    expect(cut?.[0]).toBeGreaterThanOrEqual(1.6);
    expect(cut?.[1]).toBeCloseTo(2.4, 1);
    expect(cut?.[1]).toBeLessThanOrEqual(2.4);
  });

  it('drops a hint with no voiced stretch near it', () => {
    expect(refineFillerCut({ start: 1, end: 1.3 }, levels(3, [[2.5, 2.9]]), bounds, REFINE_DEFAULTS)).toBeNull();
  });

  it('drops a voiced stretch that is too short to be a hesitation', () => {
    expect(refineFillerCut({ start: 1, end: 1.05 }, levels(3, [[1, 1.05]]), bounds, REFINE_DEFAULTS)).toBeNull();
  });

  it('drops a voiced stretch that is too long to be one', () => {
    expect(refineFillerCut({ start: 1, end: 1.5 }, levels(5, [[0.5, 2.5]]), bounds, REFINE_DEFAULTS)).toBeNull();
  });

  it('bridges a breath-sized dip inside the hesitation', () => {
    const cut = refineFillerCut(
      { start: 1, end: 1.4 },
      levels(3, [
        [1, 1.18],
        [1.2, 1.5],
      ]),
      bounds,
      REFINE_DEFAULTS
    );

    near(cut?.[0], 1);
    near(cut?.[1], 1.5);
  });

  it('picks the stretch closest to the hint when two are voiced', () => {
    const cut = refineFillerCut(
      { start: 1.9, end: 2.1 },
      levels(4, [
        [1.1, 1.4],
        [1.95, 2.3],
      ]),
      bounds,
      REFINE_DEFAULTS
    );

    near(cut?.[0], 1.95);
    near(cut?.[1], 2.3);
  });

  it('never searches farther than the window', () => {
    const far = REFINE_DEFAULTS.search + 0.4;

    expect(
      refineFillerCut({ start: 1, end: 1.2 }, levels(4, [[1.2 + far, 1.6 + far]]), bounds, REFINE_DEFAULTS)
    ).toBeNull();
  });

  it('keeps the quiet tail of the hesitation, not only its loudest frames', () => {
    // A -20 dB onset decaying to -32 dB: still within the relative window of its own peak.
    const cut = refineFillerCut(
      { start: 1, end: 1.2 },
      levels(3, [
        [1, 1.2, -20],
        [1.2, 1.4, -32],
      ]),
      bounds,
      REFINE_DEFAULTS
    );

    near(cut?.[1], 1.4);
  });
});

describe('planFillerCuts', () => {
  const duration = 6;
  const word = (text: string, start: number, end: number) => ({ text, start, end });

  it('leaves a word with no length out of the protected windows', () => {
    const words = [word('so', 0.2, 0.6), word('uh', 0.8, 1.1), word('oh', 1.35, 1.35), word('then', 1.5, 1.9)];
    const plan = planFillerCuts({
      hints: [words[1]],
      real: [words[0], words[2], words[3]],
      levels: levels(duration, [
        [0.2, 0.6],
        [0.9, 1.3],
        [1.5, 1.9],
      ]),
      duration,
      params: REFINE_DEFAULTS,
    });

    expect(plan.protect).toEqual([[1.5, 1.9]]);
  });

  it('cuts each refined hesitation and protects the real words', () => {
    const words = [word('so', 0.2, 0.6), word('uh', 0.8, 1.1), word('then', 1.5, 1.9)];
    const plan = planFillerCuts({
      hints: [words[1]],
      real: [words[0], words[2]],
      levels: levels(duration, [
        [0.2, 0.6],
        [0.9, 1.3],
        [1.5, 1.9],
      ]),
      duration,
      params: REFINE_DEFAULTS,
    });

    expect(plan.cuts).toHaveLength(1);
    near(plan.cuts[0][0], 0.9);
    near(plan.cuts[0][1], 1.3);
    // "so" ends 0.3 s before the cut, far enough to need no protection; "then" starts 0.2 s after it.
    expect(plan.protect).toEqual([[1.5, 1.9]]);
    expect(plan.dropped).toEqual([]);
  });

  it('drops a hint that sits inside a real word of the transcript', () => {
    const words = [word('uh', 0.9, 1.1), word('really', 0.8, 1.6)];
    const plan = planFillerCuts({
      hints: [words[0]],
      real: [words[1]],
      levels: levels(duration, [[0.8, 1.6]]),
      duration,
      params: REFINE_DEFAULTS,
    });

    expect(plan.cuts).toEqual([]);
    expect(plan.dropped).toHaveLength(1);
  });

  it('merges back-to-back hesitations into one cut', () => {
    const words = [word('so', 0.2, 0.6), word('uh', 0.8, 1.0), word('uh', 1.05, 1.3), word('then', 1.8, 2.2)];
    const plan = planFillerCuts({
      hints: [words[1], words[2]],
      real: [words[0], words[3]],
      levels: levels(duration, [
        [0.2, 0.6],
        [0.8, 1.35],
        [1.8, 2.2],
      ]),
      duration,
      params: REFINE_DEFAULTS,
    });

    expect(plan.cuts).toHaveLength(1);
    near(plan.cuts[0][0], 0.8);
    near(plan.cuts[0][1], 1.35);
  });

  it('keeps two hesitations apart when a real word sits between them', () => {
    const words = [word('uh', 0.5, 0.9), word('well', 1.05, 1.4), word('uh', 1.55, 1.95)];
    const plan = planFillerCuts({
      hints: [words[0], words[2]],
      real: [words[1]],
      levels: levels(duration, [
        [0.5, 0.95],
        [1.05, 1.4],
        [1.55, 2],
      ]),
      duration,
      params: REFINE_DEFAULTS,
    });

    expect(plan.cuts).toHaveLength(2);
    expect(plan.protect).toEqual([[1.05, 1.4]]);
  });

  it('clamps the cuts to the clip', () => {
    const words = [word('uh', 0, 0.3), word('so', 0.6, 0.9)];
    const plan = planFillerCuts({
      hints: [words[0]],
      real: [words[1]],
      levels: levels(duration, [
        [0, 0.35],
        [0.6, 0.9],
      ]),
      duration,
      params: REFINE_DEFAULTS,
    });

    expect(plan.cuts[0][0]).toBeGreaterThanOrEqual(0);
  });
});

describe('planFillerCuts on a hint that came early', () => {
  it('takes the hesitation, not the tail of the word before it', () => {
    // A word at -20 dB until 0.6, a dip, the "um" 0.8 to 1.05 at -22 dB. Whisper put the hint on the dip (0.62-0.78).
    const [cut] = planFillerCuts({
      hints: [{ start: 0.62, end: 0.78 }],
      real: [
        { text: 'and', start: 0.1, end: 0.1 },
        { text: 'then', start: 1.4, end: 1.9 },
      ],
      levels: levels(3, [
        [0.1, 0.6, -20],
        [0.8, 1.05, -22],
        [1.4, 1.9, -20],
      ]),
      duration: 3,
      params: REFINE_DEFAULTS,
    }).cuts;

    near(cut[0], 0.8);
    near(cut[1], 1.05);
  });
});

describe('refineFillerCut on a sound the context makes a hesitation', () => {
  const bounds = { from: 0, to: 5 };
  const hint = { start: 1.1, end: 1.3, context: true as const };

  it('cuts it when it stands apart, and leaves it when it runs into its neighbour', () => {
    const apart = refineFillerCut(hint, levels(3, [[1, 1.4]]), bounds, REFINE_DEFAULTS);
    const attached = levels(3, [
      [0.5, 1.4],
      [1.4, 2, -24],
    ]);

    near(apart?.[0], 1);
    near(apart?.[1], 1.4);
    expect(refineFillerCut(hint, attached, { from: 0.9, to: 5 }, REFINE_DEFAULTS)).toBeNull();
  });

  it('leaves the burst before it alone: it may end a word Whisper timed short', () => {
    // "porque" 0.2-0.9 is timed until 0.6 only; its last syllable is a burst of its own, 0.15 s before the "ahn".
    const take = levels(3, [
      [0.2, 0.6],
      [0.7, 0.9],
      [1.05, 1.4],
    ]);
    const cut = refineFillerCut({ start: 1.1, end: 1.3, context: true }, take, { from: 0.63, to: 3 }, REFINE_DEFAULTS);

    near(cut?.[0], 1.05);
    near(cut?.[1], 1.4);
  });

  it('takes both bursts of a sound that holds a silent stop, and not the end of the word before', () => {
    // "えっと" 1-1.12 and 1.36-1.5, the word before it ends in a burst at 0.7-0.8.
    const take = levels(3, [
      [0.2, 0.8],
      [1, 1.12],
      [1.36, 1.5],
    ]);
    const hint = { start: 1.34, end: 1.5 };
    const cut = refineFillerCut({ ...hint, bursts: true }, take, { from: 0.63, to: 3 }, REFINE_DEFAULTS);

    near(cut?.[0], 1);
    near(cut?.[1], 1.5);
  });

  it('takes the whole "ah, ah, ah" of an interrupted word, which Whisper hides under the repeat', () => {
    // "from" 0.2-0.6, three bursts, then the "from" Whisper starts on the last of them.
    const take = levels(3, [
      [0.2, 0.6],
      [1, 1.08],
      [1.2, 1.3],
      [1.45, 1.51],
      [1.8, 2.1],
    ]);
    const before = { start: 0.2, end: 0.6 };
    const after = { start: 1.4, end: 2.1 };
    const plan = planFillerCuts({
      hints: [{ start: 0.8, end: 1.4, context: true, repeated: [before, after] }],
      real: [before, after],
      levels: take,
      duration: 3,
      params: REFINE_DEFAULTS,
    });

    expect(plan.cuts).toHaveLength(1);
    near(plan.cuts[0][0], 1);
    near(plan.cuts[0][1], 1.51);
  });
});

describe('planFillerCuts on the joins of a real interview', () => {
  it.each(REAL_JOINS.map((join) => [join.name, join] as const))(
    'cuts %s',
    (_name, { words, hint, cut, levels: take }) => {
      const plan = planFillerCuts({
        hints: [words[hint]],
        real: words.filter((_word, index) => index !== hint),
        levels: take,
        duration: take.length * FRAME_SECONDS,
        params: REFINE_DEFAULTS,
      });

      expect(plan.cuts).toHaveLength(1);
      near(plan.cuts[0][0], cut[0]);
      near(plan.cuts[0][1], cut[1]);
    }
  );
});

describe('planFillerCuts next to a word', () => {
  const plan = (take: number[], hint: [number, number], real: Array<[string, number, number]>, pitch?: FramePitch) =>
    planFillerCuts({
      hints: [{ start: hint[0], end: hint[1] }],
      real: real.map(([text, start, end]) => ({ text, start, end })),
      levels: take,
      duration: take.length * FRAME_SECONDS,
      params: REFINE_DEFAULTS,
      ...(pitch && { pitch }),
    }).cuts;

  it('leaves the second half of a word with a stop in it alone: "doc|tor"', () => {
    // "doctor" 0.5-0.62 and 0.68-0.86, timed too short, then a hint over silence.
    const take = levels(2.5, [
      [0.5, 0.62],
      [0.68, 0.86],
      [1.6, 2.2],
    ]);

    expect(
      plan(
        take,
        [0.95, 1.1],
        [
          ['doctor', 0.5, 0.6],
          ['said', 1.6, 2.2],
        ]
      )
    ).toEqual([]);
  });

  it('never cuts a pause or a breath: a sound far under the speech of the clip', () => {
    const take = levels(3, [
      [0.3, 1],
      [1.4, 1.7, -45],
      [2.1, 2.8],
    ]);

    expect(
      plan(
        take,
        [1.4, 1.7],
        [
          ['well', 0.3, 1],
          ['then', 2.1, 2.8],
        ]
      )
    ).toEqual([]);
  });

  it('takes the voiced sound, not the hiss that ends the word before it', () => {
    const take = levels(3, [
      [0.3, 0.9],
      [1, 1.12, -28],
      [1.3, 1.6],
      [2.1, 2.8],
    ]);
    const real: Array<[string, number, number]> = [
      ['was', 0.3, 0.9],
      ['then', 2.1, 2.8],
    ];
    const hissing: FramePitch = (frame) => (frame >= 100 && frame < 112 ? 0 : 120);
    const [cut] = plan(take, [1, 1.05], real, hissing);

    near(cut[0], 1.3);
    near(cut[1], 1.6);
  });

  it('leaves a sound that may be a word where it is when it does not stand apart', () => {
    const take = levels(3, [
      [0.3, 1],
      [1, 1.3, -24],
      [2.1, 2.8],
    ]);

    expect(
      planFillerCuts({
        hints: [{ start: 1.05, end: 1.3, context: true }],
        real: [
          { text: 'from', start: 0.3, end: 1 },
          { text: 'then', start: 2.1, end: 2.8 },
        ],
        levels: take,
        duration: 3,
        params: REFINE_DEFAULTS,
      }).cuts
    ).toEqual([]);
  });
});

describe('planFillerCuts when Whisper times the words around the hesitation early', () => {
  const PACE = { from: 1, to: 1.3 };

  function plan(real: Array<{ text: string; start: number; end: number }>, sounds: Array<[number, number, number?]>) {
    return planFillerCuts({
      hints: [{ start: 1, end: 1.24 }],
      real,
      levels: levels(4, [[0.2, 0.7], [PACE.from, PACE.to], ...sounds]),
      duration: 4,
      params: REFINE_DEFAULTS,
    });
  }

  it('weighs a long word together with the next one, which may start inside it', () => {
    // "institutional design" fills 1.37-2.4 s; Whisper starts "design" at 1.74, which leaves 0.5 s to a long word.
    const { cuts } = plan(
      [
        { text: 'so', start: 0.2, end: 0.7 },
        { text: 'institutional', start: 1.24, end: 1.74 },
        { text: 'design', start: 1.74, end: 2.36 },
      ],
      [
        [1.37, 1.5],
        [1.56, 1.66],
        [1.7, 1.84],
        [1.9, 2.4],
      ]
    );

    expect(cuts).toEqual([[1, 1.3]]);
  });

  it('cuts nothing rather than the next sound when the one under the hint may be a word', () => {
    // "um I mean": "I" is timed inside the "um", and the short sound after it is the start of "mean".
    const { cuts, dropped } = plan(
      [
        { text: 'so', start: 0.2, end: 0.7 },
        { text: 'I', start: 1.24, end: 1.28 },
        { text: 'mean', start: 1.3, end: 1.6 },
      ],
      [
        [1.34, 1.43],
        [1.48, 1.7],
      ]
    );

    expect(cuts).toEqual([]);
    expect(dropped).toHaveLength(1);
  });
});
