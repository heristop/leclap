import { describe, expect, it } from 'vitest';
import { DETERMINISM_RUNS, changeFrom, firstRunWithSameInputs, sameInputs, slotOfLine } from './determinism-runs.logic';

const byRun = (run: number) => DETERMINISM_RUNS.find((lane) => lane.run === run && !firstRunWithSameInputs(lane))!;

describe('determinism runs', () => {
  it('feeds two different clips into the same template, each giving its own video', () => {
    const [one, two] = DETERMINISM_RUNS;

    expect(one.inputs.clip).not.toBe(two.inputs.clip);
    expect(one.digest).not.toBe(two.digest);
    expect(one.video).not.toBe(two.video);
    expect(one.poster).not.toBe(two.poster);
  });

  it('numbers the lanes in order, one scroll timeline each', () => {
    expect(DETERMINISM_RUNS.map(({ lane }) => lane)).toEqual([1, 2, 3, 4]);
  });

  it('repeats run 2’s inputs right under it, and that rerun gives run 2’s fingerprint and video', () => {
    const again = DETERMINISM_RUNS[2];
    const first = firstRunWithSameInputs(again);

    expect(first?.run).toBe(2);
    expect(again.run).toBe(2);
    expect(again.digest).toBe(first?.digest);
    expect(again.video).toBe(first?.video);
    expect(again.poster).toBe(first?.poster);
  });

  it('changes one value of run 2 last, and that run comes out as a video of its own', () => {
    const last = DETERMINISM_RUNS.at(-1)!;
    const change = changeFrom(last);

    expect(last.run).toBe(3);
    expect(change?.run).toBe(byRun(2));
    expect(change?.field).toBe('name');
    expect(last.inputs.clip).toBe(byRun(2).inputs.clip);
    expect(DETERMINISM_RUNS.filter(({ digest }) => digest === last.digest)).toHaveLength(1);
    expect(last.video).not.toBe(byRun(2).video);
    expect(last.poster).not.toBe(byRun(2).poster);
  });

  it('finds no single change for a run that repeats or starts from new footage', () => {
    for (const lane of DETERMINISM_RUNS.slice(0, 3)) expect(changeFrom(lane)).toBeUndefined();
  });

  it('gives every distinct fingerprint its own scrub video, named after its content', () => {
    const videos = new Map(DETERMINISM_RUNS.map(({ digest, video }) => [digest, video]));

    expect(new Set(videos.values()).size).toBe(videos.size);
    for (const { video } of DETERMINISM_RUNS) expect(video).toMatch(/^\/videos\/home\/determinism\/[a-z-]+\.mp4$/);
  });

  it('shows fingerprints as the first 12 hex characters of the output digest', () => {
    for (const { digest } of DETERMINISM_RUNS) expect(digest).toMatch(/^[0-9a-f]{12}$/);
  });

  it('compares every input, not only the clip', () => {
    const [one] = DETERMINISM_RUNS;

    expect(sameInputs(one.inputs, { ...one.inputs })).toBe(true);
    expect(sameInputs(one.inputs, { ...one.inputs, name: 'Other' })).toBe(false);
    expect(sameInputs(one.inputs, { ...one.inputs, role: 'Other' })).toBe(false);
    expect(sameInputs(one.inputs, { ...one.inputs, accent: '#000000' })).toBe(false);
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
});
