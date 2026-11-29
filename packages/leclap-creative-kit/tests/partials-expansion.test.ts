import { describe, expect, it } from 'vitest';
import { expandPartialsSafe, expandPartialsWithRegistry, type TemplatePartial } from '../src/partials';
import type { TemplateDescriptor } from '../src/types';

// The apps expand partials through the kit before they validate, preview or render: it must expand as the engine's
// own entry does (repeat, the ref pre-fill, global.scopes), or an app draws what the CLI and the MCP never would.

type Bag = Record<string, any>;

const card: TemplatePartial = {
  id: 'card',
  escape: true,
  sections: [
    {
      name: 'c',
      type: 'color_background',
      options: { backgroundColor: '#000000', duration: 1 },
      html: [{ html: '<div class="t">{{ title }}</div>', css: '.t{color:#fff}' }],
    },
  ],
} as unknown as TemplatePartial;

const row: TemplatePartial = {
  id: 'row',
  sections: [
    {
      name: 'r',
      type: 'color_background',
      options: { backgroundColor: '#000000', duration: 1 },
      caption: { text: { en: '{{ label }}' } },
    },
  ],
} as unknown as TemplatePartial;

function sections(descriptor: Bag, values?: Record<string, unknown>): Bag[] {
  return (expandPartialsWithRegistry(descriptor as TemplateDescriptor, [card, row], values) as Bag).sections;
}

describe('expandPartialsWithRegistry', () => {
  it('hands a field value to a partial that escapes its values, not its braces', () => {
    const descriptor = {
      global: { orientation: 'landscape', fields: { headline: { type: 'text', default: 'Hello world' } } },
      sections: [{ type: 'partial', ref: 'card', variables: { title: '{{ headline }}' } }],
    };

    expect(sections(descriptor)[0].html[0].html).toBe('<div class="t">Hello world</div>');
    expect(sections(descriptor, { headline: 'Launch day' })[0].html[0].html).toBe('<div class="t">Launch day</div>');
  });

  it('expands a repeated ref once per item', () => {
    const descriptor = {
      global: {
        orientation: 'landscape',
        fields: {
          rows: {
            type: 'list',
            items: { type: 'object', properties: { name: { type: 'text' } } },
            default: [{ name: 'alpha' }, { name: 'beta' }],
          },
        },
      },
      sections: [{ type: 'partial', ref: 'row', repeat: { over: 'rows' }, variables: { label: '{{ item.name }}' } }],
    };

    expect(sections(descriptor).map((section) => section.caption.text.en)).toEqual(['alpha', 'beta']);
  });

  it('leaves the registry out of the expanded descriptor and keeps the template its own partials', () => {
    const own = { ...row, id: 'own' };
    const expanded = expandPartialsWithRegistry(
      { global: { orientation: 'landscape' }, partials: [own], sections: [{ type: 'partial', ref: 'own' }] } as never,
      [card, row]
    ) as Bag;

    expect(expanded.partials).toEqual([own]);
    expect(expanded.sections).toHaveLength(1);
  });

  it('throws on an unknown ref', () => {
    expect(() =>
      sections({ global: { orientation: 'landscape' }, sections: [{ type: 'partial', ref: 'nope' }] })
    ).toThrow();
  });
});

describe('expandPartialsSafe', () => {
  it('reports an unknown ref as a finding instead of throwing', () => {
    const result = expandPartialsSafe({
      global: { orientation: 'landscape' },
      sections: [{ type: 'partial', ref: 'nope' }],
    });

    expect(result.ok).toBe(false);
  });
});
