import { describe, expect, it } from 'vitest';
import { sourcePreview, splitSourcePath } from './template-source.logic';

const lines = (count: number): string => Array.from({ length: count }, (_, index) => `line ${index + 1}`).join('\n');

describe('splitSourcePath', () => {
  it('keeps the file name apart from its folders, so only the folders give way', () => {
    expect(splitSourcePath('examples/motion-design/type-impact.json')).toEqual({
      folder: 'examples/motion-design/',
      file: 'type-impact.json',
    });
  });

  it('has no folder for a bare file name', () => {
    expect(splitSourcePath('type-impact.json')).toEqual({ folder: '', file: 'type-impact.json' });
  });
});

describe('sourcePreview', () => {
  it('shows a short template whole', () => {
    expect(sourcePreview(lines(20), 18)).toEqual({ code: lines(20), total: 20, hidden: 0 });
  });

  it('folds a long template to its first lines and counts the rest', () => {
    const preview = sourcePreview(lines(277), 18);

    expect(preview.code.split('\n')).toHaveLength(18);
    expect(preview.code.endsWith('line 18')).toBe(true);
    expect(preview).toMatchObject({ total: 277, hidden: 259 });
  });

  it('never folds away a handful of lines: showing them costs less than a button', () => {
    expect(sourcePreview(lines(24), 18).hidden).toBe(0);
  });

  it('ignores the trailing newline a file ends with', () => {
    expect(sourcePreview(`${lines(3)}\n`, 18)).toEqual({ code: lines(3), total: 3, hidden: 0 });
  });
});
