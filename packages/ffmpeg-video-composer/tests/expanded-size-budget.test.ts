import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { expandForBuild } from '@/director/prepare-build';
import { expandPartialsSafe } from '@/core/partials';
import { inNewRequestBudget } from '@/core/request-budget';
import { TemplateValidator } from '@/services/TemplateValidator';
import type AbstractLogger from '@/platform/logging/AbstractLogger';
import type { TemplateDescriptor } from '@/core/types';

const logger = { warn: vi.fn(), info: vi.fn() } as unknown as AbstractLogger;
const CODE = 'partial_expansion_too_large';

// No fill runs (no fields, scopes or variables): shared refs (16 per level, 3 levels) splice one section 4 096 times,
// and every later pass (schema, rules, advisories, compile) walks each copy of its filters.
function filterFan(entries: number, entry: unknown): TemplateDescriptor {
  const card = {
    name: 's',
    type: 'color_background',
    options: { duration: 1 },
    filters: Array.from({ length: entries }, () => entry),
  };
  const partials: Array<Record<string, unknown>> = [{ id: 'L0', sections: [card] }];

  for (let level = 1; level <= 3; level++) {
    partials.push({
      id: `L${level}`,
      sections: Array.from({ length: 16 }, () => ({ type: 'partial', ref: `L${level - 1}` })),
    });
  }

  return { global: {}, partials, sections: [{ type: 'partial', ref: 'L3' }] } as unknown as TemplateDescriptor;
}

describe('the expanded size is charged as the refs splice their sections', () => {
  it('refuses a fan of valid filters before validation walks it', () => {
    const started = Date.now();
    const result = inNewRequestBudget(() =>
      new TemplateValidator().validateTemplate(filterFan(250, { type: 'hflip' }))
    );

    expect(result.errors?.map((error) => error.code)).toEqual([CODE]);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('refuses a fan of invalid filters before the schema builds an issue for each', () => {
    const started = Date.now();
    const result = inNewRequestBudget(() => new TemplateValidator().validateTemplate(filterFan(600, 0)));

    expect(result.errors?.map((error) => error.code)).toEqual([CODE]);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('refuses it in a build', () => {
    expect(() => expandForBuild(filterFan(250, { type: 'hflip' }), logger)).toThrow(new RegExp(CODE));
  });

  it('still expands a small fan', () => {
    const result = expandPartialsSafe(filterFan(2, { type: 'hflip' }));

    expect(result.ok && (result.data as { sections: unknown[] }).sections).toHaveLength(4096);
  });
});

describe('the typed-value budget is per expansion', () => {
  // A typed list of 2^13 values: about 16 000 typed values per expansion, under the 200 000 of one expansion.
  const doubling = (): TemplateDescriptor => {
    const variables = Object.fromEntries(
      Array.from({ length: 14 }, (_, index) => [
        `w${index}`,
        index === 13 ? ['x'] : [`{{ w${index + 1} }}`, `{{ w${index + 1} }}`],
      ])
    );

    return {
      partials: [{ id: 'p', variables, sections: [{ name: 's', list: '{{ w0 }}' }] }],
      sections: [{ type: 'partial', ref: 'p' }],
    } as unknown as TemplateDescriptor;
  };

  it('lets one request expand many templates, each under its own typed budget', () => {
    const results = inNewRequestBudget(() => Array.from({ length: 20 }, () => expandPartialsSafe(doubling())));

    expect(results.every((result) => result.ok)).toBe(true);
  });
});
