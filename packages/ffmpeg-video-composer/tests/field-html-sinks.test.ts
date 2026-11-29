import { describe, it, expect } from 'vitest';
import { resolveFields } from '@/core/fields';

// Every `html` key is markup, wherever it sits: a declared field written into the poster footer's html is escaped
// and guarded by its slot, as in the html of a layer.

type Bag = Record<string, unknown>;

function footer(html: string, ticket: string) {
  const descriptor = {
    global: { fields: { ticket: { type: 'text' } }, poster: { footer: { html } } },
    sections: [{ name: 'a', type: 'color_background', options: { duration: 1, backgroundColor: '#000000' } }],
  };
  const resolved = resolveFields(descriptor, { ticket });
  const global = resolved.descriptor.global as Bag;

  return { html: ((global.poster as Bag).footer as Bag).html, codes: resolved.issues.map((issue) => issue.code) };
}

describe('a declared field in the poster footer html', () => {
  it('is escaped as text', () => {
    expect(footer('<p>{{ ticket }}</p>', '<b>PR</b> #1')).toEqual({
      html: '<p>&lt;b&gt;PR&lt;/b&gt; #1</p>',
      codes: [],
    });
  });

  it('is escaped as a whole string, never placed as markup', () => {
    expect(footer('{{ ticket }}', '<img src=x>')).toEqual({ html: '&lt;img src=x&gt;', codes: [] });
  });

  it('is refused where it could rewrite a style attribute', () => {
    expect(footer('<p style="color: {{ ticket }}">x</p>', 'red; display: none').codes).toEqual(['field_type_mismatch']);
  });
});
