import { describe, expect, it } from 'vitest';
import type { FilterGraphChain } from '@/core/types';
import type { LayoutEnv } from '@/editor/presets/layout';
import { ComparisonLayoutSchema, type ComparisonLayout } from '@/schemas/layout.schemas';
import { comparisonRects, containFit, revealRect, type Size } from '@/core/layout/comparison-geometry';
import { wipeBox } from '@/core/layout/comparison-wipe-options';
import { comparisonGraph } from '@/editor/presets/layout-comparison';
import { parseTraceUrl } from '@/editor/presets/path-raster';
import { evaluateExpr } from '@/services/geometry/drawtext-expr';

// The wipe runs on the capture's fitted area, not on the letterboxed pane: both panes are cropped to the fit box,
// the edge, divider, shadow and handle span the box, and the result is padded back into the pane.

const FRAME = { w: 1280, h: 720 };
const AT = 1.5;
const SWEEP = 0.8;
const CAPTURE: Size = { w: 1280, h: 720 };

function layout(wipe?: Record<string, unknown>, overrides: Record<string, unknown> = {}): ComparisonLayout {
  return ComparisonLayoutSchema.parse({
    type: 'comparison',
    reveal: 'wipe',
    orientation: 'landscape',
    duration: 4,
    hold: { at: AT, for: 2.4 },
    panes: [{ source: 'a.webm' }, { source: 'b.webm' }],
    ...(wipe ? { wipe } : {}),
    ...overrides,
  });
}

type TestEnv = LayoutEnv & { inputs: Partial<Record<string, string>> };

function env(sizes: Size[] = [CAPTURE, CAPTURE]): TestEnv {
  const inputs: Partial<Record<string, string>> = {};

  return {
    width: FRAME.w,
    height: FRAME.h,
    fps: 30,
    duration: 6.4,
    self: 'cmp',
    sections: [],
    sizes,
    input: (key, source) => {
      inputs[key] = 'url' in source ? source.url : '';

      return `input:${key}`;
    },
    color: (c) => c.replace('#', '0x'),
    inputs,
  };
}

const R = revealRect(comparisonRects(layout(undefined, { reveal: undefined }), FRAME, 'landscape'));
const B = wipeBox(R, containFit(CAPTURE, R), false);
const values = (chains: FilterGraphChain[], type: string) =>
  chains.flatMap((chain) => chain.filters.filter((f) => f.type === type).map((f) => String(f.value ?? '')));
const quoted = (value: string, key: string) => new RegExp(`${key}='([^']*)'`).exec(value)?.[1] ?? '';
const edgeCrop = (chains: FilterGraphChain[]) => values(chains, 'crop').find((v) => v.includes('floor(')) ?? '';
const at = (expr: string, t: number) => evaluateExpr(expr, { t }) ?? Number.NaN;
const boxCrop = `w=${B.w}:h=${B.h}:x=${B.x}:y=${B.y}`;

describe('wipeBox', () => {
  it('is the fit rounded out to even pixels, or the whole pane', () => {
    const pane = { w: 1216, h: 444 };

    expect(wipeBox(pane, { scale: 1, w: 790, h: 444, x: 213, y: 0 }, false)).toEqual({ x: 212, y: 0, w: 792, h: 444 });
    expect(wipeBox(pane, { scale: 1, w: 1216, h: 300, x: 0, y: 71 }, false)).toEqual({ x: 0, y: 70, w: 1216, h: 302 });
    expect(wipeBox(pane, null, false)).toEqual({ x: 0, y: 0, w: 1216, h: 444 });
    expect(wipeBox(pane, { scale: 1, w: 790, h: 444, x: 213, y: 0 }, true)).toEqual({ x: 0, y: 0, ...pane });
  });

  it('the test capture is pillarboxed in the wipe pane', () => {
    expect(B.w).toBeLessThan(R.w);
    expect(B.x % 2).toBe(0);
  });
});

