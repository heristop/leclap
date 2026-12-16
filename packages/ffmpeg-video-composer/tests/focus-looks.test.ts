import { describe, expect, it } from 'vitest';
import { FOCUS_LOOK_PRESETS, ignoredByClassic, resolveFocusLook } from '@/schemas/focus-looks';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';

// The spotlight looks of a walkthrough focus: a preset gives every value, an explicit key adjusts one of them.

function focus(extra: Record<string, unknown>) {
  const layout = WalkthroughLayoutSchema.parse({
    type: 'walkthrough',
    source: 'capture.webm',
    focus: { style: 'spotlight', steps: [{ at: 0, rect: { x: 0, y: 0, w: 10, h: 10 } }], ...extra },
  });

  return layout.focus as NonNullable<typeof layout.focus>;
}

describe('focus looks', () => {
  it('defaults to classic, the spotlight as it always was', () => {
    const look = resolveFocusLook(focus({}));

    expect(look.look).toBe('classic');
    expect(look.dim).toBe(0.5);
    expect(look.desaturate).toBe(0);
  });

  it('resolves each preset to its values', () => {
    expect(resolveFocusLook(focus({ look: 'soft' }))).toMatchObject({
      dim: 0.3,
      desaturate: 0.85,
      radius: 0,
      feather: 0,
      glide: true,
      settle: 0,
      ring: { width: 0 },
      lift: { scale: 1, shadow: 0 },
    });
    expect(resolveFocusLook(focus({ look: 'rounded' }))).toMatchObject({
      dim: 0.3,
      desaturate: 0.85,
      radius: 14,
      feather: 10,
      glide: true,
      settle: 0.4,
      ring: { width: 0 },
    });
    expect(resolveFocusLook(focus({ look: 'ring' }))).toMatchObject({
      radius: 14,
      settle: 0.4,
      ring: { width: 2, color: '#7C83FD', glow: 0.55, delay: 0.08 },
      lift: { scale: 1, shadow: 0 },
    });
    expect(resolveFocusLook(focus({ look: 'lift' }))).toMatchObject({
      radius: 14,
      settle: 0.6,
      ring: { width: 2 },
      lift: { scale: 1.02, shadow: 0.35 },
    });
  });

  it('lets an explicit key win over the preset, one value at a time', () => {
    const look = resolveFocusLook(focus({ look: 'rounded', dim: 0.45, radius: 20, settle: 0, ring: { width: 3 } }));

    expect(look).toMatchObject({ dim: 0.45, radius: 20, settle: 0, feather: 10, desaturate: 0.85 });
    // A ring key keeps the preset's other ring values.
    expect(look.ring).toEqual({ width: 3, color: '#7C83FD', glow: 0.55, delay: 0.08 });
  });

  it('keeps every preset inside the bounds the schema accepts', () => {
    for (const [name, preset] of Object.entries(FOCUS_LOOK_PRESETS)) {
      expect(() => focus({ look: name, ...preset, ring: preset.ring, lift: preset.lift })).not.toThrow();
    }
  });

  it('refuses values out of their bounds', () => {
    expect(() => focus({ look: 'glow' })).toThrow();
    expect(() => focus({ radius: 41 })).toThrow();
    expect(() => focus({ feather: 31 })).toThrow();
    expect(() => focus({ desaturate: 1.2 })).toThrow();
    expect(() => focus({ settle: 1.5 })).toThrow();
    expect(() => focus({ ring: { width: 9 } })).toThrow();
    expect(() => focus({ lift: { scale: 1.1 } })).toThrow();
    expect(() => focus({ lift: { shadow: -0.1 } })).toThrow();
  });

  it('names the keys classic ignores, so the render can say so', () => {
    expect(ignoredByClassic(focus({ dim: 0.4 }))).toEqual([]);
    expect(ignoredByClassic(focus({ radius: 8, settle: 0.2 }))).toEqual(['radius', 'settle']);
    expect(ignoredByClassic(focus({ look: 'rounded', radius: 8 }))).toEqual([]);
    // An empty ring or lift (a partial passing nulls) sets nothing.
    expect(ignoredByClassic(focus({ ring: {}, lift: {} }))).toEqual([]);
  });
});
