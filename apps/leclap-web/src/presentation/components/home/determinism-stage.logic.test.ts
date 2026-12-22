import { describe, expect, it } from 'vitest';
import { FOCUS, REGIONS } from './determinism-regions';
import { STILL_TIME } from './determinism-runs.logic';
import {
  BEATS,
  CHAPTERS,
  beatAt,
  beatForField,
  beatForRun,
  beatScrollTop,
  beatWindow,
  chapterOf,
  runTime,
  stageAt,
  stageFrame,
  stageVars,
  type Beat,
} from './determinism-stage.logic';

const mid = (beat: Beat) => (beatWindow(beat).from + beatWindow(beat).to) / 2;
const at = (beat: Beat, share: number) => beatWindow(beat).from + (beatWindow(beat).to - beatWindow(beat).from) * share;

describe('the template stage beats', () => {
  it('tours one template: intro, transition, clip, the lower third, logo, music, outro, then the runs', () => {
    expect(BEATS).toEqual([
      'intro',
      'transition',
      'clip',
      'name',
      'role',
      'accent',
      'logo',
      'music',
      'outro',
      'inputs',
      'change',
      'again',
    ]);
  });

  it('tiles the scroll with no gap, each beat at least 8 % of it', () => {
    expect(beatWindow('intro').from).toBe(0);
    for (const [i, beat] of BEATS.entries()) {
      if (i > 0) expect(beatWindow(beat).from).toBeCloseTo(beatWindow(BEATS[i - 1]).to, 6);
      expect(beatWindow(beat).to - beatWindow(beat).from, beat).toBeGreaterThanOrEqual(0.08 - 1e-9);
    }
    expect(beatWindow('again').to).toBe(1);
  });

  it('gives a beat for any number', () => {
    for (const p of [-1, 0, Number.NaN]) expect(beatAt(p)).toBe('intro');
    for (const p of [0.97, 1, 7]) expect(beatAt(p)).toBe('again');
  });

  it('shows run 1 through the tour, run 2 on new inputs, run 3 once the value has changed', () => {
    for (const beat of ['intro', 'transition', 'clip', 'name', 'role', 'accent', 'logo', 'music', 'outro'] as const) {
      expect(stageAt(mid(beat)).run, beat).toBe(1);
    }
    expect(stageAt(mid('inputs')).run).toBe(2);
    expect(stageAt(mid('change')).run).toBe(3);
    expect(stageAt(1).run).toBe(3);
  });

  it('brackets the cards, the bars, the logo, and the picture otherwise', () => {
    const regions = Object.fromEntries(BEATS.map((beat) => [beat, stageAt(mid(beat)).region]));

    expect(regions).toEqual({
      intro: 'intro',
      transition: 'frame',
      clip: 'frame',
      name: 'name',
      role: 'role',
      accent: 'accent',
      logo: 'logo',
      music: 'frame',
      outro: 'outro',
      inputs: 'frame',
      change: 'accent',
      again: 'frame',
    });
  });

  it('wipes from run 2 to run 3 across the middle of the change, and nowhere else', () => {
    expect(stageAt(mid('inputs')).wipe).toBe(0);
    expect(stageAt(beatWindow('change').from).wipe).toBe(0);
    expect(stageAt(mid('change')).wipe).toBeCloseTo(0.5, 6);
    expect(stageAt(at('change', 0.9)).wipe).toBe(1);
    expect(stageAt(1).wipe).toBe(1);
  });

  it('states the repeat only on its own beat', () => {
    expect(stageAt(mid('change')).again).toBe(false);
    expect(stageAt(mid('again')).again).toBe(true);
  });

  it('lands a jump into the middle of the runs on a whole state', () => {
    expect(stageAt(mid('inputs'))).toMatchObject({ beat: 'inputs', run: 2, region: 'frame', wipe: 0, again: false });
  });

  it('finds the beat that shows a field and the beat that shows a run', () => {
    expect((['clip', 'name', 'role', 'show', 'line', 'accent'] as const).map(beatForField)).toEqual([
      'clip',
      'name',
      'role',
      'intro',
      'music',
      'accent',
    ]);
    expect(([1, 2, 3] as const).map(beatForRun)).toEqual(['intro', 'inputs', 'change']);
  });
});

describe('the stage as custom properties', () => {
  it('pushes in on the bars only, from the focus that keeps the face in frame', () => {
    expect(stageVars(stageAt(mid('name')))['--zoom']).toBe(String(FOCUS.zoom));
    expect(stageVars(stageAt(mid('name')))['--ox']).toBe(FOCUS.x.toFixed(4));
    for (const beat of ['intro', 'clip', 'logo', 'music', 'outro', 'inputs', 'again'] as const) {
      expect(stageVars(stageAt(mid(beat)))['--zoom'], beat).toBe('1');
    }
  });

  it('puts the brackets on the region of the run on show', () => {
    const vars = stageVars(stageAt(mid('change')));

    expect(Number(vars['--bw'])).toBeCloseTo(REGIONS[3].accent.w, 4);
    expect(Number(vars['--bx'])).toBeCloseTo(REGIONS[3].accent.x, 4);
    expect(vars['--wipe']).toBe('0.5000');
  });
});

