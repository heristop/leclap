import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DETERMINISM_RUNS, changeFrom, slotValue } from './determinism-runs.logic';

const byRun = (run: number) => DETERMINISM_RUNS.find((lane) => lane.run === run)!;

describe('slotValue', () => {
  it('prints what a run puts in a field, the clip by its file name', () => {
    expect(slotValue(byRun(1), 'clip')).toBe('doctor-office-clinic.mp4');
    expect(slotValue(byRun(3), 'accent')).toBe('#FFF685');
    expect(slotValue(byRun(2), 'accent')).toBe('#FF8AAE');
    expect(slotValue(byRun(1), 'role')).toBe('Doctor');
    expect(slotValue(byRun(2), 'show')).toBe('Health Minute');
    expect(slotValue(byRun(3), 'line')).toBe(slotValue(byRun(2), 'line'));
  });
});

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

  it('films someone else under the same brand: runs 1 and 2 share the show and the accent, not the person', () => {
    const [one, two] = DETERMINISM_RUNS;

    expect(two.inputs.show).toBe(one.inputs.show);
    expect(two.inputs.accent).toBe(one.inputs.accent);
    for (const field of ['clip', 'name', 'role'] as const) expect(two.inputs[field]).not.toBe(one.inputs[field]);
  });

  it('changes one value of run 2 last, and that run comes out as a video of its own', () => {
    const last = DETERMINISM_RUNS.at(-1)!;
    const change = changeFrom(last);

    expect(last.run).toBe(3);
    expect(change?.run).toBe(byRun(2));
    expect(change?.field).toBe('accent');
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
    for (const { video } of DETERMINISM_RUNS) expect(video).toMatch(/^\/videos\/home\/determinism\/[a-z0-9-]+\.mp4$/);
  });

  it('shows fingerprints as the first 12 hex characters of the output digest', () => {
    for (const { digest } of DETERMINISM_RUNS) expect(digest).toMatch(/^[0-9a-f]{12}$/);
  });
});

describe('the template stage stylesheet', () => {
  const css = readFileSync(new URL('./determinism-stage.css', import.meta.url), 'utf8');

  it('pins in small-viewport units on a phone, so Safari’s toolbar never moves the stage', () => {
    expect(css).toMatch(/\.det\[data-pinned\] \.det-track \{\s*height: 360svh;/);
    expect(css).toMatch(/height: calc\(100svh - 4rem\)/);
  });

  it('never overshoots what the scroll drives', () => {
    expect(css).not.toContain('1.56');
    expect(css).not.toContain('--ease-spring');
  });

  it('has no trace of the pipeline', () => {
    for (const gone of ['det-lane', 'det-in', 'det-out', 'det-loupe', 'det-shared']) expect(css).not.toContain(gone);
  });
});
