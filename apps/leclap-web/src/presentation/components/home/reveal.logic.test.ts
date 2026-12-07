// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { startReveal, type RevealEnv, type RevealTarget } from './reveal.logic';

class FakeObserver {
  static instances: FakeObserver[] = [];
  observed: RevealTarget[] = [];
  disconnected = false;
  constructor(public callback: (entries: { isIntersecting: boolean; boundingClientRect: { top: number } }[]) => void) {
    FakeObserver.instances.push(this);
  }
  observe(target: RevealTarget) {
    this.observed.push(target);
  }
  disconnect() {
    this.disconnected = true;
  }
}

const target = (top: number): RevealTarget => ({ dataset: {}, getBoundingClientRect: () => ({ top }) });
const env = (over: Partial<RevealEnv> = {}): RevealEnv => ({
  innerHeight: 800,
  matchMedia: () => ({ matches: false }),
  IntersectionObserver: FakeObserver,
  ...over,
});

describe('startReveal', () => {
  it('leaves the block finished under reduced motion, without even watching it', () => {
    FakeObserver.instances = [];
    const el = target(2000);

    startReveal(el, env({ matchMedia: (query) => ({ matches: query.includes('reduce') }) }));

    expect(el.dataset.reveal).toBeUndefined();
    expect(FakeObserver.instances).toHaveLength(0);
  });

  it('leaves the block finished where there is no IntersectionObserver', () => {
    const el = target(2000);

    startReveal(el, env({ IntersectionObserver: undefined }));

    expect(el.dataset.reveal).toBeUndefined();
  });

  it('leaves the block finished where matchMedia is missing and there is no observer', () => {
    const el = target(2000);

    startReveal(el, { innerHeight: 800 });

    expect(el.dataset.reveal).toBeUndefined();
  });

  it('does not hide a block that is already on screen, or above it', () => {
    for (const top of [0, 300, 700, -400]) {
      const el = target(top);

      startReveal(el, env());

      expect(el.dataset.reveal, String(top)).toBeUndefined();
    }
  });

  it('hides a block below the fold and reveals it when it meets the viewport', () => {
    FakeObserver.instances = [];
    const el = target(2000);

    startReveal(el, env());

    const [observer] = FakeObserver.instances;

    expect(el.dataset.reveal).toBe('pending');
    expect(observer.observed).toEqual([el]);

    observer.callback([{ isIntersecting: false, boundingClientRect: { top: 1200 } }]);
    expect(el.dataset.reveal).toBe('pending');

    observer.callback([{ isIntersecting: true, boundingClientRect: { top: 600 } }]);
    expect(el.dataset.reveal).toBe('done');
    expect(observer.disconnected).toBe(false);
  });

  it('hides the block again when scrolling up takes it back below the fold, and replays on the way down', () => {
    FakeObserver.instances = [];
    const el = target(2000);

    startReveal(el, env());
    const [observer] = FakeObserver.instances;

    observer.callback([{ isIntersecting: true, boundingClientRect: { top: 600 } }]);
    observer.callback([{ isIntersecting: false, boundingClientRect: { top: 900 } }]);
    expect(el.dataset.reveal).toBe('pending');

    observer.callback([{ isIntersecting: true, boundingClientRect: { top: 650 } }]);
    expect(el.dataset.reveal).toBe('done');
  });

  it('keeps a block finished when scrolling down carries it above the viewport', () => {
    FakeObserver.instances = [];
    const el = target(2000);

    startReveal(el, env());
    const [observer] = FakeObserver.instances;

    observer.callback([{ isIntersecting: true, boundingClientRect: { top: 600 } }]);
    observer.callback([{ isIntersecting: false, boundingClientRect: { top: -400 } }]);
    expect(el.dataset.reveal).toBe('done');
  });

  it('watches a block that was on screen at mount, so scrolling up past it hides it and coming back reveals it', () => {
    FakeObserver.instances = [];
    const el = target(300);

    startReveal(el, env());
    const [observer] = FakeObserver.instances;

    expect(el.dataset.reveal).toBeUndefined();

    observer.callback([{ isIntersecting: false, boundingClientRect: { top: 900 } }]);
    expect(el.dataset.reveal).toBe('pending');

    observer.callback([{ isIntersecting: true, boundingClientRect: { top: 500 } }]);
    expect(el.dataset.reveal).toBe('done');
  });

  it('never leaves a block hidden once it is cleaned up', () => {
    FakeObserver.instances = [];
    const el = target(2000);

    const stop = startReveal(el, env());
    stop();

    expect(el.dataset.reveal).toBeUndefined();
    expect(FakeObserver.instances[0].disconnected).toBe(true);
  });
});
