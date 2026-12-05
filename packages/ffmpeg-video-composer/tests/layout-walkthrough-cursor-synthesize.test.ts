import { describe, expect, it } from 'vitest';
import type { FilterGraphChain } from '@/core/types';
import type { LayoutEnv } from '@/editor/presets/layout-env';
import { walkthroughGraph } from '@/editor/presets/layout-walkthrough';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';

// A walkthrough cursor with no track and `synthesize: true` is made from the focus steps and drawn by the same plan as
// a recorded one; a recorded track wins; without the key nothing changes.

const SIZE = { w: 1024, h: 768 };
const GEOMETRY = { padding: 32, top: 152, bottom: 124, letterbox: '#0c0d11' };
const STEPS = [
  { at: 1, rect: { x: 100, y: 100, w: 200, h: 100 } },
  { at: 3, rect: { x: 600, y: 400, w: 200, h: 100 } },
  { at: 5 },
];
const TRACK = {
  version: 1,
  size: [1024, 768],
  events: [
    { t: 0.2, x: 100, y: 100, type: 'move' },
    { t: 1, x: 500, y: 300, type: 'move' },
  ],
};

function layout(cursor: Record<string, unknown> | undefined, extra: Record<string, unknown> = {}) {
  return WalkthroughLayoutSchema.parse({
    type: 'walkthrough',
    source: 'capture.webm',
    geometry: GEOMETRY,
    focus: { style: 'highlight', steps: STEPS },
    ...(cursor && { cursor }),
    ...extra,
  });
}

function env(overrides: Partial<LayoutEnv> = {}): LayoutEnv & { warnings: string[] } {
  const warnings: string[] = [];

  return {
    width: 1280,
    height: 720,
    fps: 30,
    duration: 8,
    self: 'walkthrough',
    sections: [],
    sizes: [SIZE],
    input: (key) => `input:${key}`,
    color: (c) => c,
    warn: (message: string) => warnings.push(message),
    warnings,
    ...overrides,
  };
}

const drawn = (chains: FilterGraphChain[]) => chains.some((chain) => chain.inputs?.includes('wlk_cur'));
const rings = (chains: FilterGraphChain[]) => JSON.stringify(chains).includes('wlk_rs0');

describe('walkthrough cursor synthesis', () => {
  it('accepts a cursor with no track only when it synthesizes', () => {
    expect(WalkthroughLayoutSchema.safeParse(layout({ synthesize: true })).success).toBe(true);
    expect(WalkthroughLayoutSchema.safeParse({ type: 'walkthrough', source: 'c.webm', cursor: {} }).success).toBe(
      false
    );
    expect(
      WalkthroughLayoutSchema.safeParse({ type: 'walkthrough', source: 'c.webm', cursor: { synthesize: false } })
        .success
    ).toBe(false);
  });

  it('draws a cursor, with its ripple, from the steps alone', () => {
    const chains = walkthroughGraph(layout({ synthesize: true }), env());

    expect(drawn(chains)).toBe(true);
    expect(rings(chains)).toBe(true);
  });

  it('ignores the recorder offset, which lines up a recorded track only', () => {
    const plain = walkthroughGraph(layout({ synthesize: true }), env());

    expect(walkthroughGraph(layout({ synthesize: true, offset: -0.04 }), env())).toEqual(plain);
  });

  it('is deterministic', () => {
    const a = walkthroughGraph(layout({ synthesize: true }), env());
    const b = walkthroughGraph(layout({ synthesize: true }), env());

    expect(a).toEqual(b);
  });

  it('draws under the zoom focus too', () => {
    const zoom = layout({ synthesize: true }, { focus: { style: 'zoom', steps: STEPS } });

    expect(drawn(walkthroughGraph(zoom, env()))).toBe(true);
  });

  it('lets a recorded track win over the synthesis', () => {
    const recorded = walkthroughGraph(layout({ track: TRACK }), env());
    const both = walkthroughGraph(layout({ track: TRACK, synthesize: true }), env());

    expect(both).toEqual(recorded);
  });

  it('changes nothing when the key is absent or false', () => {
    const plain = walkthroughGraph(layout({ track: TRACK }), env());

    expect(walkthroughGraph(layout({ track: TRACK, synthesize: false }), env())).toEqual(plain);
    expect(drawn(walkthroughGraph(layout(undefined), env()))).toBe(false);
  });

  it('draws nothing, and says so, when the capture size is unknown', () => {
    const e = env({ sizes: [] });
    const chains = walkthroughGraph(layout({ synthesize: true }), e);

    expect(drawn(chains)).toBe(false);
    expect(e.warnings.join('\n')).toContain('cursor_unavailable');
  });

  it('draws nothing without a focus step to follow, and says so', () => {
    const e = env();
    const bare = WalkthroughLayoutSchema.parse({
      type: 'walkthrough',
      source: 'capture.webm',
      geometry: GEOMETRY,
      cursor: { synthesize: true },
    });

    expect(drawn(walkthroughGraph(bare, e))).toBe(false);
    expect(e.warnings.join('\n')).toContain('cursor_unavailable');
  });

  it('stays hidden when visible is false', () => {
    expect(drawn(walkthroughGraph(layout({ synthesize: true, visible: false }), env()))).toBe(false);
  });
});
