import { describe, expect, it } from 'vitest';
import { posterDescriptor, posterTime } from '@/core/poster/poster-plan';
import type { TemplateDescriptor } from '@/core/types';

function section(name: string, duration: number, extra: Record<string, unknown> = {}) {
  return { name, type: 'color_background', options: { duration, backgroundColor: '#000000' }, ...extra };
}

function comparison(hold: { at: number; for: number }) {
  return section('compare', 1, {
    layout: { type: 'comparison', panes: [{ source: '#112233' }, { source: '#223344' }], duration: 6, hold },
  });
}

describe('posterDescriptor', () => {
  it('expands the template with its fields so the moment is read from the video drawn', () => {
    const template = {
      global: { fps: 30, fields: { hold: { type: 'number', default: 2 } } },
      sections: [comparison({ at: 2, for: 2 })],
    } as unknown as TemplateDescriptor;

    const drawn = posterDescriptor(template, { fields: { hold: 3 } });

    expect(drawn.sections?.at(0)?.name).toBe('compare');
    expect(posterTime(drawn)).toBeCloseTo(3, 5);
  });

  it('resolves the requested format, else the base composition', () => {
    const template = {
      global: { fps: 30, orientation: 'landscape' },
      sections: [section('a', 2)],
      formats: { portrait: { global: { fps: 25 } } },
    } as unknown as TemplateDescriptor;

    const base = posterDescriptor(template, {});
    const portrait = posterDescriptor(template, { format: 'portrait' });

    expect(base.sections?.at(0)?.name).toBe('a');
    expect(base.global).toMatchObject({ fps: 30, orientation: 'landscape' });
    expect(portrait.global).toMatchObject({ fps: 25, orientation: 'portrait' });
  });

  it('keeps a template without fields as authored', () => {
    const template = { global: { fps: 30 }, sections: [section('a', 4)] } as unknown as TemplateDescriptor;
    const drawn = posterDescriptor(template, { fields: undefined });

    expect(drawn.sections?.length).toBe(1);
    expect(posterTime(drawn)).toBeCloseTo(2, 5);
  });
});
