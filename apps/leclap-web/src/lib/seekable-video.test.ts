import { afterEach, describe, expect, it, vi } from 'vitest';
import { cannotSeek, isSameOrigin, playFromMemory } from './seekable-video';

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

describe('playFromMemory', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // The element as the swap sees it: setting `src` reloads it, which rewinds to 0 and fires `loadedmetadata`.
  class FakeVideo extends EventTarget {
    currentTime = 0;
    paused = false;
    play = vi.fn(async () => {});
    #src = '';

    get src() {
      return this.#src;
    }

    set src(value: string) {
      this.#src = value;
      this.currentTime = 0;
      this.dispatchEvent(new Event('loadedmetadata'));
    }
  }

  it('resumes where the video is when the download ends, not where it was when it began', async () => {
    const video = new FakeVideo();
    let arrive: (blob: Blob) => void = () => {};
    const body = new Promise<Blob>((resolve) => {
      arrive = resolve;
    });

    vi.stubGlobal('dispatchEvent', vi.fn());
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, blob: () => body }))
    );
    video.currentTime = 1;

    const swap = playFromMemory(video as unknown as HTMLVideoElement, 'https://leclap.dev/videos/a.mp4');

    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    // The file takes a while; the visitor keeps watching meanwhile.
    video.currentTime = 30;
    arrive(new Blob(['film']));
    await swap;

    expect(video.src).toMatch(/^blob:/);
    expect(video.currentTime).toBe(30);
    expect(video.play).toHaveBeenCalledOnce();
  });
});
