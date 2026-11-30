import { describe, expect, it } from 'vitest';
import { seekShareWhenReady, timeAtShare } from './seek-before-load';

// A stand-in for a video element: its metadata arrives when the test says so.
class FakeVideo extends EventTarget {
  duration = Number.NaN;
  currentTime = 0;
  readyState = 0;
  preload = 'none';
  loads = 0;

  load() {
    this.loads += 1;
  }

  arrive(duration: number) {
    this.duration = duration;
    this.readyState = 1;
    this.dispatchEvent(new Event('loadedmetadata'));
  }
}

const asVideo = (fake: FakeVideo) => fake as unknown as HTMLVideoElement;

describe('timeAtShare', () => {
  it('turns a share of the bar into seconds once the length is known', () => {
    expect(timeAtShare(0.5, 436)).toBe(218);
    expect(timeAtShare(1.4, 436)).toBe(436);
    expect(timeAtShare(-0.2, 436)).toBe(0);
  });

  it('has no answer while the length is unknown', () => {
    expect(timeAtShare(0.5, Number.NaN)).toBeNull();
    expect(timeAtShare(0.5, 0)).toBeNull();
  });
});

describe('seekShareWhenReady', () => {
  it('seeks straight away when the video already knows its length', () => {
    const video = new FakeVideo();

    video.arrive(436);
    seekShareWhenReady(asVideo(video), 0.25);

    expect(video.currentTime).toBe(109);
  });

  it('loads the metadata of an unloaded video, then lands where the bar was clicked', () => {
    const video = new FakeVideo();

    seekShareWhenReady(asVideo(video), 0.5);

    expect(video.preload).toBe('metadata');
    expect(video.loads).toBe(1);
    expect(video.currentTime).toBe(0);

    video.arrive(436);

    expect(video.currentTime).toBe(218);
  });

  it('keeps only the last click made before the metadata arrives, and loads once', () => {
    const video = new FakeVideo();

    seekShareWhenReady(asVideo(video), 0.1);
    seekShareWhenReady(asVideo(video), 0.75);
    video.arrive(400);

    expect(video.currentTime).toBe(300);
    expect(video.loads).toBe(1);
  });
});
