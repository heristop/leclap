import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { expandForBuild } from '@/director/prepare-build';
import { TemplateValidator } from '@/services/TemplateValidator';
import type AbstractLogger from '@/platform/logging/AbstractLogger';
import type { TemplateDescriptor } from '@/core/types';

// A comparison layout whose slots a declared field or the project fills is read by the schema only once they are
// filled: the derived duration, the hold cues and the anchors are worked out again after those fills, so the
// build and the validator time it as it renders.

const logger = { warn: vi.fn(), info: vi.fn(), debug: vi.fn(), error: vi.fn() } as unknown as AbstractLogger;

type Section = { options: Record<string, unknown>; cues?: Record<string, number>; inputs?: any[] };

function template(layout: Record<string, unknown>, extra: Record<string, unknown> = {}): TemplateDescriptor {
  return {
    global: {
      fields: [
        { name: 'seconds', type: 'number', default: 4 },
        { name: 'labelSize', type: 'number', default: 24 },
      ],
    },
    sections: [
      {
        name: 'cmp',
        type: 'color_background',
        options: { backgroundColor: '#000000' },
        layout: {
          type: 'comparison',
          duration: 4,
          hold: { at: 1, for: 1 },
          panes: [{ source: 'before.mp4' }, { source: 'after.mp4' }],
          ...layout,
        },
        ...extra,
      },
    ],
  } as unknown as TemplateDescriptor;
}

const anchoredTitle = {
  inputs: [
    {
      name: 'title',
      type: 'html',
      width: 100,
      height: 40,
      html: '<p>x</p>',
      options: { anchor: { pane: 1, edge: 'above' } },
    },
  ],
};

function first(descriptor: unknown): Section {
  return (descriptor as { sections: Section[] }).sections[0];
}

describe('comparison timing after the field and project fills', () => {
  it('derives the duration and the hold cues of a duration a field gives, in the build', () => {
    const built = first(expandForBuild(template({ duration: '{{ seconds }}' }), logger, undefined, { seconds: 4 }));

    expect(built.options.duration).toBe(5);
    expect(built.cues).toEqual({ hold: 1, 'hold-end': 2 });
  });

  it('derives the duration of a duration the project gives, in the build', () => {
    const built = first(
      expandForBuild(
        template({ duration: '{{ project.seconds }}' }),
        logger,
        undefined,
        {},
        { project: { seconds: 3 } }
      )
    );

    expect(built.options.duration).toBe(4);
  });

  it('places an anchored layer of a section whose labels a field sizes, in the build', () => {
    const built = first(
      expandForBuild(
        template({ orientation: 'landscape', labels: { size: '{{ labelSize }}' } }, anchoredTitle),
        logger,
        undefined,
        {
          labelSize: 24,
        }
      )
    );

    expect(built.inputs?.[0].options).not.toHaveProperty('anchor');
    expect(built.inputs?.[0].options.position).toMatch(/^\d+:\d+$/);
  });

  it('validates for the render with the duration and cues the build draws', () => {
    const result = new TemplateValidator().validateForRender(template({ duration: '{{ seconds }}' }), {
      fields: { seconds: 4 },
    });

    expect(result.success).toBe(true);
    expect(first(result.data).options.duration).toBe(5);
    expect(first(result.data).cues).toEqual({ hold: 1, 'hold-end': 2 });
  });

  it('accepts a cue:hold graphic on a section whose duration a field gives', () => {
    const graphics = [
      { type: 'frame', at: 'cue:hold', until: 'cue:hold-end', target: 'pane:0', frame: [0, 0, 10, 10] },
    ];
    const result = new TemplateValidator().validateForRender(template({ duration: '{{ seconds }}' }, { graphics }), {
      fields: { seconds: 4 },
    });

    expect(result.errors ?? []).toEqual([]);
  });

  it('reports the comparison findings of a filled layout', () => {
    const result = new TemplateValidator().validateForRender(
      template({ duration: '{{ seconds }}', orientation: 'portrait', geometry: { top: 700 } }),
      { fields: { seconds: 4 } }
    );

    expect((result.warnings ?? []).map((w) => w.code)).toContain('comparison_pane_off_frame');
  });

  it('reports the comparison findings of a layout only the project fills, as the build logs them', () => {
    const descriptor = template({ duration: '{{ project.seconds }}', orientation: 'portrait', geometry: { top: 700 } });
    const { fields: _fields, ...global } = descriptor.global as Record<string, unknown>;
    const result = new TemplateValidator().validateTemplate({ ...descriptor, global } as unknown, {
      project: { seconds: 4 },
    });

    expect((result.warnings ?? []).map((w) => w.code)).toContain('comparison_pane_off_frame');
  });
});

describe('comparison anchors the schema refuses', () => {
  function anchoredTo(anchor: unknown): TemplateDescriptor {
    const input = { ...anchoredTitle.inputs[0], options: { anchor } };

    return template({}, { inputs: [input] });
  }

  it.each([
    [{ pane: 2, edge: 'above' }],
    [{ pane: 0, edge: 'abvoe' }],
    [{ pane: 0, edge: 'above', gap: -900 }],
    [{ pane: 1, edge: 'below', gap: 'x' }],
  ])('leaves %j to the schema: refused at the anchor, never a crash or a silent place', (anchor) => {
    const result = new TemplateValidator().validateTemplate(anchoredTo(anchor));

    expect(result.success).toBe(false);
    expect((result.errors ?? []).some((error) => /inputs(\[0\]|\.0)\.options\.anchor/.test(error.path))).toBe(true);
  });

  it('places an anchor whose gap a field gives once the field is filled', () => {
    const descriptor = anchoredTo({ pane: 0, edge: 'below', gap: '{{ labelSize }}' });
    const built = first(expandForBuild(descriptor, logger, undefined, { labelSize: 24 }));

    expect(built.inputs?.[0].options.position).toMatch(/^\d+:\d+$/);
  });
});
