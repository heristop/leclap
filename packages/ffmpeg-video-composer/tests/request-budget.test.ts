import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { expandForBuild } from '@/director/prepare-build';
import { expandSectionsSafe } from '@/core/expand-sections';
import { TemplateValidator } from '@/services/TemplateValidator';
import { labelFit } from '@/services/geometry/label-fit';
import type AbstractLogger from '@/platform/logging/AbstractLogger';
import type { TemplateDescriptor } from '@/core/types';

const logger = { warn: vi.fn(), info: vi.fn() } as unknown as AbstractLogger;
const CODE = 'partial_expansion_too_large';

// No placeholder is written: shared refs (16 per level, 3 levels) fan one section holding 4 000 plain numbers,
// and a fill pass rebuilds all 16 million of them.
function plainFan(global: Record<string, unknown>): TemplateDescriptor {
  const card = {
    name: 's',
    type: 'color_background',
    options: { duration: 1 },
    pad: Array.from({ length: 4000 }, () => 0),
  };
  const partials: Array<Record<string, unknown>> = [{ id: 'L0', sections: [card] }];

  for (let level = 1; level <= 3; level++) {
    partials.push({
      id: `L${level}`,
      sections: Array.from({ length: 16 }, () => ({ type: 'partial', ref: `L${level - 1}` })),
    });
  }

  return { global, partials, sections: [{ type: 'partial', ref: 'L3' }] } as unknown as TemplateDescriptor;
}

describe('the nodes a fill rebuilds are charged to the request budget', () => {
  it('refuses the field pass over a shared-ref fan', () => {
    const started = Date.now();
    const result = new TemplateValidator().validateTemplate(
      plainFan({ fields: { f: { type: 'text', default: 'x' } } }),
      {
        fields: {},
      }
    );

    expect(result.errors?.map((error) => error.code)).toContain(CODE);
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('refuses the merged-scope fill over the same fan', () => {
    const result = expandSectionsSafe(plainFan({ scopes: { brand: { defaults: { a: 'x' } } } }), {});

    expect(!result.ok && result.error.code).toBe(CODE);
  });

  it('refuses the project fill of a build over the same fan', () => {
    expect(() => expandForBuild(plainFan({}), logger, undefined, {}, { project: { a: 'x' } })).toThrow(
      new RegExp(CODE)
    );
  });
});

// A registry partial doing about 50M of repeat work (under the ceiling once) and trivial authored sections.
// Label-fit expands the template once per authored section: with one budget for the call it cannot do that
// work again and again.
function heavyRegistry(sections: number): TemplateDescriptor {
  const rows = Array.from({ length: 64 }, () => ({ tags: Array.from({ length: 64 }, (_, at) => `t${at}`) }));
  const fields = {
    rows: {
      type: 'list',
      maxItems: 64,
      default: rows,
      items: { type: 'object', properties: { tags: { type: 'list', maxItems: 64, items: { type: 'text' } } } },
    },
  };
  const repeated = {
    name: 'r',
    type: 'color_background',
    options: { duration: 1 },
    repeat: { over: 'item.tags', as: 't' },
    html: 'y'.repeat(12_000) + '{{ t }}',
  };
  const heavy = {
    id: 'heavy',
    description: 'comparison',
    sections: [{ type: 'partial', repeat: { over: 'rows' }, sections: [repeated] }],
  };
  const authored = Array.from({ length: sections }, (_, at) => ({
    name: `s${at}`,
    type: 'color_background',
    options: { duration: 1 },
  }));

  return { global: { fields }, partials: [heavy], sections: authored } as unknown as TemplateDescriptor;
}

describe('label-fit under one budget for the call', () => {
  it('refuses, in bounded time, a template whose sections each re-expand the registry', async () => {
    const started = Date.now();
    const fit = await labelFit(heavyRegistry(5), { loadFont: () => Promise.resolve(null) });

    expect(fit.errors.map((error) => error.code)).toContain(CODE);
    expect(Date.now() - started).toBeLessThan(20_000);
  });
});
