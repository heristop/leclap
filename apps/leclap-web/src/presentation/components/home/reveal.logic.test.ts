// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { startReveal, type RevealEnv, type RevealTarget } from './reveal.logic';

class FakeObserver {
  static instances: FakeObserver[] = [];
  observed: RevealTarget[] = [];
  disconnected = false;
  constructor(public callback: (entries: { isIntersecting: boolean }[]) => void) {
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

  it('hides a block below the fold, then reveals it once, the first time it meets the viewport', () => {
    FakeObserver.instances = [];
    const el = target(2000);

    startReveal(el, env());

    const [observer] = FakeObserver.instances;

    expect(el.dataset.reveal).toBe('pending');
    expect(observer?.observed).toEqual([el]);

    observer?.callback([{ isIntersecting: false }]);
    expect(el.dataset.reveal).toBe('pending');
    expect(observer?.disconnected).toBe(false);

    observer?.callback([{ isIntersecting: true }]);
    expect(el.dataset.reveal).toBe('done');
    expect(observer?.disconnected).toBe(true);
  });

  it('never leaves a block hidden once it is cleaned up', () => {
    FakeObserver.instances = [];
    const el = target(2000);

    const stop = startReveal(el, env());
    stop();

    expect(el.dataset.reveal).toBeUndefined();
    expect(FakeObserver.instances[0]?.disconnected).toBe(true);
  });
});
