import { describe, expect, it } from 'vitest';
import { expandSectionsSafe } from '@/core/expand-sections';
import { comparisonHoldSpan } from '@/core/layout/comparison-timeline';
import { resolveSnapshotTime, snapTime, snapshotMoments, SnapshotTimeError } from '@/core/timing/snapshot-times';
import { videoTimeline } from '@/core/timing/video-timeline';
import type { TemplateDescriptor } from '@/core/types';
import { ComparisonLayoutSchema } from '@/schemas/layout.schemas';

const descriptor = {
  global: { fps: 30, beats: { bpm: 120 }, transition: { type: 'cut' } },
  sections: [
    {
      name: 'intro',
      type: 'color_background',
      options: { duration: 2 },
      cues: { drop: 1.2 },
      kinetic: [{ id: 'hero', text: { en: 'Big idea' }, preset: 'fade', delay: 0.3, duration: 0.5 }],
    },
    {
      name: 'outro',
      type: 'color_background',
      options: { duration: 3 },
      graphics: [{ id: 'line', type: 'underline', at: 0.5, duration: 0.4 }],
    },
  ],
};

function at(input: number | string): number {
  return resolveSnapshotTime(input, descriptor);
}

describe('resolveSnapshotTime', () => {
  it('reads seconds as given', () => {
    expect(at(1.5)).toBe(1.5);
    expect(at('2.25')).toBe(2.25);
    expect(at('2.25s')).toBe(2.25);
  });

  it('reads section edges with offsets', () => {
    expect(at('intro.end')).toBe(2);
    expect(at('outro.start')).toBe(2);
    expect(at('outro.end - 0.5')).toBe(4.5);
    expect(at('intro.start + 0.25')).toBe(0.25);
  });

  it('reads element ids on the whole video', () => {
    expect(at('hero.start')).toBeCloseTo(0.3, 6);
    expect(at('line.start')).toBeCloseTo(2.5, 6);
    expect(at('line.end + 0.1')).toBeCloseTo(3, 6);
  });

  it('reads percentages, end, beats, bars and cues on the whole video', () => {
    expect(at('50%')).toBe(2.5);
    expect(at('end')).toBe(5);
    expect(at('beat:3')).toBe(1);
    expect(at('bar:2')).toBe(2);
    expect(at('cue:drop + 0.1')).toBeCloseTo(1.3, 6);
  });

  it('names what it cannot place', () => {
    expect(() => at('herro.end')).toThrow(/did you mean "hero"/);
    expect(() => at('cue:nope')).toThrow(SnapshotTimeError);
    expect(() => at('whenever')).toThrow(/is not a time/);
    expect(() => resolveSnapshotTime('beat:2', { sections: descriptor.sections })).toThrow(/needs global.beats/);
  });
});

describe('snapTime', () => {
  it('lands on a frame inside the video', () => {
    const timeline = { duration: 5, fps: 30 };

    expect(snapTime(-1, timeline)).toBe(0);
    expect(snapTime(9, timeline)).toBeCloseTo(4.966667, 5);
    expect(snapTime(1.01, timeline)).toBe(1);
  });
});

describe('snapshotMoments', () => {
  const timeline = videoTimeline(descriptor);

  it('plans each boundary 0.1 s before and 0.2 s after the cut', () => {
    const moments = snapshotMoments(descriptor, { atTransitions: true }, timeline);

    expect(moments.map(({ section, source }) => ({ section, source }))).toEqual([
      { section: 'intro', source: 'transition' },
      { section: 'outro', source: 'transition' },
    ]);
    expect(moments[0].time).toBeCloseTo(1.9, 5);
    expect(moments[1].time).toBeCloseTo(2.2, 5);
  });

  it('plans each section once its entrances have landed', () => {
    const moments = snapshotMoments(descriptor, { perSection: true }, timeline);

    expect(moments.map((moment) => moment.label)).toEqual(['intro settled', 'outro settled']);
    expect(moments[0].time).toBeGreaterThan(0.8);
    expect(moments[1].time).toBeCloseTo(3.1, 1);
  });

  it('defaults to perSection, sorts and grabs a repeated frame once', () => {
    expect(snapshotMoments(descriptor, {}, timeline).every((moment) => moment.source === 'section')).toBe(true);

    const moments = snapshotMoments(descriptor, { at: ['outro.start', 2, 0.5] }, timeline);

    expect(moments.map((moment) => [moment.time, moment.label])).toEqual([
      [0.5, '0.5s'],
      [2, 'outro.start'],
    ]);
  });
});

function section(name: string, duration: number, extra: Record<string, unknown> = {}) {
  return { name, type: 'color_background', options: { duration, backgroundColor: '#000000' }, ...extra };
}

