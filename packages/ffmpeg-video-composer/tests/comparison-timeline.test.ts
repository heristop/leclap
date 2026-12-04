import { readFileSync } from 'node:fs';
import { TemplateValidator } from '@/services/TemplateValidator';
import { describe, expect, it } from 'vitest';
import {
  applyComparisonDurations,
  comparisonHoldSpan,
  comparisonTimeline,
  comparisonWipe,
  WIPE_SECONDS,
} from '@/core/layout/comparison-timeline';
import { comparisonRects } from '@/core/layout/comparison-geometry';
import { expandSectionsSafe } from '@/core/expand-sections';
import { validateLayouts } from '@/services/layout-validation';
import type { TemplateDescriptor } from '@/schemas/template.schemas';
import type { ComparisonLayout } from '@/schemas/layout.schemas';

function layout(extra: Partial<ComparisonLayout> = {}): ComparisonLayout {
  return {
    type: 'comparison',
    panes: [{ source: 'before.webm' }, { source: 'after.webm' }],
    duration: 6,
    ...extra,
  };
}

function descriptor(duration?: number, extra: Partial<ComparisonLayout> = {}, global?: { fps: number }) {
  return {
    ...(global && { global }),
    sections: [
      {
        name: 'cmp',
        type: 'color_background',
        options: { backgroundColor: '#000000', ...(duration !== undefined && { duration }) },
        layout: layout({ hold: { at: 4.2, for: 1.5 }, ...extra }),
      },
    ],
  };
}

function durationOf(data: unknown): number {
  return (data as ReturnType<typeof descriptor>).sections[0].options.duration as number;
}

describe('comparisonTimeline', () => {
  it('adds the hold to the pane timeline', () => {
    expect(comparisonTimeline(layout({ hold: { at: 4.2, for: 1.5 } }), 30)).toMatchObject({
      overview: 0,
      focus: 7.5,
      total: 7.5,
      holdStartFrame: 126,
      holdFrames: 45,
    });
  });

  it('stretches the beat by 1 / factor', () => {
    expect(
      comparisonTimeline(layout({ slowmo: { at: 3.6, span: 0.6, factor: 0.5 }, hold: { at: 4.2, for: 1.5 } }), 30)
    ).toMatchObject({ slowmoExtra: 0.6, total: 8.1 });
  });

  it('plays the overview pass first', () => {
    const timeline = comparisonTimeline(
      layout({
        slowmo: { at: 3.6, span: 0.6, factor: 0.5 },
        hold: { at: 4.2, for: 1.5 },
        focus: { rect: [0, 0, 10, 10], space: 'source', mode: 'overview-then-focus' },
      }),
      30
    );

    expect(timeline).toMatchObject({ overview: 6, focus: 8.1, total: 14.1 });
  });

  it('defaults the zoom window to the hold', () => {
    const timeline = comparisonTimeline(
      layout({ hold: { at: 4.2, for: 1.5 }, focus: { rect: [0, 0, 10, 10], space: 'source' } }),
      30
    );

    expect(timeline.zoom).toEqual({ at: 4.2, until: 5.7, ramp: 0.4 });
  });

  it('fills the pass with the zoom without a hold: full from one ramp in, out one ramp before the end', () => {
    const focus = { rect: [0, 0, 10, 10] as [number, number, number, number], space: 'source' as const };

    expect(comparisonTimeline(layout({ focus }), 30).zoom).toEqual({ at: 0.4, until: 5.6, ramp: 0.4 });
    expect(comparisonTimeline(layout({ focus: { ...focus, at: 1, ramp: 0.5 } }), 30).zoom).toEqual({
      at: 1,
      until: 5.5,
      ramp: 0.5,
    });
  });

  it('has no zoom without a focus', () => {
    expect(comparisonTimeline(layout({ hold: { at: 4.2, for: 1.5 } }), 30).zoom).toBeNull();
  });

  it('rounds the hold to whole frames at 25 fps and keeps the section frame-aligned', () => {
    const timeline = comparisonTimeline(layout({ hold: { at: 1.3, for: 1.5 } }), 25);

    expect(timeline).toMatchObject({ holdStartFrame: 33, holdFrames: 38 });
    expect(timeline.total * 25).toBeCloseTo(Math.round(timeline.total * 25), 6);
    expect(timeline.total).toBe(7.52);
  });
});

