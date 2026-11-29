import { describe, expect, it } from 'vitest';
import { fieldInputValues } from '../src/editor/field-input-value';

describe('fieldInputValues', () => {
  const global = {
    fields: {
      rows: { type: 'list', items: { type: 'object', properties: { name: { type: 'text' } } } },
      tags: { type: 'list', items: { type: 'text' } },
      title: { type: 'text' },
    },
  };

  it('parses a declared list or object answer and leaves the rest as given', () => {
    expect(
      fieldInputValues(global, { rows: '[{"name":"x"}]', tags: 'fast, local', title: '[1]', other: '[2]', n: 3 })
    ).toEqual({ rows: [{ name: 'x' }], tags: ['fast', 'local'], title: '[1]', other: '[2]', n: 3 });
  });

  it('leaves an answer that is no JSON as written, for the render to report', () => {
    expect(fieldInputValues(global, { rows: 'x' })).toEqual({ rows: 'x' });
  });
});
