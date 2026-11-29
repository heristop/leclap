import { describe, expect, it } from 'vitest';
import type { TemplatePartial } from '@leclap/creative-kit/partials';
import { partialSeedRows, partialVariableNames } from './partialVariables';

type PartialInput = Pick<TemplatePartial, 'sections' | 'variables'>;

describe('partialVariableNames', () => {
  it('collects {{ token }} references from nested section strings in first-seen order', () => {
    const partial: PartialInput = {
      sections: [
        {
          name: 'intro',
          type: 'text',
          options: { content: 'Hello {{ name }}', meta: { logo: '{{ logo }}' } },
        },
      ] as TemplatePartial['sections'],
    };

    expect(partialVariableNames(partial)).toEqual(['name', 'logo']);
  });

  it('merges and dedupes declared variables keys, preserving order', () => {
    const partial: PartialInput = {
      sections: [{ name: 's', type: 'text', options: { content: '{{ name }}' } }] as TemplatePartial['sections'],
      variables: { name: 'Ada', color: '#fff' },
    };

    expect(partialVariableNames(partial)).toEqual(['name', 'color']);
  });

  it('leaves out typed variables and paths, which a text row cannot edit', () => {
    const partial: PartialInput = {
      sections: [
        {
          name: 's',
          type: 'color_background',
          cues: { hold: '{{ hold.at }}' },
          options: { duration: '{{ seconds }}', backgroundColor: '{{ surface }}' },
          title: '{{ title }} {{ cardSize.0 }} {{ item.name }}',
        },
      ] as unknown as TemplatePartial['sections'],
      variables: {
        hold: { at: 1, for: 2 },
        seconds: 6,
        on: true,
        off: null,
        cardSize: [960, 384],
        surface: '#141416',
      },
    };

    expect(partialVariableNames(partial)).toEqual(['surface', 'title']);
  });

  it('returns an empty array when nothing is referenced or declared', () => {
    expect(partialVariableNames({ sections: [] })).toEqual([]);
  });
});

describe('partialSeedRows', () => {
  const partial: PartialInput = {
    sections: [
      { name: 'card', type: 'text', options: { content: '{{ title }} {{ name }}' } },
    ] as TemplatePartial['sections'],
    variables: { title: 'Default title', duration: 6 },
  };

  it('seeds a row only for a name the partial gives no default, so a default is never blanked', () => {
    expect(partialSeedRows({ variables: [] }, partial)).toEqual([{ name: 'name', value: '' }]);
  });

  it('seeds nothing for a ref that already carries typed variables', () => {
    expect(partialSeedRows({ variables: [], typedVariables: { duration: 8 } }, partial)).toEqual([]);
  });

  it('seeds nothing once the author has rows', () => {
    expect(partialSeedRows({ variables: [{ name: 'x', value: 'y' }] }, partial)).toEqual([]);
  });
});
