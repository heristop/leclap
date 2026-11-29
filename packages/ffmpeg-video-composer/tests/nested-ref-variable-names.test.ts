import { describe, it, expect } from 'vitest';
import { expandPartialsSafe } from '@/core/partials';
import { withContentVariables } from '@/core/content-variables';

// Content handed on to a nested partial ref is guarded where the inner partial writes it, not where the name of
// the ref's variable suggests: a variable named `html` is not escaped twice, one named `css` is not refused as css.

type Bag = Record<string, unknown>;

function rendered(name: string, value: string, styled = true): Bag | string {
  const ref = withContentVariables(
    { type: 'partial', ref: 'outer', variables: { title: value } },
    new Map([['title', 'rows[0].title']])
  );
  const descriptor = {
    partials: [
      {
        id: 'outer',
        variables: { title: 'x' },
        sections: [{ type: 'partial', ref: 'inner', variables: { [name]: '{{ title }}' } }],
      },
      {
        id: 'inner',
        variables: { [name]: 'y' },
        sections: [
          {
            name: 's',
            inputs: [
              { type: 'html', html: `<p>{{ ${name} }}</p>`, ...(styled && { css: `.p { color: {{ ${name} }} }` }) },
            ],
          },
        ],
      },
    ],
    sections: [ref],
  };
  const result = expandPartialsSafe(descriptor as never);

  if (!result.ok) return result.error.code;

  return (((result.data as Bag).sections as Bag[])[0].inputs as Bag[])[0];
}

describe('content handed on through a nested ref variable', () => {
  for (const name of ['label', 'html', 'css']) {
    it(`a variable named "${name}" is escaped once in the inner markup`, () => {
      expect(rendered(name, 'Tom & Jerry')).toEqual({
        type: 'html',
        html: '<p>Tom &amp; Jerry</p>',
        css: '.p { color: Tom & Jerry }',
      });
    });

    it(`a variable named "${name}" takes any text where the inner partial writes it as markup`, () => {
      expect(rendered(name, 'a; b {c}', false)).toEqual({ type: 'html', html: '<p>a; b &#123;c&#125;</p>' });
    });

    it(`a variable named "${name}" is still refused where the inner partial writes it into css`, () => {
      expect(rendered(name, 'red; display: none')).toBe('partial_variable_unsafe');
    });
  }
});
