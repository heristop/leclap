import { describe, it, expect } from 'vitest';
import { expandSectionsSafe } from '@/core/expand-sections';

// A partial that escapes its values (escape: true) treats what its ref gives as copy. Handed on to a nested
// partial that does not escape, that copy keeps its guards: escaped in markup, refused where it could rewrite styles.

type Bag = Record<string, unknown>;

const section = (html: string): Bag => ({
  name: 'a',
  type: 'color_background',
  options: { duration: 1, backgroundColor: '#000000' },
  inputs: [{ name: 'h', type: 'html', html, width: 200, height: 40 }],
});

function rendered(innerHtml: string, given: string, name = 't'): { html: string } | { refused: string } {
  const result = expandSectionsSafe(
    {
      partials: [
        { id: 'inner', variables: { [name]: 'x' }, sections: [section(innerHtml)] },
        {
          id: 'outer',
          escape: true,
          variables: { c: 'red' },
          sections: [{ type: 'partial', ref: 'inner', variables: { [name]: '{{ c }}' } }],
        },
      ],
      sections: [{ type: 'partial', ref: 'outer', variables: { c: given } }],
    },
    {}
  );

  if (!result.ok) return { refused: result.error.code };

  return { html: ((((result.data as Bag).sections as Bag[])[0].inputs as Bag[])[0] as Bag).html as string };
}

describe('a value an escaping partial hands to a nested partial that does not escape', () => {
  it('is escaped once in the inner markup', () => {
    expect(rendered('<p>{{ t }}</p>', '<b>Tom & Jerry</b>')).toEqual({
      html: '<p>&lt;b&gt;Tom &amp; Jerry&lt;/b&gt;</p>',
    });
  });

  it('is escaped once whatever the name of the inner variable', () => {
    expect(rendered('<p>{{ html }}</p>', '<b>Tom & Jerry</b>', 'html')).toEqual({
      html: '<p>&lt;b&gt;Tom &amp; Jerry&lt;/b&gt;</p>',
    });
  });

  it('is refused where the inner partial writes it into a style attribute', () => {
    expect(rendered('<p style="color: {{ t }}">x</p>', 'red; background:url(x)')).toEqual({
      refused: 'partial_variable_unsafe',
    });
  });

  it('leaves the outer partial own defaults as template text', () => {
    const result = expandSectionsSafe(
      {
        partials: [
          { id: 'inner', variables: { t: 'x' }, sections: [section('<p>{{ t }}</p>')] },
          {
            id: 'outer',
            escape: true,
            variables: { c: '<b>bold</b>' },
            sections: [{ type: 'partial', ref: 'inner', variables: { t: '{{ c }}' } }],
          },
        ],
        sections: [{ type: 'partial', ref: 'outer' }],
      },
      {}
    );

    expect(result.ok && ((((result.data as Bag).sections as Bag[])[0].inputs as Bag[])[0] as Bag).html).toBe(
      '<p><b>bold</b></p>'
    );
  });
});