describe('the wipe on the fitted area', () => {
  it.each([
    ['right', 'x', B.w, 0],
    ['left', 'x', 0, B.w],
    ['bottom', 'y', B.h, 0],
    ['top', 'y', 0, B.h],
  ] as const)(
    'from %s: both panes are cropped to the box, the edge spans it, the pane is padded back',
    (from, axis, start, end) => {
      const chains = comparisonGraph(layout({ from }), env());
      const edge = quoted(edgeCrop(chains), axis);

      expect(values(chains, 'crop').filter((v) => v === boxCrop)).toHaveLength(2);
      expect([at(edge, AT), at(edge, AT + SWEEP)]).toEqual([start, end]);
      expect(values(chains, 'pad')).toContain(`${R.w}:${R.h}:${B.x}:${B.y}:0x000000`);
      const size = axis === 'x' ? `2x${B.h}` : `${B.w}x2`;

      expect(values(chains, 'color').some((v) => v.includes(`@0.9:s=${size}:`))).toBe(true);
    }
  );

  it('a pane that zooms its letterbox (focus frame "pane") keeps the whole-pane sweep', () => {
    const chains = comparisonGraph(layout(undefined, { focus: { rect: [0, 0, 640, 360], frame: 'pane' } }), env());

    expect(values(chains, 'crop')).not.toContain(boxCrop);
    expect(at(quoted(edgeCrop(chains), 'x'), AT)).toBe(R.w);
  });

  it('covered panes fill the pane: the whole-pane sweep', () => {
    const chains = comparisonGraph(
      layout(undefined, {
        panes: [
          { source: 'a.webm', fit: 'cover' },
          { source: 'b.webm', fit: 'cover' },
        ],
      }),
      env()
    );

    expect(at(quoted(edgeCrop(chains), 'x'), AT)).toBe(R.w);
  });
});

describe('the wipe chrome on the box', () => {
  it('a dark keyline either side of the divider, laid under it', () => {
    const chains = comparisonGraph(layout(), env());
    const keyline = chains.find((c) =>
      c.filters.some((f) => f.type === 'color' && String(f.value).startsWith('c=0x000000@0.25:'))
    );
    const under = chains.find((c) => c.inputs?.[1] === keyline?.outputs?.[0]);
    const divider = chains.find((c) => c.inputs?.[1] === 'cmp_wd');

    expect(String(keyline?.filters[0].value)).toContain(`:s=4x${B.h}:`);
    expect(divider?.inputs?.[0]).toBe(under?.outputs?.[0]);
  });

  it('the knob stays whole inside the box at both ends of the sweep, and sits a third of the way across', () => {
    const e = env();
    const chains = comparisonGraph(layout({ handle: true }), e);
    const ride = chains.find((c) => c.inputs?.[1] === 'cmp_wh');
    const value = String(ride?.filters[0].value ?? '');
    const box = parseTraceUrl(e.inputs.cmp_wipe_handle_chevrons ?? '')?.w ?? 0;
    const x = quoted(value, 'x');

    expect(at(x, AT)).toBe(B.w - box);
    expect(at(x, AT + SWEEP)).toBe(0);
    expect(at(x, AT + SWEEP / 2) + box / 2).toBe(B.w / 2);
    expect(value).toContain(`:y=${Math.round(B.h / 3 - box / 2)}:`);
  });
});

describe('the knob stays on the line', () => {
  it('fades in once the edge is clear of the start and out before it reaches the end, attached in between', () => {
    for (const ease of ['in-out', 'out', 'linear']) {
      const e = env();
      const chains = comparisonGraph(layout({ handle: true, ease }), e);
      const box = parseTraceUrl(e.inputs.cmp_wipe_handle_chevrons ?? '')?.w ?? 0;
      const ride = String(chains.find((c) => c.inputs?.[1] === 'cmp_wh')?.filters[0].value ?? '');
      const fades = (chains.find((c) => c.outputs?.includes('cmp_wh'))?.filters ?? [])
        .filter((f) => f.type === 'fade')
        .map((f) => String(f.value));
      const field = (fade: string, key: string) => Number(new RegExp(`${key}=([\\d.]+)`).exec(fade)?.[1]);
      const shown = field(fades[0], 'st');
      const gone = field(fades[1], 'st') + field(fades[1], 'd');
      const edge = quoted(edgeCrop(chains), 'x');
      const knob = quoted(ride, 'x');

      expect(shown).toBeGreaterThan(AT);
      expect(gone).toBeLessThan(AT + SWEEP);

      for (let t = shown; t <= gone; t += 1 / 60) expect(at(knob, t) + box / 2).toBe(at(edge, t));
    }
  });
});

describe('the wipe pills', () => {
  const pillX = (from: string, label: string) => {
    const l = layout(
      { from },
      {
        panes: [
          { source: 'a.webm', label: 'BEFORE' },
          { source: 'b.webm', label: 'AFTER' },
        ],
      }
    );
    const texts = comparisonGraph(l, env()).flatMap((c) => c.filters.filter((f) => f.type === 'drawtext'));
    const text = texts.find((f) => JSON.stringify(f.values ?? {}).includes(label));

    return Number(/^'?(\d+)/.exec(String(text?.values?.x ?? ''))?.[1]);
  };

  it('the AFTER pill sits on the side the after enters from', () => {
    expect(pillX('right', 'AFTER')).toBeGreaterThan(pillX('right', 'BEFORE'));
    expect(pillX('left', 'AFTER')).toBeLessThan(pillX('left', 'BEFORE'));
  });
});
