import { activeSceneIndex } from './scene-timeline.logic';

describe('activeSceneIndex', () => {
  const tops = [100, 400, 900];

  it('is the first scene before the scenes reach the top', () => {
    expect(activeSceneIndex(tops, 0, 48)).toBe(0);
  });

  it('is the last scene whose top has reached the top edge (plus the lead)', () => {
    expect(activeSceneIndex(tops, 60, 48)).toBe(0);
    expect(activeSceneIndex(tops, 352, 48)).toBe(1);
    expect(activeSceneIndex(tops, 860, 48)).toBe(2);
    expect(activeSceneIndex(tops, 5000, 48)).toBe(2);
  });

  it('skips scenes not measured yet', () => {
    expect(activeSceneIndex([100, undefined, 900], 500, 0)).toBe(0);
  });

  it('is 0 for an empty list', () => {
    expect(activeSceneIndex([], 500, 0)).toBe(0);
  });
});