describe('the stage between beats', () => {
  it('holds each beat’s own state once its travel is done', () => {
    for (const beat of BEATS) {
      const end = beatWindow(beat).to - 0.001;

      expect(Number(stageFrame(end)['--zoom'])).toBeCloseTo(Number(stageVars(stageAt(end))['--zoom']), 4);
      expect(stageFrame(end)['--bx'], beat).toBe(stageVars(stageAt(end))['--bx']);
    }
  });

  it('starts each beat where the last one ended, so nothing jumps at a boundary', () => {
    for (const [i, beat] of BEATS.entries()) {
      if (i === 0) continue;
      const edge = beatWindow(beat).from;
      const before = stageFrame(edge - 1e-6);
      const after = stageFrame(edge);

      for (const key of ['--zoom', '--bx', '--by', '--bw', '--bh', '--run2'] as const) {
        expect(Number(after[key]), `${beat} ${key}`).toBeCloseTo(Number(before[key]), 3);
      }
    }
  });

  it('holds run 1 and keeps run 2 hidden while the new clip flies in, then hands off to run 2', () => {
    const { from, to } = beatWindow('inputs');
    const during = from + (to - from) * 0.25 * 0.5;

    expect(Number(stageFrame(during)['--swap'])).toBeGreaterThan(0);
    expect(stageFrame(during)['--run2']).toBe('0.0000');
    expect(runTime(2, during)).toBeCloseTo(1.7, 6);
  });

  it('lands a jump into new inputs on run 2, fully faded in', () => {
    expect(stageFrame(at('inputs', 0.4))['--run2']).toBe('1.0000');
    expect(stageFrame(mid('outro'))['--run2']).toBe('0.0000');
    expect(stageFrame(1)['--run2']).toBe('1.0000');
  });

  it('never overshoots: the zoom stays between its two ends', () => {
    for (let p = 0; p <= 1; p += 0.005) {
      const zoom = Number(stageFrame(p)['--zoom']);

      expect(zoom).toBeGreaterThanOrEqual(1);
      expect(zoom).toBeLessThanOrEqual(FOCUS.zoom);
    }
  });

  it('lets the name bar land before the frame pushes in and the brackets leave the picture', () => {
    const landing = stageFrame(at('name', 0.3));

    expect(landing['--zoom']).toBe('1.0000');
    expect(landing['--bx']).toBe(stageVars(stageAt(mid('clip')))['--bx']);
    expect(Number(stageFrame(beatWindow('name').to - 0.001)['--zoom'])).toBeCloseTo(FOCUS.zoom, 4);
  });
});

describe('runTime', () => {
  it('plays run 1’s intro card in on the intro, never from its empty frame, and holds it landed', () => {
    expect(runTime(1, 0)).toBeCloseTo(0.6, 6);
    expect(runTime(1, mid('intro'))).toBeCloseTo(1, 6);
  });

  it('crosses into the clip on the transition, holds the clip alone, lands the bar on the name', () => {
    expect(runTime(1, at('transition', 0.3))).toBeGreaterThan(1);
    expect(runTime(1, at('transition', 0.3))).toBeLessThan(1.7);
    expect(runTime(1, mid('clip'))).toBeCloseTo(1.7, 6);
    expect(runTime(1, mid('role'))).toBeCloseTo(STILL_TIME, 6);
    expect(runTime(1, mid('logo'))).toBeCloseTo(STILL_TIME, 6);
    expect(runTime(1, mid('music'))).toBeCloseTo(STILL_TIME, 6);
  });

  it('plays the outro card in on the outro', () => {
    expect(runTime(1, mid('outro'))).toBeCloseTo(5.6, 6);
  });

  it('cuts run 1 back to its talk frame as the swap begins, so someone else replaces someone, not a card', () => {
    expect(runTime(1, beatWindow('inputs').from)).toBeCloseTo(STILL_TIME, 6);
    expect(runTime(1, 1)).toBeCloseTo(STILL_TIME, 6);
  });

  it('holds run 2 on its clip, lands its bar over the first half of new inputs, and never runs backwards in a beat', () => {
    expect(runTime(2, 0)).toBeCloseTo(1.7, 6);
    expect(runTime(2, at('inputs', 0.6))).toBeCloseTo(STILL_TIME, 6);
    for (const run of [1, 2] as const) {
      for (const beat of BEATS) {
        const { from, to } = beatWindow(beat);
        let last = runTime(run, from);

        for (let p = from; p < to; p += 0.002) {
          expect(runTime(run, p), `${run} ${beat}`).toBeGreaterThanOrEqual(last - 1e-9);
          last = runTime(run, p);
        }
      }
    }
  });
});

describe('the stage timeline chapters', () => {
  it('groups the twelve beats into six chapters a phone can tap', () => {
    expect(CHAPTERS.map(({ id }) => id)).toEqual(['intro', 'clip', 'lowerThird', 'finish', 'outro', 'runs']);
    expect(CHAPTERS[0].at).toBe(0);
  });

  it('finds the chapter of every beat, starting where its first beat starts', () => {
    expect(chapterOf('transition')).toBe('intro');
    expect(chapterOf('accent')).toBe('lowerThird');
    expect(chapterOf('music')).toBe('finish');
    expect(chapterOf('change')).toBe('runs');
    for (const chapter of CHAPTERS) expect(beatWindow(chapter.first).from).toBe(chapter.at);
  });
});

describe('beatScrollTop', () => {
  it('scrolls so a beat sits at its midpoint, to the pixel', () => {
    const track = { top: 1000, height: 3600 };

    expect(beatScrollTop('name', track, 900, 64)).toBeCloseTo(1000 - 64 + (3600 - 836) * mid('name'), 6);
  });
});
