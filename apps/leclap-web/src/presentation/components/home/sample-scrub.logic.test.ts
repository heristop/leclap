import { describe, expect, it } from 'vitest';
import { passProgress, scrubTime, stickyProgress } from './sample-scrub.logic';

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

describe('stickyProgress', () => {
  // A 2000 px track holding an 800 px figure that sticks 80 px under the top: 1200 px of pinned scroll.
  const track = (top: number) => ({ top, height: 2000 });

  it('is 0 until the track reaches the sticky line', () => {
    expect(stickyProgress(track(400), 800, 80)).toBe(0);
    expect(stickyProgress(track(80), 800, 80)).toBe(0);
  });

  it('follows the pinned scroll, and is 1 when the figure lets go', () => {
    expect(stickyProgress(track(80 - 600), 800, 80)).toBeCloseTo(0.5, 6);
    expect(stickyProgress(track(80 - 1200), 800, 80)).toBe(1);
    expect(stickyProgress(track(-3000), 800, 80)).toBe(1);
  });

  it('is complete when the track leaves no room to pin', () => {
    expect(stickyProgress({ top: 0, height: 800 }, 800, 80)).toBe(1);
  });
});
