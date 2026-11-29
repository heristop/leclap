import { describe, it, expect } from 'vitest';
import { contentScopes, mergedScopes } from '@/core/scopes';
import { expandSectionsSafe } from '@/core/expand-sections';

// `$first` in scope defaults: the chosen case is template text read like a `$when` object (its self-references are
// filled, its missing ones dropped, its loops refused); what the project or the render wrote at that path is kept;
// a `{{ project.* }}` inside a case is content at the chosen path, not a `$first` key of the content layer; and a
// list item a self-reference leaves with no value is dropped from the list.

type Bag = Record<string, unknown>;

const scoped = (defaults: Bag, extra: Bag = {}): Bag => ({ global: { scopes: { s: { defaults, ...extra } } } });
const merged = (descriptor: Bag, values: Bag = {}, project: Bag = {}) =>
  mergedScopes(descriptor, values, project).s as Bag;

describe('a self-reference inside a $first case', () => {
  const logo = (audio: string) => ({
    sound: 'clap.mp3',
    beat: true,
    cards: { logo: { $first: [{ $when: 'beat', audio }, { audio: 'none' }] } },
  });

  it('is filled from the merged scope', () => {
    expect((merged(scoped(logo('{{ sound }}'))).cards as Bag).logo).toEqual({ audio: 'clap.mp3' });
  });

  it('with no value drops its key', () => {
    expect((merged(scoped(logo('{{ missing }}'))).cards as Bag).logo).toEqual({});
  });

  it('that reads itself back is refused as a loop', () => {
    const defaults = {
      beat: true,
      cards: { logo: { $first: [{ $when: 'beat', a: '{{ cards.logo.b }}', b: '{{ cards.logo.a }}' }] } },
    };

    expect(() => merged(scoped(defaults))).toThrow(expect.objectContaining({ code: 'scope_reference_loop' }));
  });

  it('reaches the section that reads it', () => {
    const template = {
      ...scoped(logo('{{ sound }}')),
      sections: [
        {
          name: 's',
          type: 'color_background',
          options: { duration: 1, backgroundColor: '#000000' },
          inputs: [{ name: 'logo', type: 'image', url: '{{ s.cards.logo.audio }}' }],
        },
      ],
    };
    const result = expandSectionsSafe(template, {});

    expect(result.ok && (((result.data as Bag).sections as Bag[])[0].inputs as Bag[])[0].url).toBe('clap.mp3');
  });
});

describe('a key the render or the project wrote at a $first path', () => {
  const defaults = {
    dark: true,
    footer: {
      $first: [
        { $when: 'dark', bg: '#000', height: 88 },
        { bg: '#fff', height: 88 },
      ],
    },
  };

  it('is kept over the chosen case (render values)', () => {
    expect(merged(scoped(defaults), { footer: { height: 120 } }).footer).toEqual({ bg: '#000', height: 120 });
  });

  it('is kept over the chosen case (project block)', () => {
    const descriptor = scoped(defaults, { project: 'house' });

    expect(merged(descriptor, {}, { house: { footer: { height: 120 } } }).footer).toEqual({ bg: '#000', height: 120 });
  });

  it('is switched off with a $when object the template gates off', () => {
    const gatedOff = { dark: false, footer: { $when: 'dark', bg: '#000', height: 88 } };

    expect(merged(scoped(gatedOff), { footer: { height: 120 } }).footer).toBeNull();
  });
});

describe('a {{ project.* }} inside a $first case', () => {
  const logo = { $first: [{ $when: 'dark', url: '{{ project.brand.logo }}' }, { url: 'pictures/logo.png' }] };
  const template = {
    global: { scopes: { brand: { defaults: { dark: true, logo } } } },
    sections: [
      {
        name: 'a',
        type: 'color_background',
        options: { duration: 1, backgroundColor: '#000000' },
        inputs: [{ name: 'h', type: 'html', html: '<p>{{ brand.logo.url }}</p>', width: 200, height: 40 }],
      },
    ],
  };

  for (const project of [{}, { brand: { logo: '<b>logo</b>.png' } }]) {
    it(`is not refused as content structure (${Object.keys(project).length > 0 ? 'with' : 'without'} a project)`, () => {
      const result = expandSectionsSafe(template, undefined, { project });

      expect(result.ok ? 'ok' : result.error.code).toBe('ok');
    });
  }

  it('is content at the chosen path, escaped where it lands', () => {
    const project = { brand: { logo: '<b>logo</b>.png' } };
    const result = expandSectionsSafe(template, undefined, { project });

    expect(contentScopes(template, {}, project).brand).toEqual({ logo: { url: '<b>logo</b>.png' } });
    expect(result.ok && (((result.data as Bag).sections as Bag[])[0].inputs as Bag[])[0].html).toBe(
      '<p>&lt;b&gt;logo&lt;/b&gt;.png</p>'
    );
  });
});

describe('a list item a gated self-reference leaves with no value', () => {
  it('is dropped from the list', () => {
    const defaults = { on: true, g: { $when: 'on', fonts: ['{{ brandFont }}', 'Inter'] } };

    expect((merged(scoped(defaults)).g as Bag).fonts).toEqual(['Inter']);
  });

  it('keeps the items that have a value', () => {
    const defaults = { on: true, g: { $when: 'on', fonts: ['{{ brandFont }}', 'Inter'] } };

    // A value the render set stays a placeholder of the scope, written under the guard of the sink it lands in.
    expect((merged(scoped(defaults), { brandFont: 'Lora' }).g as Bag).fonts).toEqual(['{{ s.brandFont }}', 'Inter']);
  });
});
