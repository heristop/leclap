import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DETERMINISM_RUNS,
  FIELD_NAMES,
  activeLane,
  changeFrom,
  laneAt,
  laneWindow,
  litFields,
  slotOfLine,
  stepAt,
  type LaneBounds,
} from './determinism-runs.logic';

const byRun = (run: number) => DETERMINISM_RUNS.find((lane) => lane.run === run)!;

describe('determinism runs', () => {
  it('feeds two different clips into the same template, each giving its own video', () => {
    const [one, two] = DETERMINISM_RUNS;

    expect(one.inputs.clip).not.toBe(two.inputs.clip);
    expect(one.digest).not.toBe(two.digest);
    expect(one.video).not.toBe(two.video);
    expect(one.poster).not.toBe(two.poster);
  });

  it('numbers the lanes in order, one per run', () => {
    expect(DETERMINISM_RUNS.map(({ lane }) => lane)).toEqual([1, 2, 3]);
    expect(DETERMINISM_RUNS.map(({ run }) => run)).toEqual([1, 2, 3]);
  });

  it('has no run that repeats another run’s inputs', () => {
    const inputs = DETERMINISM_RUNS.map(({ inputs: values }) => JSON.stringify(values));

    expect(new Set(inputs).size).toBe(inputs.length);
    expect(new Set(DETERMINISM_RUNS.map(({ digest }) => digest)).size).toBe(DETERMINISM_RUNS.length);
  });

  it('changes one value of run 2 last, and that run comes out as a video of its own', () => {
    const last = DETERMINISM_RUNS.at(-1)!;
    const change = changeFrom(last);

    expect(last.run).toBe(3);
    expect(change?.run).toBe(byRun(2));
    expect(change?.field).toBe('name');
    expect(last.inputs.clip).toBe(byRun(2).inputs.clip);
    expect(last.video).not.toBe(byRun(2).video);
    expect(last.poster).not.toBe(byRun(2).poster);
  });

  it('finds no single change for a run that starts from new footage', () => {
    for (const lane of DETERMINISM_RUNS.slice(0, 2)) expect(changeFrom(lane)).toBeUndefined();
  });

  it('gives every distinct fingerprint its own scrub video, named after its content', () => {
    const videos = new Map(DETERMINISM_RUNS.map(({ digest, video }) => [digest, video]));

    expect(new Set(videos.values()).size).toBe(videos.size);
    for (const { video } of DETERMINISM_RUNS) expect(video).toMatch(/^\/videos\/home\/determinism\/[a-z-]+\.mp4$/);
  });

  it('shows fingerprints as the first 12 hex characters of the output digest', () => {
    for (const { digest } of DETERMINISM_RUNS) expect(digest).toMatch(/^[0-9a-f]{12}$/);
  });

  it('marks the lines of the excerpt that declare or fill a field', () => {
    expect(slotOfLine('      "clip": { "type": "media" },')).toBe('clip');
    expect(slotOfLine('    "options": { "videoUrl": "{{ clip }}" },')).toBe('clip');
    expect(slotOfLine('      "name": { "type": "text", "maxLength": 28 },')).toBe('name');
    expect(slotOfLine('      "title": { "en": "{{ name }}" },')).toBe('name');
    expect(slotOfLine('      "subtitle": { "en": "{{ role }}" },')).toBe('role');
    expect(slotOfLine('      "accent": "{{ accent }}"')).toBe('accent');
    expect(slotOfLine('    "lowerThird": {')).toBeUndefined();
    expect(slotOfLine('    "type": "video",')).toBeUndefined();
  });

  it('lights every field for a run, and only the changed one for the run that changes a value', () => {
    expect(litFields(byRun(1))).toEqual(FIELD_NAMES);
    expect(litFields(byRun(2))).toEqual(FIELD_NAMES);
    expect(litFields(byRun(3))).toEqual(['name']);
  });
});

// Three lanes stacked 20 px apart, 200 px tall each, from y = 1000.
const LANES: LaneBounds[] = [0, 1, 2].map((index) => ({ top: 1000 + index * 220, bottom: 1200 + index * 220 }));

describe('active lane', () => {
  it('lights nothing before the first lane and after the last', () => {
    expect(activeLane(LANES, 999, null)).toBeNull();
    expect(activeLane(LANES, 1641, 3)).toBeNull();
    expect(activeLane([], 100, null)).toBeNull();
  });

  it('is the lane the focus line is inside, 1-based', () => {
    expect(activeLane(LANES, 1100, null)).toBe(1);
    expect(activeLane(LANES, 1320, null)).toBe(2);
    expect(activeLane(LANES, 1500, null)).toBe(3);
  });

  it('holds the lane it has in the gap between two lanes instead of dropping out', () => {
    expect(activeLane(LANES, 1210, 1)).toBe(1);
    expect(activeLane(LANES, 1210, 2)).toBe(2);
    expect(activeLane(LANES, 1210, null)).toBe(1);
  });

  it('changes lane exactly once per boundary on a slow sweep, both ways, never flickering back', () => {
    const sweep = (from: number, to: number, step: number) => {
      const seen: (number | null)[] = [];
      let current: number | null = null;

      for (let focus = from; step > 0 ? focus <= to : focus >= to; focus += step) {
        current = activeLane(LANES, focus, current);

        if (seen.at(-1) !== current) seen.push(current);
      }

      return seen;
    };

    expect(sweep(900, 1700, 1)).toEqual([null, 1, 2, 3, null]);
    expect(sweep(1700, 900, -1)).toEqual([null, 3, 2, 1, null]);
  });
});

describe('determinism runs stylesheet', () => {
  const css = readFileSync(new URL('./determinism-runs.css', import.meta.url), 'utf8');

  it('does not pulse a slot line on every lane’s scroll timeline', () => {
    expect(css).not.toMatch(/@keyframes det-slot\b/);
    expect(css).not.toMatch(/\.det-slot[^{]*\{[^}]*animation/);
  });

  it('has no trace of a rerun lane', () => {
    expect(css).not.toContain('--det-lane-4');
    expect(css).not.toContain('det-shared');
  });
});

describe('the pinned stage', () => {
  it('opens on the template alone, then plays one lane after another and holds the last', () => {
    expect(laneWindow(1).from).toBeCloseTo(0.16, 6);
    expect(laneWindow(1).to).toBeCloseTo(laneWindow(2).from, 6);
    expect(laneWindow(3).to).toBeCloseTo(0.94, 6);
  });

  it('lights no lane over the template, then the lane whose window holds the progress, the last through the hold', () => {
    expect(laneAt(0)).toBeNull();
    expect(laneAt(0.1)).toBeNull();
    expect(laneAt(0.2)).toBe(1);
    expect(laneAt((laneWindow(2).from + laneWindow(2).to) / 2)).toBe(2);
    expect(laneAt(0.9)).toBe(3);
    expect(laneAt(1)).toBe(3);
  });
});

describe('the pinned stage steps', () => {
  it('reads the template, each run in turn, then the whole pipeline through the hold', () => {
    expect(stepAt(0.05)).toBe('template');
    expect(stepAt(0.2)).toBe('run1');
    expect(stepAt((laneWindow(2).from + laneWindow(2).to) / 2)).toBe('run2');
    expect(stepAt(0.9)).toBe('run3');
    expect(stepAt(0.97)).toBe('all');
    expect(stepAt(1)).toBe('all');
  });
});
