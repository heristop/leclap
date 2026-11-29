import { partialTextVariables } from './partial-text-variables';

describe('partialTextVariables', () => {
  it('keeps the text defaults a field can edit, in order', () => {
    expect(partialTextVariables({ title: 'Hello', color: '#fff' })).toEqual([
      ['title', 'Hello'],
      ['color', '#fff'],
    ]);
  });

  it('leaves out numbers, booleans, lists, objects and null', () => {
    const variables = { title: 'Hello', hold: { at: 1, for: 2 }, seconds: 6, on: true, focus: null, size: [1, 2] };

    expect(partialTextVariables(variables)).toEqual([['title', 'Hello']]);
  });

  it('is empty without variables', () => {
    expect(partialTextVariables(undefined)).toEqual([]);
  });
});
