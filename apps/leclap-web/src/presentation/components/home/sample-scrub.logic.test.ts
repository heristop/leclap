import { describe, expect, it } from 'vitest';
import { passProgress, scrubTime } from './sample-scrub.logic';

describe('scrubTime', () => {
  it('maps the scroll progress onto the render clock', () => {
    expect(scrubTime(0, 9.8)).toBe(0);
    expect(scrubTime(0.5, 9.8)).toBeCloseTo(4.9, 6);
  });

  it('stops on the last frame, never past the end where a video shows nothing', () => {
    expect(scrubTime(1, 9.8, 24)).toBeCloseTo(9.8 - 1 / 24, 6);
    expect(scrubTime(1.4, 9.8, 24)).toBeCloseTo(9.8 - 1 / 24, 6);
  });

  it('holds the first frame before the scroll reaches it', () => {
    expect(scrubTime(-0.2, 9.8)).toBe(0);
  });
});

describe('passProgress', () => {
  const viewport = 800;

  it('is 0 until the screen rises to the lower part of the viewport', () => {
    expect(passProgress({ top: 800, height: 200 }, viewport)).toBe(0);
    expect(passProgress({ top: 580, height: 200 }, viewport)).toBe(0);
  });

  it('runs the whole render while the screen crosses the middle of the viewport', () => {
    // Its centre at 50% of the viewport: half way.
    expect(passProgress({ top: 300, height: 200 }, viewport)).toBeCloseTo(0.5, 6);
  });

  it('is 1 once the screen has passed the upper part of the viewport', () => {
    expect(passProgress({ top: 20, height: 200 }, viewport)).toBe(1);
    expect(passProgress({ top: -400, height: 200 }, viewport)).toBe(1);
  });
});