describe('applyComparisonDurations', () => {
  it('writes the derived duration on the section', () => {
    const { descriptor: out, findings } = applyComparisonDurations(descriptor(), 30);

    expect(durationOf(out)).toBe(7.5);
    expect(findings).toEqual([]);
  });

  it('keeps an authored duration that already matches, without a finding', () => {
    const { descriptor: out, findings } = applyComparisonDurations(descriptor(7.5), 30);

    expect(durationOf(out)).toBe(7.5);
    expect(findings).toEqual([]);
  });

  it('reports an authored duration that differs, and overwrites it', () => {
    const { descriptor: out, findings } = applyComparisonDurations(descriptor(5), 30);

    expect(durationOf(out)).toBe(7.5);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ code: 'comparison_duration_conflict', path: 'sections[0].options.duration' });
  });

  it('names the start and the end of the hold as the cues "hold" and "hold-end", in section time', () => {
    const cues = (extra: Partial<ComparisonLayout>) =>
      (applyComparisonDurations(descriptor(undefined, extra), 30).descriptor.sections[0] as { cues?: unknown }).cues;
    const focus = { rect: [0, 0, 100, 100] as [number, number, number, number] };

    expect(cues({})).toEqual({ hold: 4.2, 'hold-end': 5.7 });
    expect(cues({ focus })).toEqual({ hold: 4.2, 'hold-end': 5.7 });
    // The overview pass plays the whole 6 s capture first: the hold is on the focus pass after it.
    expect(cues({ focus: { ...focus, mode: 'overview-then-focus' } })).toEqual({ hold: 10.2, 'hold-end': 11.7 });
    expect(cues({ hold: undefined })).toBeUndefined();
  });

  it('names the end of a wipe\'s sweep "wipe-end", from the clamped sweep the lowering draws', () => {
    const cues = (extra: Partial<ComparisonLayout>) =>
      (applyComparisonDurations(descriptor(undefined, extra), 30).descriptor.sections[0] as { cues?: unknown }).cues;
    const end = (extra: Partial<ComparisonLayout>) => {
      const wipe = comparisonWipe(layout({ hold: { at: 4.2, for: 1.5 }, ...extra }), 30);

      return (wipe?.at ?? 0) + (wipe?.duration ?? 0);
    };

    expect(cues({ reveal: 'wipe', hold: { at: 4.2, for: 2.4 } })).toEqual({
      hold: 4.2,
      'hold-end': 6.6,
      'wipe-end': 5,
    });
    // 3 s asked on a 1.5 s hold: the sweep is clamped to half the hold, and so is the cue, inside the hold.
    expect(cues({ reveal: 'wipe', wipe: { duration: 3 } })).toMatchObject({ 'wipe-end': 4.95 });
    expect(end({ reveal: 'wipe', wipe: { duration: 3 } })).toBeCloseTo(4.95, 6);
    expect(cues({ reveal: 'wipe', hold: undefined })).toEqual({ 'wipe-end': 3.4 });
    expect(end({ reveal: 'wipe', hold: undefined })).toBeCloseTo(3.4, 6);
    expect(cues({})).not.toHaveProperty('wipe-end');
  });

  it('puts the hold cue on the frame the freeze starts on, not half a frame early', () => {
    const cues = (fps: number, extra: Partial<ComparisonLayout> = {}) =>
      (
        applyComparisonDurations(descriptor(undefined, { hold: { at: 1.3, for: 1.5 }, ...extra }), fps).descriptor
          .sections[0] as { cues?: unknown }
      ).cues;
    const focus = { rect: [0, 0, 100, 100] as [number, number, number, number], mode: 'overview-then-focus' as const };

    // 1.3 s at 25 fps is frame 32.5: the freeze starts on frame 33, at 1.32 s.
    expect(cues(25)).toEqual({ hold: 1.32, 'hold-end': 2.84 });
    expect(cues(25, { focus })).toEqual({ hold: 7.32, 'hold-end': 8.84 });
  });

  it('leaves a layout it cannot read to the schema: a partial file validated on its own reports, never throws', () => {
    const unfilled = {
      sections: [
        {
          name: 'cmp',
          type: 'color_background',
          options: { backgroundColor: '#000000' },
          layout: { type: 'comparison', duration: '{{ duration }}', hold: '{{ hold }}', panes: [] },
        },
      ],
    };

    expect(applyComparisonDurations(unfilled, 30).descriptor).toEqual(unfilled);

    const partial = JSON.parse(
      readFileSync(new URL('../../leclap-creative-kit/src/partials/evidence-comparison.json', import.meta.url), 'utf8')
    );
    const result = new TemplateValidator().validateTemplate(partial);

    expect(result.success).toBe(false);
    expect(result.errors?.length).toBeGreaterThan(0);
  });

  it('anchors an html layer above or below a pane: as wide as the pane, wherever the geometry puts it', () => {
    const row = {
      name: 'row',
      type: 'html',
      html: '<p>x</p>',
      width: 10,
      height: 36,
      options: { anchor: { pane: 1, edge: 'above', gap: 16 } },
    };
    const desc = {
      name: 'desc',
      type: 'html',
      html: '<p>x</p>',
      width: 10,
      height: 100,
      options: { anchor: { pane: 0, edge: 'below', gap: 11 } },
    };
    const placed = (geometry: Record<string, number>, global?: Record<string, unknown>) => {
      const source = descriptor(undefined, { orientation: 'landscape', geometry });
      const section = { ...source.sections[0], inputs: [row, desc] };
      const out = applyComparisonDurations({ ...(global && { global }), sections: [section] }, 30).descriptor;

      return (out.sections[0] as { inputs: Array<{ width: number; options: Record<string, unknown> }> }).inputs;
    };
    const [defaultRow, defaultDesc] = placed({});
    const [movedRow, movedDesc] = placed({ padding: 64, gap: 48, top: 200, bottom: 100 });

    expect(defaultRow).toMatchObject({ width: 592, options: { position: '656:100' } });
    expect(defaultDesc).toMatchObject({ width: 592, options: { position: '32:607' } });
    expect(defaultRow.options).not.toHaveProperty('anchor');
    // padding 64, gap 48: panes 552 wide at x 64 and 664; top 200, bottom 100: 420 tall.
    expect(movedRow).toMatchObject({ width: 552, options: { position: '664:148' } });
    expect(movedDesc).toMatchObject({ width: 552, options: { position: '64:631' } });
  });

  it('anchors an html layer to the right of a pane: the column between the pane and the next one', () => {
    const column = (pane: 0 | 1) => ({
      name: `column${pane}`,
      type: 'html',
      html: '<p>x</p>',
      width: 10,
      height: 600,
      options: { anchor: { pane, edge: 'right', gap: 32, offset: 24 } },
    });
    const source = descriptor(undefined, {
      orientation: 'portrait',
      geometry: { padding: 32, gap: 32, pane: [252, 546], columns: 'right' },
    });
    const section = { ...source.sections[0], inputs: [column(0), column(1)] };
    const out = applyComparisonDurations({ sections: [section] }, 30).descriptor;
    const inputs = (out.sections[0] as { inputs: Array<{ width: number; options: Record<string, unknown> }> }).inputs;

    expect(inputs[0]).toMatchObject({ width: 308, height: 522, options: { position: '316:100' } });
    expect(inputs[1]).toMatchObject({ width: 308, options: { position: '940:100' } });
    expect(inputs[0].options).not.toHaveProperty('anchor');
  });

  it('grows an html layer over a pane by the gap on every side', () => {
    const ring = {
      name: 'ring',
      type: 'html',
      html: '<p>x</p>',
      width: 10,
      height: 10,
      options: { anchor: { pane: 1, edge: 'over', gap: 2 } },
    };
    const source = descriptor(undefined, { orientation: 'portrait' });
    const out = applyComparisonDurations({ sections: [{ ...source.sections[0], inputs: [ring] }] }, 30).descriptor;
    const [placed] = (out.sections[0] as { inputs: Array<Record<string, unknown>> }).inputs;

    expect(placed).toMatchObject({ width: 292, height: 628, options: { position: '654:74' } });
  });

  it('grows the ring layer by the gap in output px at any frame size, as its own css draws the ring', () => {
    const ring = {
      name: 'ring',
      type: 'html',
      html: '<p>x</p>',
      width: 10,
      height: 10,
      options: { anchor: { pane: 0, edge: 'over', gap: 8 } },
    };
    const source = descriptor(undefined, { orientation: 'portrait' });
    const placed = (global?: Record<string, unknown>) => {
      const section = { ...source.sections[0], inputs: [ring] };
      const out = applyComparisonDurations({ ...(global && { global }), sections: [section] }, 30).descriptor;

      return (out.sections[0] as { inputs: Array<Record<string, unknown>> }).inputs[0];
    };
    const square = placed({ orientation: 'square' });
    const [pane] = comparisonRects(source.sections[0].layout, { w: 1080, h: 1080 }, 'portrait');

    // A 1080 square scales the geometry by 0.84375; the ring stays 8 px on every side, as its css padding says.
    expect(square).toMatchObject({
      width: pane.w + 16,
      height: pane.h + 16,
      options: { position: `${pane.x - 8}:${pane.y - 8}` },
    });
    expect(placed()).toMatchObject({ width: 288 + 16, height: 624 + 16 });
  });

  it('reports a column with no room, or too little, and keeps drawing it', () => {
    const column = {
      name: 'column',
      type: 'html',
      html: '<p>x</p>',
      width: 10,
      height: 600,
      options: { anchor: { pane: 0, edge: 'right', gap: 32 } },
    };
    const source = descriptor(undefined, {
      orientation: 'portrait',
      geometry: { padding: 64, gap: 150, columns: 'right' },
    });
    const result = applyComparisonDurations({ sections: [{ ...source.sections[0], inputs: [column] }] }, 30);

    expect(result.findings).toContainEqual(
      expect.objectContaining({ code: 'comparison_column_too_small', path: 'sections[0].inputs[0].options.anchor' })
    );
  });

  it('anchors html layers only: another input keeps its own place and is reported', () => {
    const image = {
      name: 'logo',
      type: 'image',
      url: 'logo.png',
      options: { position: '10:10', anchor: { pane: 0, edge: 'above' } },
    };
    const source = descriptor(undefined, { orientation: 'landscape' });
    const { descriptor: out, findings } = applyComparisonDurations(
      { sections: [{ ...source.sections[0], inputs: [image] }] },
      30
    );
    const [kept] = (out.sections[0] as { inputs: Array<Record<string, unknown>> }).inputs;

    expect(kept).toEqual({ ...image, options: { position: '10:10' } });
    expect(findings).toMatchObject([
      { code: 'comparison_anchor_not_html', path: 'sections[0].inputs[0].options.anchor' },
    ]);
  });

  it('refuses a fit pane that top and bottom leave no room for (floored at 2 px)', () => {
    const source = descriptor(undefined, {
      orientation: 'portrait',
      panes: [
        { source: 'before.webm', size: [360, 780] },
        { source: 'after.webm', size: [360, 780] },
      ],
      geometry: { pane: 'fit', top: 400, bottom: 400 },
    });
    const errors = validateLayouts(source as unknown as TemplateDescriptor);

    expect(errors.map((found) => found.code)).toContain('comparison_pane_collapsed');
  });

  it('warns when the geometry pushes a pane past the frame', () => {
    const codes = (extra: Partial<ComparisonLayout>) =>
      applyComparisonDurations(descriptor(undefined, extra), 30).findings.map((found) => `${found.code} ${found.path}`);

    expect(codes({ orientation: 'portrait' })).toEqual([]);
    expect(codes({ orientation: 'portrait', geometry: { top: 200 } })).toEqual([
      'comparison_pane_off_frame sections[0].layout.geometry',
    ]);
  });

  it('reports an anchor on a layer of a section with no comparison', () => {
    const lone = {
      sections: [
        {
          name: 'card',
          type: 'color_background',
          options: { backgroundColor: '#000000', duration: 2 },
          inputs: [
            {
              name: 'x',
              type: 'html',
              html: '<p>x</p>',
              width: 10,
              height: 10,
              options: { anchor: { pane: 0, edge: 'above' } },
            },
          ],
        },
      ],
    };

    expect(applyComparisonDurations(lone, 30).findings).toMatchObject([
      { code: 'comparison_anchor_unused', path: 'sections[0].inputs[0].options.anchor' },
    ]);
  });

  it('keeps each hold cue the section names itself, and names the other', () => {
    const authored = descriptor(undefined, { focus: { rect: [0, 0, 100, 100], mode: 'overview-then-focus' } });
    const cuesOf = (cues: Record<string, number>) => {
      (authored.sections[0] as { cues?: Record<string, number> }).cues = cues;

      return (applyComparisonDurations(authored, 30).descriptor.sections[0] as { cues?: unknown }).cues;
    };

    expect(cuesOf({ hold: 1, drop: 2 })).toEqual({ hold: 1, drop: 2, 'hold-end': 11.7 });
    expect(cuesOf({ 'hold-end': 3 })).toEqual({ hold: 10.2, 'hold-end': 3 });
  });

  it('leaves other sections alone', () => {
    const plain = { sections: [{ type: 'color_background', options: { duration: 2 } }] };

    expect(applyComparisonDurations(plain, 30).descriptor).toEqual(plain);
  });
});

