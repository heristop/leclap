import { describe, expect, it } from 'vitest';
import { cannotSeek, isSameOrigin } from './seekable-video';

const ranges = (...spans: [number, number][]) => ({
  length: spans.length,
  end: (index: number) => spans[index][1],
});

describe('cannotSeek', () => {
  it('flags a loaded video the server gave no seekable range', () => {
    expect(cannotSeek(ranges(), 15.8)).toBe(true);
    expect(cannotSeek(ranges([0, 0]), 15.8)).toBe(true);
  });

  it('leaves a seekable video alone', () => {
    expect(cannotSeek(ranges([0, 15.8]), 15.8)).toBe(false);
  });

  it('waits for a duration before judging (a live or unloaded stream)', () => {
    expect(cannotSeek(ranges(), Number.NaN)).toBe(false);
    expect(cannotSeek(ranges(), Number.POSITIVE_INFINITY)).toBe(false);
    expect(cannotSeek(ranges(), 0)).toBe(false);
  });
});

describe('isSameOrigin', () => {
  it('only lets the site fetch its own files', () => {
    expect(isSameOrigin('https://leclap.dev/videos/a.mp4', 'https://leclap.dev')).toBe(true);
    expect(isSameOrigin('https://cdn.example.com/a.mp4', 'https://leclap.dev')).toBe(false);
    expect(isSameOrigin('blob:https://leclap.dev/123', 'https://leclap.dev')).toBe(false);
    expect(isSameOrigin('', 'https://leclap.dev')).toBe(false);
  });
});
