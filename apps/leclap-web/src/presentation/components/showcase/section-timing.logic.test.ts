// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { boundaryCuts } from './cut-placement.logic';
import { activeSpan, followedSpan, sectionSpans } from './section-timing.logic';

const sample = (id: string): unknown =>
  JSON.parse(
    readFileSync(fileURLToPath(new URL(`../../../../public/videos/showcase/${id}.json`, import.meta.url)), 'utf8')
  );

// What scripts/detect-showcase-cuts.ts found in public/videos/showcase/drink-and-code.mp4.
const cuts = JSON.parse(
  readFileSync(fileURLToPath(new URL('./fixtures/drink-and-code-cuts.json', import.meta.url)), 'utf8')
) as number[];

const section = (duration: number, transition?: { type: string; duration?: number }) => ({
  type: 'color_background',
  options: { duration },
  ...(transition && { transition }),
});

describe('sectionSpans', () => {
  it('overlaps adjacent sections by their transition, and not at all for a cut', () => {
    const spans = sectionSpans({
      sections: [section(4, { type: 'fade', duration: 0.5 }), section(3, { type: 'cut' }), section(2)],
    });

    expect(spans).toEqual([
      { index: 0, start: 0, end: 4 },
      { index: 1, start: 3.5, end: 6.5 },
      { index: 2, start: 6.5, end: 8.5 },
    ]);
  });

  it('applies the global transition to a section that declares none', () => {
    const spans = sectionSpans({
      global: { transition: { type: 'dissolve', duration: 1 } },
      sections: [section(4), section(4)],
    });

    expect(spans[1].start).toBe(3);
  });

  it('keeps the position in the shown JSON when a section does not render (a form, the music)', () => {
    const spans = sectionSpans(sample('drink-and-code'));

    expect(spans.map((span) => span.index)).toEqual([0, 2, 3, 5, 7, 8]);
    expect(spans[0]).toMatchObject({ start: 0, end: 6 });
    expect(spans[1].start).toBeCloseTo(5.4);
    // The partial after the first clip is expanded: its 2.8 s sit where the sections that follow wait for it.
    expect(spans[2].start).toBeCloseTo(spans[2].end - 2.8);
  });

  it('places the real film of drink-and-code on what is on screen, from its detected cuts', () => {
    // 31.6 s film whose three recorded clips declare 20, 45 and 180 s: the first clip plays 9 s, the flash card
    // blinks (a strobe, not sections), the second plays 9 s and the third 1.5 s before the outro.
    const spans = sectionSpans(sample('drink-and-code'), 31.625, cuts);

    expect(spans.map((span) => [span.index, Math.round(span.start * 10) / 10])).toEqual([
      [0, 0],
      [2, 5.4],
      [3, 14.3],
      [5, 16.6],
      [7, 25.1],
      [8, 26.8],
    ]);
    expect(spans.at(-1)?.end).toBe(31.625);
  });

  it('is empty for a template whose lengths are not known', () => {
    expect(sectionSpans({})).toEqual([]);
    expect(sectionSpans(null)).toEqual([]);
  });

  it('stretches the template onto the length of the video as it actually rendered', () => {
    const spans = sectionSpans({ sections: [section(4), section(4)] }, 16);

    expect(spans).toEqual([
      { index: 0, start: 0, end: 8 },
      { index: 1, start: 8, end: 16 },
    ]);
  });
});

describe('sectionSpans with partials', () => {
  const pieces = [section(2), section(3)];

  it('plays a partial ref as its sections, lit as the one ref', () => {
    const spans = sectionSpans({
      partials: [{ id: 'pair', sections: pieces }],
      sections: [section(4), { type: 'partial', ref: 'pair' }, section(5)],
    });

    expect(spans).toEqual([
      { index: 0, start: 0, end: 4 },
      { index: 1, start: 4, end: 9 },
      { index: 2, start: 9, end: 14 },
    ]);
  });

  it('reads a length written as a placeholder from the ref, then from the partial defaults', () => {
    const partials = [
      { id: 'card', variables: { hold: 2 }, sections: [{ ...section(1), options: { duration: '{{ hold }}' } }] },
    ];
    const spans = (variables?: object) =>
      sectionSpans({
        partials,
        sections: [{ type: 'partial', ref: 'card', ...(variables && { variables }) }, section(4)],
      });

    expect(spans()[1].start).toBe(2);
    expect(spans({ hold: 3 })[1].start).toBe(3);
  });

  it('keeps the section positions of the shown JSON when a ref cannot be expanded', () => {
    const spans = sectionSpans({ sections: [section(4), { type: 'partial', ref: 'missing' }, section(5)] });

    expect(spans.map((span) => span.index)).toEqual([0, 2]);
  });
});

