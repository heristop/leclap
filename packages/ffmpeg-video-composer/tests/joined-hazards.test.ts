import { describe, it, expect } from 'vitest';
import { expandSectionsSafe } from '@/core/expand-sections';
import { resolveFields } from '@/core/fields';

// Each content value written into styles is checked where it lands; two of them side by side may not spell
// together what neither holds alone (`ur` + `l(…)`, `red /` + `*`), whatever fills them.

type Bag = Record<string, unknown>;
type Outcome = { refused: string } | { css: string; html: string };

const section = (html: string, css: string): Bag => ({
  name: 'a',
  type: 'color_background',
  options: { duration: 1, backgroundColor: '#000000' },
  inputs: [{ name: 'h', type: 'html', html, css, width: 200, height: 40 }],
});

function layerOf(sections: unknown): Outcome {
  const input = ((sections as Bag[])[0].inputs as Bag[])[0];

  return { css: input.css as string, html: input.html as string };
}

function expanded(template: Bag, values: Bag): Outcome {
  const result = expandSectionsSafe(template, values);

  return result.ok ? layerOf((result.data as Bag).sections) : { refused: result.error.code };
}

type Layer = (read: (key: string) => string) => [html: string, css: string];

const SOURCES: Record<string, (layer: Layer, a: string, b: string) => Outcome> = {
  scope: (layer, a, b) =>
    expanded(
      {
        global: { scopes: { s: { defaults: { a: '', b: '' } } } },
        sections: [section(...layer((key) => `{{ s.${key} }}`))],
      },
      { a, b }
    ),
  field: (layer, a, b) => {
    const descriptor = {
      global: { fields: { a: { type: 'text' }, b: { type: 'text' } } },
      sections: [section(...layer((key) => `{{ ${key} }}`))],
    };
    const resolved = resolveFields(descriptor, { a, b });
    const issue = resolved.issues.at(0);

    return issue ? { refused: issue.code } : layerOf(resolved.descriptor.sections);
  },
  repeat: (layer, a, b) =>
    expanded(
      {
        global: {
          fields: {
            rows: { type: 'list', items: { type: 'object', properties: { a: { type: 'text' }, b: { type: 'text' } } } },
          },
        },
        sections: [{ ...section(...layer((key) => `{{ item.${key} }}`)), repeat: { over: 'rows' } }],
      },
      { rows: [{ a, b }] }
    ),
  'escaping partial': (layer, a, b) =>
    expanded(
      {
        partials: [
          {
            id: 'p',
            escape: true,
            variables: { a: '', b: '' },
            sections: [section(...layer((key) => `{{ ${key} }}`))],
          },
        ],
        sections: [{ type: 'partial', ref: 'p', variables: { a, b } }],
      },
      {}
    ),
};

const REFUSALS: Record<string, string> = {
  scope: 'scope_unsafe_value',
  field: 'field_type_mismatch',
  repeat: 'scope_unsafe_value',
  'escaping partial': 'partial_variable_unsafe',
};

const inCss: Layer = (read) => ['<p class="t">x</p>', `.t { background-image: ${read('a')}${read('b')} }`];
const inStyle: Layer = (read) => [`<p style="background-image: ${read('a')}${read('b')}">x</p>`, '.t { color: red }'];
const commentInCss: Layer = (read) => [
  '<p class="t">x</p>',
  `.t { color: ${read('a')}${read('b')} } .u { display: flex }`,
];

describe('content values side by side in styles', () => {
  for (const [source, fill] of Object.entries(SOURCES)) {
    it(`${source}: refused when two values spell url( in css`, () => {
      expect(fill(inCss, 'ur', 'l(https://example.com/x.png)')).toEqual({ refused: REFUSALS[source] });
    });

    it(`${source}: refused when two values spell url( in a style attribute`, () => {
      expect(fill(inStyle, 'ur', 'l(https://example.com/x.png)')).toEqual({ refused: REFUSALS[source] });
    });

    it(`${source}: refused when two values open a comment in css`, () => {
      expect(fill(commentInCss, 'red /', '*')).toEqual({ refused: REFUSALS[source] });
    });

    it(`${source}: written when the url( is the template's own`, () => {
      const layer: Layer = (read) => [
        '<p class="t">x</p>',
        `.t { background-image: url(${read('a')}${read('b')}.png) }`,
      ];

      expect(fill(layer, 'pic', 'ture')).toEqual({
        html: '<p class="t">x</p>',
        css: '.t { background-image: url(picture.png) }',
      });
    });
  }
});
