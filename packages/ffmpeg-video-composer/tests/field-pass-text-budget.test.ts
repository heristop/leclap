import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { expandForBuild } from '@/director/prepare-build';
import { expandPartialsSafe } from '@/core/partials';
import { expandSectionsSafe } from '@/core/expand-sections';
import { resolveFields } from '@/core/fields';
import { TemplateValidator } from '@/services/TemplateValidator';
import type AbstractLogger from '@/platform/logging/AbstractLogger';
import type { TemplateDescriptor } from '@/core/types';
import { BUDGET_TEST_TIMEOUT, chargedBy, expectStoppedAtCeiling } from './fixtures/expansion-budget';

const logger = { warn: vi.fn(), info: vi.fn() } as unknown as AbstractLogger;
const CODE = 'partial_expansion_too_large';

// 64 placeholders of a field, brought in by shared refs (16 per level, 3 levels: 4 096 sections). The refs copy
// nothing, so the expansion stays small; the field pass then writes 262 144 copies of the value: 67M characters for
// 256 (the review's 16 KB default reached 4 GB).
function fieldFan(value = 'z'.repeat(256)): TemplateDescriptor {
  const card = {
    name: 's',
    type: 'color_background',
    options: { duration: 1 },
    text: Array.from({ length: 64 }, () => 'a{{ f }}'),
  };
  const partials: Array<Record<string, unknown>> = [{ id: 'L0', sections: [card] }];

  for (let level = 1; level <= 3; level++) {
    partials.push({
      id: `L${level}`,
      sections: Array.from({ length: 16 }, () => ({ type: 'partial', ref: `L${level - 1}` })),
    });
  }

  return {
    global: { fields: { f: { type: 'text', default: value } } },
    partials,
    sections: [{ type: 'partial', ref: 'L3' }],
  } as unknown as TemplateDescriptor;
}

describe('the field pass under the expansion text budget', () => {
  it(
    'refuses the field pass that would multiply a value through shared refs, when validating',
    () => {
      const started = Date.now();
      let result = new TemplateValidator().validateTemplate({ sections: [] });
      const budget = chargedBy(() => {
        result = new TemplateValidator().validateTemplate(fieldFan(), { fields: {} });
      });

      expect(result.success).toBe(false);
      expect(result.errors?.map((error) => error.code)).toContain(CODE);
      expectStoppedAtCeiling(budget, 1024, started);
    },
    BUDGET_TEST_TIMEOUT
  );

  it('refuses it when validating without values too', () => {
    const result = new TemplateValidator().validateTemplate(fieldFan());

    expect(result.errors?.map((error) => error.code)).toContain(CODE);
  });

  it(
    'refuses it in a build, before any section renders',
    () => {
      const started = Date.now();
      const budget = chargedBy(() => {
        expect(() => expandForBuild(fieldFan(), logger, undefined, {})).toThrow(new RegExp(CODE));
      });

      expectStoppedAtCeiling(budget, 1024, started);
    },
    BUDGET_TEST_TIMEOUT
  );

  it('reports it from resolveFields as an issue instead of building the text', () => {
    const expanded = expandSectionsSafe(fieldFan(), {});

    if (!expanded.ok) throw new Error('expected the expansion to pass');

    const resolved = resolveFields(expanded.data, {});

    expect(resolved.issues.map((issue) => issue.code)).toContain(CODE);
  });

  it('refuses the project fill of a build the same way', () => {
    const template = fieldFan('short');
    const [first] = (template as unknown as { partials: Array<{ sections: Array<{ text: string[] }> }> }).partials;
    const [card] = first.sections;

    card.text = card.text.map(() => 'a{{ project.big }}');
    delete (template.global as { fields?: unknown }).fields;

    expect(() => expandForBuild(template, logger, undefined, {}, { project: { big: 'z'.repeat(256) } })).toThrow(
      new RegExp(CODE)
    );
  });

  it('still fills a field into a template that stays under the ceiling', () => {
    const built = expandForBuild(fieldFan('Ada'), logger, undefined, {});

    expect(built.sections).toHaveLength(4096);
  });
});

describe('expansion refusals in a bare build', () => {
  it('refuses a template whose partials expand past the ceiling instead of rendering the raw clone', () => {
    let ref: Record<string, unknown> = {
      type: 'partial',
      variables: { t6: '{{ t5 }}'.repeat(16) },
      sections: [{ name: 's', type: 'color_background', options: { duration: 1 }, t: '{{ t6 }}' }],
    };

    for (let level = 5; level >= 1; level--) {
      ref = { type: 'partial', variables: { [`t${level}`]: `{{ t${level - 1} }}`.repeat(16) }, sections: [ref] };
    }

    const template = {
      sections: [{ type: 'partial', variables: { t0: 'xxxx' }, sections: [ref] }],
    } as unknown as TemplateDescriptor;

    expect(() => expandForBuild(template, logger)).toThrow(new RegExp(CODE));
  });
});

