import { describe, expect, it, vi } from 'vitest';
import type { LayoutEnv } from '@/editor/presets/layout-env';
import { highlightMarks, spotlightMarks } from '@/editor/presets/layout-walkthrough-marks';
import { walkthroughPlace } from '@/core/layout/walkthrough-geometry';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';

// A walkthrough focus lowers to drawbox filters, each one a filter instance in the on-device graph. The count
// must stay bounded for a long walkthrough too (up to WALKTHROUGH_MAX_STEPS steps), not only for the default
// evidence video.

const A = { x: 40, y: 40, w: 200, h: 100 };
const B = { x: 300, y: 200, w: 220, h: 160 };

function count(
  style: 'highlight' | 'spotlight',
  steps: Array<{ at: number; rect?: typeof A }>,
  ramp: number,
  fps: number,
  duration = steps.length * 2.5
) {
  const layout = WalkthroughLayoutSchema.parse({
    type: 'walkthrough',
    source: 'capture.webm',
    geometry: { padding: 32, top: 152, bottom: 124 },
    focus: { style, steps, ramp },
  });
  const env: LayoutEnv = {
    width: 1280,
    height: 720,
    fps,
    duration,
    self: 'walkthrough',
    sections: [],
    input: (key) => `input:${key}`,
    color: (c) => c.replace('#', '0x'),
    sizes: [{ w: 640, h: 480 }],
  };
  const draw = style === 'highlight' ? highlightMarks : spotlightMarks;

  return draw(layout, walkthroughPlace(layout, env), env, vi.fn()).length;
}

const WORST = [{ at: 0, rect: A }, { at: 2.5, rect: B }, { at: 5 }, { at: 7.5, rect: A }];
// The last step keeps more than ramp + exit (2 + 4/3 s) before the end: its entry is not shortened, so it samples
// the full ramp and then the full release, the most a step can cost.
const WORST_DURATION = 7.5 + 3.5;
// Every step with a region, far enough apart that each glides its full ramp and holds: the most marks of all.
const FOUR_REGIONS = [
  { at: 0, rect: A },
  { at: 4, rect: B },
  { at: 8, rect: A },
  { at: 12, rect: B },
];
const FOUR_REGIONS_DURATION = 20;
const DEFAULT = [{ at: 0.5, rect: A }, { at: 2.5 }, { at: 4.5, rect: B }];

describe('walkthrough mark filter budget', () => {
  it('costs no more at a higher frame rate: the marks sample at most 30 times a second', () => {
    expect(count('spotlight', WORST, 2, 120, WORST_DURATION)).toBe(count('spotlight', WORST, 2, 30, WORST_DURATION));
  });

  it('keeps the default three-step evidence walkthrough small', () => {
    expect(count('highlight', DEFAULT, 0.3, 30)).toBeLessThanOrEqual(160);
    expect(count('spotlight', DEFAULT, 0.3, 30)).toBeLessThanOrEqual(170);
  });

  it('bounds the highlight with four steps, ramp 2 s, 60 fps', () => {
    const n = count('highlight', WORST, 2, 60, WORST_DURATION);

    // 1048 for the highlight and 1084 for the spotlight: the marks sample at most 30 times a second.
    expect(n).toBeLessThanOrEqual(1200);
  });

  it('bounds the spotlight with four steps, ramp 2 s, 60 fps', () => {
    const n = count('spotlight', WORST, 2, 60, WORST_DURATION);

    // 1048 for the highlight and 1084 for the spotlight: the marks sample at most 30 times a second.
    expect(n).toBeLessThanOrEqual(1200);
  });

  it('pins the real maximum: four regions, ramp 2 s, at 60 fps', () => {
    expect(count('highlight', FOUR_REGIONS, 2, 60, FOUR_REGIONS_DURATION)).toBe(1084);
    expect(count('spotlight', FOUR_REGIONS, 2, 60, FOUR_REGIONS_DURATION)).toBe(1132);
    expect(count('spotlight', FOUR_REGIONS, 2, 60, FOUR_REGIONS_DURATION)).toBeLessThanOrEqual(1200);
  });

  it('keeps a twelve-step walkthrough at the default ramp near the four-step worst case', () => {
    const twelve = Array.from({ length: 12 }, (_, index) => ({ at: index * 2, rect: index % 2 ? B : A }));

    expect(count('highlight', twelve, 0.3, 30, 30)).toBeLessThanOrEqual(1000);
    expect(count('spotlight', twelve, 0.3, 30, 30)).toBeLessThanOrEqual(1000);
  });

  it('pins the extreme: twelve regions, ramp 2 s, 60 fps, each one gliding its full ramp', () => {
    const twelve = Array.from({ length: 12 }, (_, index) => ({ at: index * 4, rect: index % 2 ? B : A }));

    expect(count('highlight', twelve, 2, 60, 50)).toBe(2876);
    expect(count('spotlight', twelve, 2, 60, 50)).toBe(3020);
  });

  it('never schedules a mark past the section end, with a ramp running into it or a step past it', () => {
    const ends = (steps: Array<{ at: number; rect?: typeof A }>, duration: number) => {
      const layout = WalkthroughLayoutSchema.parse({
        type: 'walkthrough',
        source: 'capture.webm',
        geometry: { padding: 32, top: 152, bottom: 124 },
        focus: { style: 'highlight', steps, ramp: 0.3 },
      });
      const env: LayoutEnv = {
        width: 1280,
        height: 720,
        fps: 30,
        duration,
        self: 'walkthrough',
        sections: [],
        input: (key) => `input:${key}`,
        color: (c) => c.replace('#', '0x'),
        sizes: [{ w: 640, h: 480 }],
      };

      return highlightMarks(layout, walkthroughPlace(layout, env), env, vi.fn()).map((f) =>
        Number(/lt\(t,([\d.]+)\)/.exec((f.values as Record<string, string>).enable)?.[1])
      );
    };

    expect(
      Math.max(
        ...ends(
          [
            { at: 0.5, rect: A },
            { at: 5.8, rect: B },
          ],
          6
        )
      )
    ).toBeLessThanOrEqual(6);
    expect(
      Math.max(
        ...ends(
          [
            { at: 0.5, rect: A },
            { at: 9, rect: B },
          ],
          6
        )
      )
    ).toBeLessThan(6);
    expect(
      Math.max(
        ...ends(
          [
            { at: 0.5, rect: A },
            { at: 9, rect: B },
          ],
          6
        )
      )
    ).toBeGreaterThan(5);
  });
});
