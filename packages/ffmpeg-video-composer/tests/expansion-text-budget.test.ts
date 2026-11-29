import { describe, expect, it } from 'vitest';
import { expandPartialsSafe } from '@/core/partials';
import { expandSectionsSafe } from '@/core/expand-sections';
import { BUDGET_TEST_TIMEOUT, chargedBy, expectStoppedAtCeiling } from './fixtures/expansion-budget';

type Descriptor = Parameters<typeof expandPartialsSafe>[0];

const CODE = 'partial_expansion_too_large';

// The text every pass of one expansion writes (repeat, prefill, partials, merged scopes) shares one ceiling of
// 64 000 000 characters, and the literal a fill copies around a placeholder counts, not only what it writes.
describe('expansion text budget', () => {
  it(
    'charges the literal each fill copies around a placeholder',
    () => {
      // A 64 KB literal next to one placeholder, brought in 16 times per level over three levels: 268M characters.
      const partials: Array<Record<string, unknown>> = [
        { id: 'L0', variables: { v: 'x' }, sections: [{ name: 's', html: 'y'.repeat(65_536) + '{{ v }}' }] },
      ];

      for (let level = 1; level <= 3; level++) {
        const sections = Array.from({ length: 16 }, () => ({ type: 'partial', ref: `L${level - 1}`, variables: {} }));

        partials.push({ id: `L${level}`, sections });
      }

      const started = Date.now();
      let result = expandPartialsSafe({ sections: [] });
      const budget = chargedBy(() => {
        result = expandPartialsSafe({ partials, sections: [{ type: 'partial', ref: 'L3' }] } as Descriptor);
      });

      expect(!result.ok && result.error.code).toBe(CODE);
      // Refused about a quarter of the way through the 268M, within one copy of the literal past the ceiling.
      expectStoppedAtCeiling(budget, 65_536 + 8, started);
    },
    BUDGET_TEST_TIMEOUT
  );

  it(
    'refuses a nested repeat, 64 rows of 64 tags, over a section with a large literal',
    () => {
      const fields = {
        rows: {
          type: 'list',
          maxItems: 64,
          items: { type: 'object', properties: { tags: { type: 'list', maxItems: 64, items: { type: 'text' } } } },
        },
      };
      const section = {
        name: 's',
        type: 'color_background',
        options: { duration: 1 },
        repeat: { over: 'item.tags', as: 't' },
        html: 'y'.repeat(65_536) + '{{ t }}',
      };
      const template = {
        global: { fields },
        sections: [{ type: 'partial', repeat: { over: 'rows' }, sections: [section] }],
      };
      const rows = Array.from({ length: 64 }, () => ({ tags: Array.from({ length: 64 }, (_, at) => `a${at}`) }));
      const started = Date.now();
      let result = expandSectionsSafe({}, {});
      const budget = chargedBy(() => {
        result = expandSectionsSafe(template, { rows });
      });

      expect(!result.ok && result.error.code).toBe(CODE);
      expectStoppedAtCeiling(budget, 65_536 + 8, started);
    },
    BUDGET_TEST_TIMEOUT
  );

  it(
    'refuses 256 placeholders that each write a 1 MB scope default',
    () => {
      const template = {
        global: { scopes: { brand: { defaults: { big: 'x'.repeat(1 << 20) } } } },
        sections: [
          {
            name: 's',
            type: 'color_background',
            options: { duration: 1 },
            text: Array.from({ length: 256 }, () => 'a{{ brand.big }}'),
          },
        ],
      };
      const started = Date.now();
      let result = expandSectionsSafe({}, {});
      const budget = chargedBy(() => {
        result = expandSectionsSafe(template, {});
      });

      expect(!result.ok && result.error.code).toBe(CODE);
      expectStoppedAtCeiling(budget, (1 << 20) + 8, started);
    },
    BUDGET_TEST_TIMEOUT
  );

  it('shares one budget between the partials and the merged scopes of a template', () => {
    // 33M characters from a partial and 33M from a scope: each under the ceiling, together over it.
    const template = {
      global: { scopes: { brand: { defaults: { big: 'x'.repeat(1_000_000) } } } },
      sections: [
        { name: 's', type: 'color_background', options: { duration: 1 }, text: Array(33).fill('a{{ brand.big }}') },
        {
          type: 'partial',
          variables: { t: 'x'.repeat(1_000_000) },
          sections: [
            { name: 'p', type: 'color_background', options: { duration: 1 }, text: Array(33).fill('b{{ t }}') },
          ],
        },
      ],
    };
    const result = expandSectionsSafe(template, {});

    expect(!result.ok && result.error.code).toBe(CODE);
  });

  it('still expands a large template that stays under the ceiling', () => {
    const template = {
      global: { scopes: { brand: { defaults: { big: 'x'.repeat(100_000) } } } },
      sections: [
        { name: 's', type: 'color_background', options: { duration: 1 }, text: Array(100).fill('a{{ brand.big }}') },
      ],
    };
    const result = expandSectionsSafe(template, {});

    expect(result.ok).toBe(true);
  });
});