describe('expandPartialsSafe on a template whose partials are null', () => {
  it('expands its inline refs as before', () => {
    const result = expandPartialsSafe({ partials: null, sections: [{ type: 'partial', sections: [{ name: 's' }] }] });

    expect(result.ok && (result.data as { sections: unknown[] }).sections).toEqual([{ name: 's' }]);
  });
});

// The same fan with every placeholder a whole string: a list of objects is placed as it is, 262 144 times. The
// strings it holds total 4 KB, so the descriptor it serialises to holds a billion characters.
function placedFan(placeholder: string, global: Record<string, unknown>): TemplateDescriptor {
  const template = fieldFan();
  const [first] = (template as unknown as { partials: Array<{ sections: Array<{ text: string[] }> }> }).partials;
  const [card] = first.sections;

  card.text = card.text.map(() => placeholder);
  (template as { global: unknown }).global = global;

  return template;
}

const rows = Array.from({ length: 16 }, () => ({ label: 'x'.repeat(256) }));
const rowsField = {
  type: 'list',
  items: { type: 'object', properties: { label: { type: 'text' } } },
  default: rows,
};

describe('structured values placed whole under the expansion text budget', () => {
  it(
    'refuses a list-of-objects field placed whole into thousands of placeholders',
    () => {
      const template = placedFan('{{ rows }}', { fields: { rows: rowsField } });
      const started = Date.now();
      let result = new TemplateValidator().validateTemplate({ sections: [] });
      const budget = chargedBy(() => {
        result = new TemplateValidator().validateTemplate(template, { fields: {} });
      });

      expect(result.errors?.map((error) => error.code)).toContain(CODE);
      expectStoppedAtCeiling(budget, 4096, started);
      expect(() => expandForBuild(template, logger, undefined, {})).toThrow(new RegExp(CODE));
    },
    BUDGET_TEST_TIMEOUT
  );

  it('refuses a merged-scope list placed whole the same way', () => {
    const template = placedFan('{{ brand.rows }}', { scopes: { brand: { defaults: { rows } } } });
    const result = expandSectionsSafe(template, {});

    expect(!result.ok && result.error.code).toBe(CODE);
  });

  it('refuses a project list placed whole in a build', () => {
    const template = placedFan('{{ project.rows }}', {});

    expect(() => expandForBuild(template, logger, undefined, {}, { project: { rows } })).toThrow(new RegExp(CODE));
  });
});

// Values with no text: 256 placeholders per card (1 048 576 places) of a list of 64 numbers or of 64 empty lists.
function bareFan(placeholder: string, global: Record<string, unknown>): TemplateDescriptor {
  const template = placedFan(placeholder, global);
  const [first] = (template as unknown as { partials: Array<{ sections: Array<{ text: string[] }> }> }).partials;

  first.sections[0].text = Array.from({ length: 256 }, () => placeholder);

  return template;
}

describe('values with no text placed whole under the expansion text budget', () => {
  it(
    'charges every number of a list field placed whole',
    () => {
      const nums = {
        type: 'list',
        maxItems: 64,
        items: { type: 'number' },
        default: Array.from({ length: 64 }, () => 0),
      };
      const started = Date.now();
      let result = new TemplateValidator().validateTemplate({ sections: [] });
      const budget = chargedBy(() => {
        result = new TemplateValidator().validateTemplate(bareFan('{{ nums }}', { fields: { nums } }), { fields: {} });
      });

      expect(result.errors?.map((error) => error.code)).toContain(CODE);
      expectStoppedAtCeiling(budget, 1024, started);
    },
    BUDGET_TEST_TIMEOUT
  );

  it(
    'charges every empty container of a scope value placed whole',
    () => {
      const empties = Array.from({ length: 64 }, () => []);
      const started = Date.now();
      let result = expandSectionsSafe({}, {});
      const budget = chargedBy(() => {
        result = expandSectionsSafe(
          bareFan('{{ brand.empties }}', { scopes: { brand: { defaults: { empties } } } }),
          {}
        );
      });

      expect(!result.ok && result.error.code).toBe(CODE);
      expectStoppedAtCeiling(budget, 1024, started);
    },
    BUDGET_TEST_TIMEOUT
  );
});
