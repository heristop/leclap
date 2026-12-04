import { describe, expect, it } from 'vitest';
import { walkthroughFocusTransitions } from '@/core/layout/walkthrough-timeline';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';

// The multi-window camera of a walkthrough focus: each step opens a transition from the previous step's region to
// its own (null: the whole capture), which then holds until the next step or the end of the clip.

const A = { x: 40, y: 40, w: 200, h: 100 };
const B = { x: 300, y: 200, w: 220, h: 160 };

function layout(steps: Array<{ at: number; rect?: typeof A }>) {
  return WalkthroughLayoutSchema.parse({
    type: 'walkthrough',
    source: 'capture.webm',
    focus: { style: 'highlight', steps },
  });
}

describe('walkthroughFocusTransitions', () => {
  it('each step opens a transition from the previous rect', () => {
    expect(
      walkthroughFocusTransitions(
        layout([
          { at: 0.5, rect: A },
          { at: 2.5, rect: B },
        ]),
        6
      )
    ).toEqual([
      { at: 0.5, until: 2.5, from: null, to: A },
      { at: 2.5, until: 6, from: A, to: B },
    ]);
  });

  it('a step without focus transitions to the whole capture', () => {
    expect(walkthroughFocusTransitions(layout([{ at: 0.5, rect: A }, { at: 2 }, { at: 4, rect: B }]), 6)).toEqual([
      { at: 0.5, until: 2, from: null, to: A },
      { at: 2, until: 4, from: A, to: null },
      { at: 4, until: 6, from: null, to: B },
    ]);
  });

  it('steps are read in time order', () => {
    expect(
      walkthroughFocusTransitions(
        layout([
          { at: 3, rect: B },
          { at: 1, rect: A },
        ]),
        5
      )
    ).toEqual([
      { at: 1, until: 3, from: null, to: A },
      { at: 3, until: 5, from: A, to: B },
    ]);
  });

  it('a layout without focus has no transition', () => {
    expect(
      walkthroughFocusTransitions(WalkthroughLayoutSchema.parse({ type: 'walkthrough', source: 'a.webm' }), 6)
    ).toEqual([]);
  });
});
