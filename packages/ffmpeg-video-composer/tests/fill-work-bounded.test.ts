import { describe, it, expect, vi, beforeEach } from 'vitest';
import { expandSectionsSafe } from '@/core/expand-sections';
import { resolveFields } from '@/core/fields';
import { inNewRequestBudget } from '@/core/request-budget';
import { slotReadCost } from '@/core/html/html-slots';
import { parseHtml } from '@/core/html/html-parse';
import type * as Slots from '@/core/html/html-slots';

// The work a fill does before the budget can refuse it is bounded by what was authored: the markup of a layer is
// read once per text, not once per placeholder, and only when a placeholder it owns needs its slot; a ref with no
// variables does not walk its partial's sections again for a gate at every copy. Counted, not timed.

const scanned = vi.hoisted(() => ({ calls: 0, chars: 0, steps: 0 }));

vi.mock('@/core/html/html-slots', async (original) => {
  const real = await original<typeof Slots>();

  return {
    ...real,
    htmlSlots: (source: string) => {
      scanned.calls += 1;
      scanned.chars += source.length;
      scanned.steps += real.slotReadCost(source);

      return real.htmlSlots(source);
    },
  };
});

type Bag = Record<string, unknown>;

const PLACEHOLDERS = 400;
const markup = (placeholder: string) => `<p class="t" style="color: red">${placeholder}</p>`.repeat(PLACEHOLDERS);
const section = (html: string): Bag => ({
  name: 'a',
  type: 'color_background',
  options: { duration: 1, backgroundColor: '#000000' },
  inputs: [{ name: 'h', type: 'html', html, width: 200, height: 40 }],
});

function expanded(template: Bag, values: Bag): void {
  const result = inNewRequestBudget(() => expandSectionsSafe(template, values));

  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
}

// Each content source fills a text of PLACEHOLDERS placeholders it owns; the length of that text.
const SOURCES: Record<string, () => number> = {
  scope: () => {
    const html = markup('{{ s.c }}');

    expanded({ global: { scopes: { s: { defaults: { c: 'red' } } } }, sections: [section(html)] }, { c: 'blue' });

    return html.length;
  },
  field: () => {
    const html = markup('{{ c }}');

    resolveFields({ global: { fields: { c: { type: 'text' } } }, sections: [section(html)] }, { c: 'blue' });

    return html.length;
  },
  repeat: () => {
    const html = markup('{{ item.c }}');
    const rows = { type: 'list', items: { type: 'object', properties: { c: { type: 'text' } } } };

    expanded(
      { global: { fields: { rows } }, sections: [{ ...section(html), repeat: { over: 'rows' } }] },
      { rows: [{ c: 'blue' }] }
    );

    return html.length;
  },
  'escaping partial': () => {
    const html = markup('{{ c }}');

    expanded(
      {
        partials: [{ id: 'p', escape: true, variables: { c: 'red' }, sections: [section(html)] }],
        sections: [{ type: 'partial', ref: 'p', variables: { c: 'blue' } }],
      },
      {}
    );

    return html.length;
  },
};

beforeEach(() => {
  scanned.calls = 0;
  scanned.chars = 0;
  scanned.steps = 0;
});

describe('the markup of a layer is read once per text, not once per placeholder', () => {
  for (const [source, fill] of Object.entries(SOURCES)) {
    it(`${source}: ${PLACEHOLDERS} placeholders in one text read it at most twice`, () => {
      const length = fill();

      expect(scanned.calls).toBeGreaterThan(0);
      expect(scanned.chars).toBeLessThanOrEqual(2 * length);
    });
  }

  it('a text whose placeholders no fill owns is never read for slots', () => {
    const html = markup('{{ zz }}');

    expanded({ global: { scopes: { s: { defaults: { c: 'red' } } } }, sections: [section(html)] }, {});
    expanded(
      {
        partials: [{ id: 'p', escape: true, variables: { c: 'red' }, sections: [section(html)] }],
        sections: [{ type: 'partial', ref: 'p', variables: { c: 'blue' } }],
      },
      {}
    );

    expect(scanned.calls).toBe(0);
  });
});

describe('a ref with no variables does not walk its partial again at every copy', () => {
  it('walks the shared sections of a fan of refs a bounded number of times', { timeout: 20_000 }, () => {
    let walks = 0;
    const leaf = new Proxy(
      { name: 's', type: 'color_background', options: { duration: 1, backgroundColor: '#000000' } },
      {
        ownKeys(target) {
          walks += 1;

          return Reflect.ownKeys(target);
        },
      }
    );
    const partials: Bag[] = [{ id: 'L0', sections: [leaf] }];
    const LEVELS = 3;
    const FAN = 10;

    for (let level = 1; level <= LEVELS; level += 1) {
      partials.push({
        id: `L${level}`,
        sections: Array.from({ length: FAN }, () => ({ type: 'partial', ref: `L${level - 1}` })),
      });
    }

    expanded({ partials, sections: [{ type: 'partial', ref: `L${LEVELS}` }] }, {});

    expect(walks).toBeLessThan(FAN ** LEVELS / 10);
  });
});

describe('the slot reader works in linear time', () => {
  // A whitespace run inside a tag that no attribute matches: every position of it fails the same way.
  const soup = `<div${' '.repeat(19_000)}= >{{ c }}</div>`;

  it('reads a whitespace run inside a tag once', () => {
    expect(slotReadCost(soup)).toBeLessThanOrEqual(4 * soup.length);
  });

  it('reads it once per copy of a partial, however many refs', { timeout: 20_000 }, () => {
    const refs = 20;

    expanded(
      {
        partials: [{ id: 'p', escape: true, variables: { c: 'red' }, sections: [section(soup)] }],
        sections: Array.from({ length: refs }, () => ({ type: 'partial', ref: 'p', variables: { c: 'hi' } })),
      },
      {}
    );

    expect(scanned.steps).toBeLessThanOrEqual(4 * refs * soup.length);
  });

  it('parses the same soup as one div holding the text', { timeout: 20_000 }, () => {
    expect(parseHtml(soup)).toEqual([
      { kind: 'element', tag: 'div', attrs: {}, children: [{ kind: 'text', text: '{{ c }}' }] },
    ]);
  });
});