function evidenceDescriptor(hold: { at: number; for: number } | null): TemplateDescriptor {
  const result = expandSectionsSafe({
    global: { fps: 30 },
    sections: [
      section('intro', 4, { transition: { type: 'fade', duration: 0.5 } }),
      section('compare_desktop', 1, {
        layout: {
          type: 'comparison',
          panes: [{ source: '#112233' }, { source: '#223344' }],
          duration: 6,
          ...(hold && { hold }),
        },
      }),
    ],
  });

  if (!result.ok) throw new Error(result.error.message);

  return result.data as TemplateDescriptor;
}

describe('a comparison hold in snapshotMoments', () => {
  it('settles a comparison in the middle of its hold', () => {
    const moments = snapshotMoments(evidenceDescriptor({ at: 1.7, for: 2.4 }), { perSection: true });

    expect(moments.find((moment) => moment.section === 'compare_desktop')?.time).toBe(6.4);
    expect(moments.find((moment) => moment.section === 'compare_desktop')?.label).toBe('compare_desktop settled');
  });

  it('keeps the settled rule of a comparison without a hold', () => {
    const descriptor = evidenceDescriptor(null);
    const timeline = videoTimeline(descriptor);
    const compare = timeline.sections.find((entry) => entry.name === 'compare_desktop');

    expect(compare).toBeDefined();
    expect(snapshotMoments(descriptor, { perSection: true }).at(-1)?.time).toBeCloseTo(
      Math.min((compare?.start ?? 0) + (compare?.duration ?? 0) / 2, (compare?.end ?? 0) - 1 / 30),
      1
    );
  });
});

function twoComparisons(names: [string, string]): TemplateDescriptor {
  const comparison = (name: string, hold: { at: number; for: number }, extra: Record<string, unknown> = {}) =>
    section(name, 1, {
      ...extra,
      layout: { type: 'comparison', panes: [{ source: '#112233' }, { source: '#223344' }], duration: 6, hold },
    });
  const fade = { transition: { type: 'fade', duration: 0.5 } };
  const result = expandSectionsSafe({
    global: { fps: 30 },
    sections: [
      section('intro', 4, fade),
      comparison(names[0], { at: 1, for: 2 }, fade),
      comparison(names[1], { at: 2, for: 2 }),
    ],
  });

  if (!result.ok) throw new Error(result.error.message);

  return result.data as TemplateDescriptor;
}

describe('the holds of several comparisons in snapshotMoments', () => {
  const settled = (descriptor: TemplateDescriptor) =>
    snapshotMoments(descriptor, { perSection: true })
      .filter((moment) => moment.source === 'section' && moment.label.startsWith('compare'))
      .map((moment) => moment.time);

  // Each hold's middle in output time: the section start the fades moved, plus `at + for / 2`.
  const middles = (descriptor: TemplateDescriptor) => {
    const [, first, second] = videoTimeline(descriptor).sections;

    return [first.start + 2, second.start + 3];
  };

  it('settles each viewport in the middle of its own hold, after the fades shifted it', () => {
    const descriptor = twoComparisons(['compare_desktop', 'compare_mobile']);
    const [, first, second] = videoTimeline(descriptor).sections;

    expect(first.start).toBe(3.5);
    expect(second.start).toBeLessThan(first.end);
    expect(settled(descriptor)).toEqual(middles(descriptor));
  });

  it('keeps two viewports of the same name on their own holds', () => {
    const descriptor = twoComparisons(['compare_phone', 'compare_phone']);

    expect(settled(descriptor)).toEqual(middles(descriptor));
  });
});

describe('comparisonHoldSpan', () => {
  const layout = (hold?: { at: number; for: number }) =>
    ComparisonLayoutSchema.parse({ type: 'comparison', panes: [{ source: 'a' }, { source: 'b' }], duration: 6, hold });

  it('gives the hold span in section time, overview included', () => {
    expect(comparisonHoldSpan(layout({ at: 1.7, for: 2.4 }), 30)).toEqual({ from: 1.7, to: 4.1 });
    expect(comparisonHoldSpan(layout(), 30)).toBeNull();
  });

  it('adds the overview pass of overview-then-focus', () => {
    const focused = ComparisonLayoutSchema.parse({
      type: 'comparison',
      panes: [{ source: 'a' }, { source: 'b' }],
      duration: 6,
      hold: { at: 1, for: 2 },
      focus: { mode: 'overview-then-focus' },
    });

    expect(comparisonHoldSpan(focused, 30)).toEqual({ from: 7, to: 9 });
  });
});
