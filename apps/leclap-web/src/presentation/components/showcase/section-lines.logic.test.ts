import { describe, expect, it } from 'vitest';
import { sectionLineRanges } from './section-lines.logic';

const text = JSON.stringify(
  {
    meta: { name: 'a "sections": [ tricky ] {name}' },
    global: { sections: [1] },
    sections: [{ type: 'video', options: { duration: 2 } }, { type: 'partial', ref: 'x' }, 'bare', [1, 2]],
  },
  null,
  2
);

describe('sectionLineRanges', () => {
  it('maps each top-level section to the lines it spans, by position', () => {
    const lines = text.split('\n');
    const ranges = sectionLineRanges(text);

    expect(ranges).toHaveLength(4);
    expect(lines[ranges[0].start]).toBe('    {');
    expect(lines[ranges[0].end]).toBe('    },');
    expect(lines[ranges[1].start]).toBe('    {');
    expect(lines[ranges[2].start]).toBe('    "bare",');
    expect(ranges[2].end).toBe(ranges[2].start);
    expect(lines[ranges[3].start]).toBe('    [');
  });

  it('ignores a "sections" key that is nested, or only quoted inside a string', () => {
    expect(
      sectionLineRanges(JSON.stringify({ global: { sections: [1] }, meta: { n: '"sections": [' } }, null, 2))
    ).toEqual([]);
  });

  it('counts a single-line array of sections', () => {
    expect(sectionLineRanges('{"sections":[{"a":1},{"b":2}]}')).toEqual([
      { start: 0, end: 0 },
      { start: 0, end: 0 },
    ]);
  });

  it('copes with escapes and with text that is not a template', () => {
    expect(sectionLineRanges(String.raw`{"sections":[{"a":"q\"}]"}]}`)).toEqual([{ start: 0, end: 0 }]);
    expect(sectionLineRanges('not json')).toEqual([]);
    expect(sectionLineRanges('')).toEqual([]);
    expect(sectionLineRanges('[1,2]')).toEqual([]);
  });
});
