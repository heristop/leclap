import { describe, expect, it } from 'vitest';
import { captureChecks, captureScale, type CaptureProbe } from '../src/capture-size';

type Rect = { x: number; y: number; w: number; h: number };

function item(name: string, size: { width?: number; height?: number }, extra: Record<string, unknown> = {}) {
  return {
    name,
    ...size,
    ...extra,
    sides: [{ capture: `raw/${name}-before.webm` }, { capture: `raw/${name}-after.webm` }],
  };
}

function withHighlight(viewport: ReturnType<typeof item>, rect: Rect) {
  return { ...viewport, sides: [{ ...viewport.sides[0], highlight: rect }, viewport.sides[1]] };
}

function sized(width: number, height: number): CaptureProbe {
  return async () => ({ width, height });
}

describe('capture size', () => {
  it('warns when a walkthrough capture is shorter than its clip', async () => {
    const walk = (extra: Record<string, unknown>, side: Record<string, unknown> = {}) => ({
      name: 'desktop',
      mode: 'walkthrough',
      ...extra,
      sides: [{ capture: 'raw/desktop.webm', ...side }],
    });
    const lasting =
      (duration: number): CaptureProbe =>
      async () => ({ width: 1280, height: 720, duration });
    const short = await captureChecks([walk({ clipSeconds: 6 }, { trim: 1 })], [], lasting(5));

    expect(short.errors).toEqual([]);
    expect(short.warnings).toHaveLength(1);
    expect(short.warnings[0]).toMatchObject({
      path: 'viewports[0].sides[0].capture',
      code: 'walkthrough_capture_too_short',
    });
    expect(short.warnings[0].message).toContain('5s');
    expect(short.warnings[0].message).toContain('7s');
    // The clip defaults to 6 s; a long enough capture, a compare viewport or an unknown length say nothing.
    expect((await captureChecks([walk({})], [], lasting(5))).warnings).toHaveLength(1);
    expect((await captureChecks([walk({ clipSeconds: '0:04' })], [], lasting(5))).warnings).toEqual([]);
    expect((await captureChecks([walk({ clipSeconds: 6 }, { trim: 1 })], [], lasting(7))).warnings).toEqual([]);
    expect((await captureChecks([{ ...walk({}), mode: 'compare' }], [], lasting(1))).warnings).toEqual([]);
    expect((await captureChecks([walk({})], [], sized(1280, 720))).warnings).toEqual([]);
    // A length the engine could not read either is not guessed.
    expect((await captureChecks([walk({ clipSeconds: 'soon' })], [], lasting(1))).warnings).toEqual([]);
    expect((await captureChecks([walk({}, { trim: 'later' })], [], lasting(1))).warnings).toEqual([]);

    // The captures whose length was compared, short or not, and only those.
    const measured = new Set<string>();

    await captureChecks([walk({ clipSeconds: 6 })], [], lasting(7), measured);
    expect([...measured]).toEqual(['raw/desktop.webm']);

    const unread = new Set<string>();

    await captureChecks([walk({ clipSeconds: 'soon' })], [], lasting(1), unread);
    await captureChecks([walk({})], [], sized(1280, 720), unread);
    expect(unread.size).toBe(0);
  });

  it('refuses a capture that is not the size of its viewport', async () => {
    const found = await captureChecks([item('mobile', { width: 393, height: 851 })], [], sized(1280, 720));

    expect(found.errors[0]).toMatchObject({ path: 'viewports[0].sides[0].capture', code: 'capture_size_mismatch' });
    expect(found.errors[0].message).toContain('1280×720');
    expect(found.errors[0].message).toContain('393×851');
    expect(found.errors[0].hint).toBe('Record at 393×851 (or a multiple of it up to 4×, for a HiDPI capture).');
  });

  it('accepts a HiDPI capture with no key, rounded to even', async () => {
    expect((await captureChecks([item('mobile', { width: 393, height: 851 })], [], sized(1180, 2554))).errors).toEqual(
      []
    );
    expect(captureScale({ width: 1180, height: 2554 }, { width: 393, height: 851 })).toBeCloseTo(3, 2);
    expect(captureScale({ width: 1280, height: 720 }, { width: 1440, height: 900 })).toBeNull();
    expect(captureScale({ width: 392, height: 850 }, { width: 393, height: 851 })).not.toBeNull();
    expect(captureScale({ width: 2000, height: 4000 }, { width: 393, height: 851 })).toBeNull();
  });

  it('reads the size from the project viewport of the same name, the item winning', async () => {
    const project = [{ name: 'desktop', width: 1440, height: 900 }];
    const found = await captureChecks([item('desktop', {})], project, sized(1280, 720));

    expect(found.errors).toHaveLength(2);
    expect(
      (await captureChecks([item('desktop', { width: 1280, height: 720 })], project, sized(1280, 720))).errors
    ).toEqual([]);
  });

  it('checks nothing when no size is declared, or a capture cannot be probed', async () => {
    expect(await captureChecks([item('desktop', {})], [], sized(1280, 720))).toEqual({ errors: [], warnings: [] });
    const unread = await captureChecks([item('desktop', { width: 10, height: 10 })], [], async () => null);

    expect(unread.errors).toEqual([]);
    expect(unread.warnings.map((w) => [w.code, w.severity, w.path])).toEqual([
      ['capture_not_probed', 'info', 'viewports[0].sides[0].capture'],
      ['capture_not_probed', 'info', 'viewports[0].sides[1].capture'],
    ]);
    expect(unread.warnings[0].message).toContain('raw/desktop-before.webm');
  });

  it('probes each capture file once', async () => {
    const seen: string[] = [];
    const probe: CaptureProbe = async (file) => {
      seen.push(file);

      return { width: 1280, height: 720 };
    };

    await captureChecks([item('desktop', {}), item('desktop', {})], [], probe);

    expect(seen).toHaveLength(2);
    seen.length = 0;
    const twin = { name: 'a', sides: [{ capture: 'x.webm' }, { capture: 'x.webm' }] };

    await captureChecks([twin], [], probe);

    expect(seen).toEqual(['x.webm']);
  });

  it('says when a rect runs past the capture, in capture pixels', async () => {
    const found = await captureChecks(
      [withHighlight(item('desktop', {}), { x: 1200, y: 0, w: 200, h: 80 })],
      [],
      sized(1280, 720)
    );

    expect(found.warnings).toContainEqual(
      expect.objectContaining({ code: 'evidence_rect_outside_capture', path: 'viewports[0].sides[0].highlight' })
    );
    expect(found.warnings[0].hint).toBe(
      'The capture is 1280×720: rects are in capture pixels, not CSS pixels (multiply by the device pixel ratio).'
    );
    expect(found.errors).toEqual([]);
  });

  it('accepts one side, and checks a highlight on it like any other', async () => {
    const tour = {
      name: 'tour',
      width: 1280,
      height: 720,
      sides: [{ capture: 'raw/tour.webm', highlight: { x: 1200, y: 0, w: 200, h: 80 } }],
    };
    const found = await captureChecks([tour], [], sized(1280, 720));

    expect(found.errors).toEqual([]);
    expect(found.warnings.map((warning) => [warning.code, warning.path])).toEqual([
      ['evidence_rect_outside_capture', 'viewports[0].sides[0].highlight'],
    ]);
    expect((await captureChecks([tour], [], sized(640, 480))).errors.map((error) => error.path)).toEqual([
      'viewports[0].sides[0].capture',
    ]);
  });

  it('checks the zoom and the spotlight of a viewport too', async () => {
    const viewport = item(
      'desktop',
      {},
      { zoom: { x: 0, y: 700, w: 100, h: 50 }, spotlight: { x: 0, y: 0, w: 10, h: 10 } }
    );
    const found = await captureChecks([viewport], [], sized(1280, 720));

    expect(found.warnings.map((warning) => warning.path)).toEqual(['viewports[0].zoom']);
  });

  it('a step focus past the capture warns evidence_rect_outside_capture', async () => {
    const tour = {
      name: 'tour',
      mode: 'walkthrough',
      sides: [{ capture: 'raw/tour.webm' }],
      steps: [
        { at: 1, text: 'Inside', focus: { x: 10, y: 10, w: 100, h: 100 } },
        { at: 3, text: 'Past it', focus: { x: 1200, y: 10, w: 200, h: 100 } },
        { at: 5, text: 'No focus' },
      ],
    };
    const found = await captureChecks([tour], [], sized(1280, 720));

    expect(found.errors).toEqual([]);
    expect(found.warnings.map((warning) => [warning.code, warning.path])).toEqual([
      ['evidence_rect_outside_capture', 'viewports[0].steps[1].focus'],
    ]);
  });

  it('gives a capture with a size error no rect warning', async () => {
    const viewport = withHighlight(item('mobile', { width: 393, height: 851 }), { x: 0, y: 0, w: 2000, h: 80 });
    const found = await captureChecks([viewport], [], sized(1280, 720));

    expect(found.errors).toHaveLength(2);
    expect(found.warnings).toEqual([]);
  });

  it('refuses a redact rect that is not fully inside the capture, and says which one', async () => {
    const viewport = item('desktop', {});
    const side = {
      ...viewport.sides[0],
      redact: [
        { x: 0, y: 0, w: 100, h: 40 },
        { x: 1200, y: 10, w: 100, h: 40 },
        { x: 10, y: 700, w: 20, h: 40 },
      ],
    };
    const found = await captureChecks([{ ...viewport, sides: [side, viewport.sides[1]] }], [], sized(1280, 720));

    expect(found.errors.map((error) => [error.code, error.path])).toEqual([
      ['evidence_redact_outside_capture', 'viewports[0].sides[0].redact[1]'],
      ['evidence_redact_outside_capture', 'viewports[0].sides[0].redact[2]'],
    ]);
    expect(found.errors[0].hint).toContain('1280×720');
    expect(found.warnings).toEqual([]);
  });

  it('refuses a closeUp that leaves its capture: the render would stop on it', async () => {
    const viewport = item('desktop', {});
    const sides = viewport.sides.map((side, index) => ({
      ...side,
      closeUp: { x: 1000 + index * 200, y: 0, w: 200, h: 80 },
    }));
    const found = await captureChecks([{ ...viewport, sides }], [], sized(1280, 720));

    expect(found.errors.map((error) => [error.code, error.path])).toEqual([
      ['evidence_close_up_outside_capture', 'viewports[0].sides[1].closeUp'],
    ]);
    expect(found.warnings).toEqual([]);
  });

  it('accepts a redact rect inside the capture, edge to edge', async () => {
    const viewport = item('desktop', {});
    const side = { ...viewport.sides[0], redact: [{ x: 0, y: 0, w: 1280, h: 720 }] };

    expect(await captureChecks([{ ...viewport, sides: [side, viewport.sides[1]] }], [], sized(1280, 720))).toEqual({
      errors: [],
      warnings: [],
    });
  });

  it('keeps a highlight past the capture a warning next to a redact error', async () => {
    const viewport = item('desktop', {});
    const side = {
      ...viewport.sides[0],
      highlight: { x: 1200, y: 0, w: 200, h: 80 },
      redact: [{ x: 1200, y: 0, w: 200, h: 80 }],
    };
    const found = await captureChecks([{ ...viewport, sides: [side, viewport.sides[1]] }], [], sized(1280, 720));

    expect(found.errors.map((error) => error.code)).toEqual(['evidence_redact_outside_capture']);
    expect(found.warnings.map((warning) => warning.code)).toEqual(['evidence_rect_outside_capture']);
  });

  it('gives a capture with a size error no redact error', async () => {
    const viewport = item('mobile', { width: 393, height: 851 });
    const side = { ...viewport.sides[0], redact: [{ x: 0, y: 0, w: 2000, h: 80 }] };
    const found = await captureChecks([{ ...viewport, sides: [side, viewport.sides[1]] }], [], sized(1280, 720));

    expect(found.errors.map((error) => error.code)).toEqual(['capture_size_mismatch', 'capture_size_mismatch']);
  });

  it('probes at most four captures at a time', async () => {
    let running = 0;
    let peak = 0;
    const probe: CaptureProbe = async () => {
      peak = Math.max(peak, ++running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;

      return { width: 1, height: 1 };
    };
    const many = Array.from({ length: 6 }, (_, index) => item(`v${index}`, {}));

    await captureChecks(many, [], probe);

    expect(peak).toBe(4);
  });

  it('stays silent on the quick-start content', async () => {
    const minimal = [
      {
        name: 'desktop',
        sides: [
          { capture: 'raw/before.webm', pane: { title: 'A link nobody sees' } },
          { capture: 'raw/after.webm', pane: { title: 'One obvious button' } },
        ],
      },
    ];

    expect(await captureChecks(minimal, [], sized(1280, 720))).toEqual({ errors: [], warnings: [] });
  });
});
