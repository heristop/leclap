import { carrySceneKeys, type SceneKeyed } from './scene-keys.logic';

type S = { kind: string; n: number };
const s = (kind: string, n: number): S => ({ kind, n });

const start = (sections: S[]): SceneKeyed<S> => carrySceneKeys(undefined, sections);

describe('carrySceneKeys', () => {
  it('gives every scene a distinct key on first sight', () => {
    const keyed = start([s('video', 1), s('color', 2)]);
    expect(new Set(keyed.keys).size).toBe(2);
  });

  it('keeps each key with its scene when scenes are reordered', () => {
    const a = s('video', 1);
    const b = s('color', 2);
    const prev = start([a, b]);
    const next = carrySceneKeys(prev, [b, a]);
    expect(next.keys).toEqual([prev.keys[1], prev.keys[0]]);
  });

  it('keeps the key of a scene edited in place, so its inputs do not remount', () => {
    const a = s('video', 1);
    const b = s('color', 2);
    const prev = start([a, b]);
    const next = carrySceneKeys(prev, [a, { ...b, n: 3 }]);
    expect(next.keys).toEqual(prev.keys);
  });

  it('mints a fresh key for a duplicate and keeps the original key', () => {
    const a = s('video', 1);
    const b = s('color', 2);
    const prev = start([a, b]);
    const next = carrySceneKeys(prev, [a, { ...a }, b]);
    expect(next.keys[0]).toBe(prev.keys[0]);
    expect(next.keys[2]).toBe(prev.keys[1]);
    expect(prev.keys).not.toContain(next.keys[1]);
  });

  it('drops the key of a removed scene and keeps the others', () => {
    const a = s('video', 1);
    const b = s('color', 2);
    const c = s('image', 3);
    const prev = start([a, b, c]);
    const next = carrySceneKeys(prev, [a, c]);
    expect(next.keys).toEqual([prev.keys[0], prev.keys[2]]);
  });

  it('mints a fresh key for an added scene', () => {
    const a = s('video', 1);
    const prev = start([a]);
    const next = carrySceneKeys(prev, [a, s('music', 2)]);
    expect(next.keys[0]).toBe(prev.keys[0]);
    expect(next.keys[1]).not.toBe(prev.keys[0]);
  });

  it('does not hand a replaced scene of another kind the old key', () => {
    const a = s('video', 1);
    const prev = start([a]);
    const next = carrySceneKeys(prev, [s('color', 1)]);
    expect(next.keys[0]).not.toBe(prev.keys[0]);
  });

  it('returns the previous result when the sections array did not change', () => {
    const prev = start([s('video', 1)]);
    expect(carrySceneKeys(prev, prev.sections)).toBe(prev);
  });
});
