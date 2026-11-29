import { describe, expect, it } from 'vitest';
import { DETERMINISM_RUNS, firstRunWithSameInputs, sameInputs, slotOfLine } from './determinism-runs.logic';

describe('determinism runs', () => {
  it('feeds two different clips into the same template, each giving its own video', () => {
    const firsts = DETERMINISM_RUNS.filter((run) => firstRunWithSameInputs(run) === undefined);

    expect(firsts).toHaveLength(2);
    expect(new Set(firsts.map(({ digest }) => digest)).size).toBe(2);
    expect(new Set(firsts.map(({ inputs }) => inputs.clip)).size).toBe(2);
    expect(new Set(firsts.map(({ poster }) => poster)).size).toBe(2);
  });

  it('repeats one set of inputs last, and that rerun gives the first run’s fingerprint', () => {
    const again = DETERMINISM_RUNS.at(-1)!;
    const first = firstRunWithSameInputs(again);

    expect(first?.run).toBe(2);
    expect(again.digest).toBe(first?.digest);
    expect(again.poster).toBe(first?.poster);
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