describe('sectionSpans with footage of a length only the video knows', () => {
  const clip = (declared: number) => ({ type: 'project_video', options: { duration: declared } });

  it('gives the slack to the clip and keeps the known sections at their length', () => {
    const spans = sectionSpans({ sections: [section(4), clip(20), section(4)] }, 14);

    expect(spans).toEqual([
      { index: 0, start: 0, end: 4 },
      { index: 1, start: 4, end: 10 },
      { index: 2, start: 10, end: 14 },
    ]);
  });

  it('shares the slack between clips in proportion to what they declare', () => {
    const spans = sectionSpans({ sections: [section(4), clip(10), clip(30)] }, 12);

    expect(spans.map((span) => span.start)).toEqual([0, 4, 6]);
    expect(spans[2].end).toBe(12);
  });

  it('counts the transitions that overlap the clip when it works out how long it ran', () => {
    const spans = sectionSpans({ sections: [section(4, { type: 'fade', duration: 1 }), clip(20), section(4)] }, 12);

    expect(spans).toEqual([
      { index: 0, start: 0, end: 4 },
      { index: 1, start: 3, end: 8 },
      { index: 2, start: 8, end: 12 },
    ]);
  });

  it('stretches the whole template when the clips cannot take the difference', () => {
    const spans = sectionSpans({ sections: [section(4), clip(2), section(4)] }, 30);

    expect(spans[2].end).toBe(30);
    expect(spans[1].start).toBeCloseTo(12);
  });

  it('stretches the whole template when every section is a clip', () => {
    const spans = sectionSpans({ sections: [clip(10), clip(10)] }, 10);

    expect(spans.map((span) => span.start)).toEqual([0, 5]);
  });
});

describe('sectionSpans snapped to the cuts of the real video', () => {
  const clip = (declared: number) => ({ type: 'project_video', options: { duration: declared } });
  const sections = [section(4), clip(10), clip(30)];

  it('moves a computed boundary onto the cut that is near it', () => {
    const spans = sectionSpans({ sections }, 12, [4.3, 6.4]);

    expect(spans.map((span) => span.start)).toEqual([0, 4.3, 6.4]);
    expect(spans[0].end).toBe(4.3);
    expect(spans[1].end).toBe(6.4);
  });

  it('ignores a cut farther than the tolerance, and keeps the boundary of a dissolve that left none', () => {
    const spans = sectionSpans({ sections: [section(4), section(3), section(3)] }, 10, [5.5]);

    expect(spans.map((span) => span.start)).toEqual([0, 4, 7]);
  });

  it('places the end of a clip on a cut, when one is where the clip could have ended', () => {
    const spans = sectionSpans({ sections }, 12, [5]);

    expect(spans.map((span) => span.start)).toEqual([0, 4, 5]);
    expect(spans[2].end).toBe(12);
  });

  it('keeps a clip at its proportional length when the cuts offer nothing it could end on', () => {
    const spans = sectionSpans({ sections }, 12, [40]);

    expect(spans.map((span) => span.start)).toEqual([0, 4, 6]);
  });

  it('gives one cut to one boundary, so two near each other never collapse onto it', () => {
    const spans = sectionSpans({ sections: [section(4), section(0.5), section(3)] }, 7.5, [4.2]);

    expect(spans.map((span) => span.start)).toEqual([0, 4.2, 4.5]);
  });

  it('aims at the start of a transition, where its motion begins to show', () => {
    const spans = sectionSpans({ sections: [section(4, { type: 'fade', duration: 1 }), section(4)] }, 7, [3.2]);

    expect(spans[1].start).toBe(3.2);
    expect(spans[0].end).toBe(4.2);
  });
});

describe('boundaryCuts', () => {
  it('keeps one cut per change of picture, and only the two ends of a strobe', () => {
    expect(boundaryCuts([5.42, 5.5, 14.33, 14.42, 14.5, 14.92, 15.33, 15.75, 16.17, 16.58, 25.08])).toEqual([
      5.42, 14.33, 16.58, 25.08,
    ]);
  });
});

describe('activeSpan', () => {
  const spans = [
    { index: 0, start: 0, end: 4 },
    { index: 2, start: 3.5, end: 6.5 },
  ];

  it('is the section on screen, and the one being entered inside a transition', () => {
    expect(activeSpan(spans, 0)?.index).toBe(0);
    expect(activeSpan(spans, 3.4)?.index).toBe(0);
    expect(activeSpan(spans, 3.5)?.index).toBe(2);
    expect(activeSpan(spans, 3.8)?.index).toBe(2);
  });

  it('holds the last section once the video runs past it, and has none without sections', () => {
    expect(activeSpan(spans, 99)?.index).toBe(2);
    expect(activeSpan([], 1)).toBeUndefined();
  });
});

describe('followedSpan', () => {
  const spans = [
    { index: 0, start: 0, end: 4 },
    { index: 2, start: 4, end: 9 },
  ];

  it('lights nothing until the film has started, so the code stays at its head', () => {
    expect(followedSpan(spans, 0, false)).toBeUndefined();
    expect(followedSpan(spans, 5, false)).toBeUndefined();
  });

  it('follows the film once it has started or been scrubbed', () => {
    expect(followedSpan(spans, 0, true)?.index).toBe(0);
    expect(followedSpan(spans, 5, true)?.index).toBe(2);
  });
});