describe('expandSectionsSafe comparison durations', () => {
  it('derives the duration for every expansion', () => {
    const out = expandSectionsSafe(descriptor());

    expect(out.ok && durationOf(out.data)).toBe(7.5);
  });

  it('takes the frame rate from the options, then global.fps, then 30', () => {
    const hold = { hold: { at: 1.3, for: 1.5 } };

    expect(durationOf((expandSectionsSafe(descriptor(undefined, hold), undefined, { fps: 25 }) as any).data)).toBe(
      7.52
    );
    expect(durationOf((expandSectionsSafe(descriptor(undefined, hold, { fps: 25 })) as any).data)).toBe(7.52);
    expect(durationOf((expandSectionsSafe(descriptor(undefined, hold)) as any).data)).toBe(7.5);
  });

  it('surfaces the conflict as an advisory', () => {
    const out = expandSectionsSafe(descriptor(5));

    expect(out.ok && out.warnings?.map((w) => w.code)).toEqual(['comparison_duration_conflict']);
  });
});

describe('comparison wipe timing', () => {
  it('comparisonWipe starts on the hold', () => {
    expect(WIPE_SECONDS).toBe(0.8);
    expect(comparisonWipe(layout({ reveal: 'wipe', hold: { at: 1.5, for: 2.4 } }), 30)).toEqual({
      at: 1.5,
      duration: 0.8,
    });
    expect(comparisonWipe(layout({ reveal: 'wipe', hold: { at: 1.5, for: 1 } }), 30)).toEqual({
      at: 1.5,
      duration: 0.5,
    });
  });

  it('comparisonWipe times the sweep without a hold and after the overview', () => {
    expect(comparisonWipe(layout({ reveal: 'wipe', duration: 4 }), 30)).toEqual({ at: 1.6, duration: 0.8 });
    expect(
      comparisonWipe(
        layout({
          reveal: 'wipe',
          duration: 4,
          hold: { at: 1.5, for: 2.4 },
          focus: { mode: 'overview-then-focus', rect: [0, 0, 100, 100] },
        }),
        30
      )?.at
    ).toBe(5.5);
  });

  it('comparisonWipe starts on the frame the hold freezes, as the hold span and cue do', () => {
    const l = layout({ reveal: 'wipe', hold: { at: 1.51, for: 2.4 } });
    const wipe = comparisonWipe(l, 30);

    expect(wipe?.at).toBe(1.5);
    expect(comparisonHoldSpan(l, 30)?.from).toBe(wipe?.at);
    expect(comparisonHoldSpan(l, 30)?.to).toBe(3.9);
  });

  it('comparisonWipe sweeps for at least one frame on a hold shorter than a frame', () => {
    expect(comparisonWipe(layout({ reveal: 'wipe', hold: { at: 1.5, for: 0.01 } }), 30)?.duration).toBe(0.033333);
    expect(comparisonWipe(layout({ reveal: 'wipe', hold: { at: 1.5, for: 0.034 } }), 30)?.duration).toBe(0.033333);
  });

  it('comparisonWipe takes half a short pass without a hold', () => {
    expect(comparisonWipe(layout({ reveal: 'wipe', duration: 1 }), 30)).toEqual({ at: 0.25, duration: 0.5 });
  });

  it('comparisonWipe takes wipe.duration, clamped to half the hold and floored at one frame', () => {
    const held = (duration: number, hold = { at: 1.5, for: 2.4 }) =>
      comparisonWipe(layout({ reveal: 'wipe', hold, wipe: { duration } }), 30);

    expect(held(0.5)).toEqual({ at: 1.5, duration: 0.5 });
    expect(held(3)).toEqual({ at: 1.5, duration: 1.2 });
    expect(held(0.001)?.duration).toBe(0.033333);
    expect(comparisonWipe(layout({ reveal: 'wipe', duration: 1, wipe: { duration: 2 } }), 30)).toEqual({
      at: 0.25,
      duration: 0.5,
    });
  });

  it('a template takes every wipe ease and direction: the wipe ease is its own enum, not a motion easing', () => {
    for (const ease of ['in-out', 'out', 'linear'] as const) {
      const template = descriptor(undefined, { reveal: 'wipe', wipe: { ease, from: 'top', handle: true } });
      const result = new TemplateValidator().validateTemplate(template);

      expect(result.errors ?? []).toEqual([]);
    }
  });

  it("the before-after layout's wipe ease is still a motion easing: an unknown token is reported", () => {
    const template = {
      sections: [
        {
          name: 'ba',
          type: 'color_background',
          options: { backgroundColor: '#000000', duration: 3 },
          layout: { type: 'before-after', before: 'a.mp4', after: 'b.mp4', wipe: { at: 1, ease: '$snapy' } },
        },
      ],
    };
    const result = new TemplateValidator().validateTemplate(template);
    const found = (result.errors ?? []).map((e) => `${e.code} ${e.path}`);

    expect(found).toContain('unknown_motion_token sections[0].layout.wipe.ease');
  });

  it('a wipe key without reveal wipe is comparison_wipe_unused at layout.wipe', () => {
    const errors = (extra: Partial<ComparisonLayout>) =>
      validateLayouts(descriptor(undefined, extra) as unknown as TemplateDescriptor)
        .filter((e) => e.code === 'comparison_wipe_unused')
        .map((e) => e.path);

    expect(errors({ wipe: { from: 'left' } })).toEqual(['sections[0].layout.wipe']);
    expect(errors({ reveal: 'side-by-side', wipe: { from: 'left' } })).toEqual(['sections[0].layout.wipe']);
    expect(errors({ reveal: 'wipe', wipe: { from: 'left' } })).toEqual([]);
    expect(errors({ reveal: 'wipe' })).toEqual([]);
  });

  it('comparisonWipe is null side by side', () => {
    expect(comparisonWipe(layout({ hold: { at: 1.5, for: 2.4 } }), 30)).toBeNull();
    expect(comparisonWipe(layout({ reveal: 'side-by-side', hold: { at: 1.5, for: 2.4 } }), 30)).toBeNull();
  });
});
