import { describe, it, expect } from 'vitest';
import { expandSectionsSafe } from '@/core/expand-sections';
import { expandPartialsSafe } from '@/core/partials';
import { withContentVariables } from '@/core/content-variables';

// A ref variable that reads content with no value is dropped, so the partial's own default applies. That default
// is template text: it is not marked as content, so its markup, styles and `$first` cases go in as written.

type Bag = Record<string, unknown>;

const layer = (html: string, css: string): Bag => ({ name: 'copy', type: 'html', width: 10, height: 10, html, css });
const section = (html: string, css: string, extra: Bag = {}): Bag => ({
  name: 'one',
  type: 'color_background',
  options: { duration: 1, backgroundColor: '#000000' },
  inputs: [layer(html, css)],
  ...extra,
});

function expanded(template: Bag, values?: Bag): Bag {
  const result = expandSectionsSafe(template, values);

  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  return ((result.data as Bag).sections as Bag[])[0];
}

const firstLayer = (out: Bag) => (out.inputs as Bag[])[0];

describe('a pre-filled ref variable whose content has no value', () => {
  const rows = (properties: Bag) => ({ type: 'list', items: { type: 'object', properties } });

  it('keeps a css default of the partial as written when the item lacks the key', () => {
    const template = {
      global: { orientation: 'landscape', fields: { rows: rows({ label: { type: 'text' }, css: { type: 'text' } }) } },
      partials: [
        {
          id: 'card',
          variables: { label: 'x', css: '.t { font-weight: 600 }' },
          sections: [section('<p class="t">{{ label }}</p>', '{{ css }}')],
        },
      ],
      sections: [
        {
          type: 'partial',
          ref: 'card',
          repeat: { over: 'rows' },
          variables: { label: '{{ item.label }}', css: '{{ item.css }}' },
        },
      ],
    };

    expect(firstLayer(expanded(template, { rows: [{ label: 'hello' }] })).css).toBe('.t { font-weight: 600 }');
  });

  it('keeps a markup default of the partial unescaped when the item lacks the key', () => {
    const template = {
      global: { orientation: 'landscape', fields: { rows: rows({ title: { type: 'text' } }) } },
      partials: [{ id: 'card', variables: { title: '<b>Default</b>' }, sections: [section('<p>{{ title }}</p>', '')] }],
      sections: [{ type: 'partial', ref: 'card', repeat: { over: 'rows' }, variables: { title: '{{ item.title }}' } }],
    };

    expect(firstLayer(expanded(template, { rows: [{}] })).html).toBe('<p><b>Default</b></p>');
  });

  it('fills an object default of an escaping partial read by path when the field is unset', () => {
    const template = {
      global: { orientation: 'landscape', fields: { heading: { type: 'text' } } },
      partials: [
        {
          id: 'card',
          escape: true,
          variables: { size: 40, title: { text: 'Size {{ size }}' } },
          sections: [section('<p>{{ title.text }}</p>', '')],
        },
      ],
      sections: [{ type: 'partial', ref: 'card', variables: { title: '{{ heading }}' } }],
    };

    expect(firstLayer(expanded(template, {})).html).toBe('<p>Size 40</p>');
  });

  it('chooses a $first case of an escaping partial default when the field is unset', () => {
    const template = {
      global: { fields: { note: { type: 'text' } } },
      partials: [
        {
          id: 'p',
          escape: true,
          variables: { title: 't', hold: { $first: [{ $when: 'title', for: 2 }] } },
          sections: [section('<p>x</p>', '', { layout: { hold: '{{ hold }}' } })],
        },
      ],
      sections: [{ type: 'partial', ref: 'p', variables: { hold: '{{ note }}' } }],
    };

    expect(expanded(template, {}).layout).toEqual({ hold: { for: 2 } });
  });
});

describe('a nested ref variable that reads content with no value', () => {
  const inner = {
    id: 'inner',
    variables: { title: 'Two', badge: '<b>Badge</b>', hold: { $first: [{ for: 2 }] } },
    sections: [section('<i>{{ badge }}</i>', '', { layout: { hold: '{{ hold }}' } })],
  };
  const outer = {
    id: 'outer',
    variables: { sub: 'x', title: 't' },
    sections: [
      { type: 'partial', ref: 'inner', variables: { title: '{{ title }}', badge: '{{ sub }}', hold: '{{ sub }}' } },
    ],
  };

  it('lets the inner partial default apply as template text', () => {
    const ref = withContentVariables(
      { type: 'partial', ref: 'outer', variables: { sub: null, title: 'Two' } },
      new Map([
        ['sub', 'rows[1].badge'],
        ['title', 'rows[1].title'],
      ])
    );
    const result = expandPartialsSafe({ partials: [inner, outer], sections: [ref] } as never);

    if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

    const out = ((result.data as Bag).sections as Bag[])[0];

    expect(firstLayer(out).html).toBe('<i><b>Badge</b></i>');
    expect(out.layout).toEqual({ hold: { for: 2 } });
  });
});
