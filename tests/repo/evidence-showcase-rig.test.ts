import { describe, expect, it } from 'vitest';
import {
  applyRecording,
  captureRect,
  focusAround,
  fixedMoments,
  staleSheets,
  tourStepsProblem,
  sheetLabel,
  type Recording,
  type ShowcaseTimeline,
} from '../../examples/evidence-showcase/rig-helpers';

const timeline: ShowcaseTimeline = {
  fps: 30,
  sections: [
    { name: 'evidence_intro', start: 0, end: 4, transition: { duration: 0.5 } },
    { name: 'compare_desktop', start: 3.5, end: 12 },
  ],
  cues: [
    { section: 'compare_desktop', name: 'hold', time: 7 },
    { section: 'compare_desktop', name: 'hold-end', time: 10 },
  ],
};

describe('evidence showcase rig: fixed moments', () => {
  it('takes 0.0, the first motion, 0.5, both sides of each cut, each mid-hold and the last frame, in order', () => {
    const moments = fixedMoments(timeline, 360);

    expect(moments.map((moment) => [moment.frame, moment.label])).toEqual([
      [0, 'start'],
      [1, 'f1 first motion'],
      [15, '0.5 s'],
      [111, 'cut 1 −2f'],
      [115, 'cut 1 +2f'],
      [255, 'compare_desktop mid-hold'],
      [359, 'last frame'],
    ]);
  });

  it('places a cut in the middle of its transition, so a hard cut lands on its own frame', () => {
    const hard = {
      ...timeline,
      sections: [{ ...timeline.sections[0], transition: { duration: 0 } }, timeline.sections[1]],
    };
    const cut = fixedMoments(hard, 360).filter((moment) => moment.label.startsWith('cut'));

    expect(cut.map((moment) => moment.frame)).toEqual([118, 122]);
  });

  it('takes the middle of each walkthrough step, the last one ending with its section', () => {
    const tour: ShowcaseTimeline = {
      fps: 30,
      sections: [{ name: 'compare_tour', start: 0, end: 10 }],
      cues: [
        { section: 'compare_tour', name: 'walkthrough', time: 1 },
        { section: 'compare_tour', name: 'step2', time: 5 },
      ],
    };

    expect(
      fixedMoments(tour, 300)
        .filter((moment) => moment.label.includes('step'))
        .map((moment) => [moment.frame, moment.label])
    ).toEqual([
      [90, 'compare_tour mid-step 1'],
      [225, 'compare_tour mid-step 2'],
    ]);
  });

  it('keeps one moment per frame', () => {
    const frames = fixedMoments(timeline, 16).map((moment) => moment.frame);

    expect(frames).toEqual([...new Set(frames)]);
    expect(Math.max(...frames)).toBe(15);
  });

  it('names the sheets a previous run left in the output folder, and nothing else', () => {
    const files = ['moments-1.webp', 'moments-12.webp', 'per-section-2.webp', 'moments.json', 'poster.webp', 'x.mp4'];

    expect(staleSheets(files)).toEqual(['moments-1.webp', 'moments-12.webp', 'per-section-2.webp']);
  });

  it('accepts tour steps only where record.ts clicks them, one for one', () => {
    const clicks = [0.6, 1.6, 6, 10];

    expect(tourStepsProblem([{ at: 0.6 }, { at: 1.6 }, { at: 6 }, { at: 10 }], clicks)).toBeNull();
    expect(tourStepsProblem([{ at: 0.6 }, { at: 1.6 }, { at: 6 }], clicks)).toBe(
      'content.json: the tour has 3 steps, record.ts clicks 4'
    );
    expect(tourStepsProblem([{ at: 0.6 }, { at: 2 }, { at: 6 }, { at: 10 }], clicks)).toBe(
      'content.json: tour step 2 is not at 1.6 s, where record.ts clicks it'
    );
  });

  it('labels a tile with its timecode and moment', () => {
    expect(sheetLabel({ frame: 255, time: 8.5, label: 'compare_desktop mid-hold' })).toBe(
      String.raw`00\:08.50  f255  compare_desktop mid-hold`
    );
  });
});

describe('evidence showcase rig: recorded rects', () => {
  it('rounds a CSS box outward to whole capture pixels, clamped to the capture', () => {
    expect(captureRect({ x: 10.4, y: 20.6, width: 100.2, height: 30.1 }, { width: 1024, height: 768 })).toEqual({
      x: 10,
      y: 20,
      w: 101,
      h: 31,
    });
    expect(captureRect({ x: 1000, y: -4, width: 60, height: 20 }, { width: 1024, height: 768 })).toEqual({
      x: 1000,
      y: 0,
      w: 24,
      h: 16,
    });
  });

  it('pads a box before rounding when asked', () => {
    expect(captureRect({ x: 10, y: 10, width: 20, height: 20 }, { width: 100, height: 100 }, 4)).toEqual({
      x: 6,
      y: 6,
      w: 28,
      h: 28,
    });
  });

  it('frames a focus so the synthesized click (40% across, 45% down) lands on the point, inside the capture', () => {
    expect(focusAround({ x: 500, y: 300 }, { w: 400, h: 200 }, { width: 1280, height: 720 })).toEqual({
      x: 340,
      y: 210,
      w: 400,
      h: 200,
    });
    // Near the right edge: narrower, the click point still at 40% across.
    expect(focusAround({ x: 1100, y: 300 }, { w: 400, h: 200 }, { width: 1280, height: 720 })).toEqual({
      x: 980,
      y: 210,
      w: 300,
      h: 200,
    });
  });

  it('writes the trims and rects of a recording into a copy of the content', () => {
    const content = {
      ticket: 'SHOP-482',
      viewports: [
        { name: 'desktop', sides: [{ capture: 'a.webm', pane: { title: 'A' } }, { capture: 'b.webm' }] },
        {
          name: 'tour',
          mode: 'walkthrough',
          steps: [
            { at: 1, text: 'One' },
            { at: 3, text: 'Two' },
          ],
          sides: [{}],
        },
      ],
    };
    const recording: Recording = {
      desktop: {
        sides: [
          { trim: 0.42, highlight: { x: 1, y: 2, w: 3, h: 4 } },
          { trim: 0.5, redact: [{ x: 0, y: 0, w: 8, h: 8 }] },
        ],
        spotlight: { x: 5, y: 6, w: 7, h: 8 },
      },
      tour: { sides: [{ trim: 0.3 }], focus: [{ x: 9, y: 9, w: 9, h: 9 }, null] },
    };

    const next = applyRecording(content, recording);

    expect(next.viewports[0]).toEqual({
      name: 'desktop',
      spotlight: { x: 5, y: 6, w: 7, h: 8 },
      sides: [
        { capture: 'a.webm', pane: { title: 'A' }, trim: 0.42, highlight: { x: 1, y: 2, w: 3, h: 4 } },
        { capture: 'b.webm', trim: 0.5, redact: [{ x: 0, y: 0, w: 8, h: 8 }] },
      ],
    });
    expect(next.viewports[1].steps).toEqual([
      { at: 1, text: 'One', focus: { x: 9, y: 9, w: 9, h: 9 } },
      { at: 3, text: 'Two' },
    ]);
    expect(content.viewports[0].sides[0]).not.toHaveProperty('trim');
  });

  it('refuses a recording for a viewport the content does not have', () => {
    expect(() => applyRecording({ viewports: [] }, { phone: { sides: [] } })).toThrow(/no viewport named phone/);
  });
});
