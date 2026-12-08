import { describe, expect, it } from 'vitest';
import { captureRect, redactMatches, redactRects, withCapturedRedact, withCapturedRect } from '@/services/capture';

const RECT = { x: 20, y: 20, w: 40, h: 40 };
const content = {
  ticket: 'T-1',
  viewports: [{ name: 'mobile', sides: [{ capture: 'a.webm' }, { capture: 'b.webm' }] }],
};

describe('capture-rects', () => {
  it('turns a bounding box into a capture rect at the recording scale', () => {
    expect(captureRect({ x: 100.4, y: 20.6, width: 50.2, height: 10 }, 1)).toEqual({ x: 100, y: 20, w: 51, h: 11 });
    expect(captureRect({ x: 10, y: 10, width: 20, height: 20 }, 2)).toEqual(RECT);
  });

  it('writes the rect as the side highlight, and as the zoom on request, without touching the input', () => {
    const after = withCapturedRect(content, { viewport: 'mobile', side: 1, rect: RECT, focus: 'zoom' });

    expect(after.viewports[0].sides[1].highlight).toEqual(RECT);
    expect(after.viewports[0].zoom).toEqual(RECT);
    expect(content.viewports[0].sides[1]).not.toHaveProperty('highlight');
  });

  it('clears a side highlight left by an earlier run when no rect is given', () => {
    const marked = withCapturedRect(content, { viewport: 'mobile', side: 1, rect: RECT, focus: 'zoom' });
    const cleared = withCapturedRect(marked, { viewport: 'mobile', side: 1, rect: null });

    expect(cleared.viewports[0].sides[1]).not.toHaveProperty('highlight');
    expect(cleared.viewports[0].zoom).toEqual(RECT);
    expect(marked.viewports[0].sides[1].highlight).toEqual(RECT);
  });

  it('writes the rect as the spotlight on request', () => {
    const after = withCapturedRect(content, { viewport: 'mobile', side: 1, rect: RECT, focus: 'spotlight' });

    expect(after.viewports[0].spotlight).toEqual(RECT);
    expect(after.viewports[0]).not.toHaveProperty('zoom');
  });

  it('turns bounding boxes into redact rects at the recording scale, clamped to the capture', () => {
    const { rects, warnings } = redactRects(
      [
        { x: 10.4, y: 20, width: 100, height: 30 },
        { x: 1270, y: 700, width: 50, height: 50 },
      ],
      2,
      { width: 2560, height: 1440 }
    );

    expect(rects).toEqual([
      { x: 20, y: 40, w: 201, h: 60 },
      { x: 2540, y: 1400, w: 20, h: 40 },
    ]);
    expect(warnings).toEqual([]);
  });

  it('drops a redact box fully off the capture with a warning', () => {
    const off = redactRects([{ x: 5000, y: 0, width: 5, height: 5 }], 1, { width: 1280, height: 720 });

    expect(off.rects).toEqual([]);
    expect(off.warnings).toHaveLength(1);
  });

  it('throws on a ninth redact rect, naming the selectors and the count', () => {
    const boxes = Array.from({ length: 9 }, (_, index) => ({ x: index * 10, y: 0, width: 5, height: 5 }));
    const capture = { width: 1280, height: 720 };

    expect(redactRects(boxes.slice(0, 8), 1, capture, ['.card']).rects).toHaveLength(8);
    expect(() => redactRects(boxes, 1, capture, ['.card', '#email'])).toThrow(
      /9 regions match \.card, #email, but redact takes 8.*narrow the selector/
    );
  });

  it('throws naming every selector that matched nothing visible, even when another matched', () => {
    const capture = { width: 1280, height: 720 };
    const seen = { x: 10, y: 10, width: 5, height: 5 };
    const offCapture = { x: 5000, y: 0, width: 5, height: 5 };

    const ok = redactMatches(
      [
        { selector: '#email', boxes: [seen] },
        { selector: '.token', boxes: [seen, seen] },
      ],
      1,
      capture
    );

    expect(ok.rects).toHaveLength(3);
    expect(() =>
      redactMatches(
        [
          { selector: '#email', boxes: [seen] },
          { selector: '.tokne', boxes: [] },
          { selector: '.hidden', boxes: [offCapture] },
        ],
        1,
        capture
      )
    ).toThrow(/matched nothing visible.*\.tokne.*\.hidden/);
  });

  it('keeps the ninth-rect refusal across selectors', () => {
    const boxes = Array.from({ length: 5 }, (_, index) => ({ x: index * 10, y: 0, width: 5, height: 5 }));

    expect(() =>
      redactMatches(
        [
          { selector: '.a', boxes },
          { selector: '.b', boxes },
        ],
        1,
        { width: 1280, height: 720 }
      )
    ).toThrow(/10 regions match \.a, \.b/);
  });

  it('writes the redact list on a side and clears it when none is given', () => {
    const rects = [RECT, { x: 100, y: 100, w: 10, h: 10 }];
    const written = withCapturedRedact(content, { viewport: 'mobile', side: 0, rects });
    const cleared = withCapturedRedact(written, { viewport: 'mobile', side: 0, rects: [] });

    expect(written.viewports[0].sides[0].redact).toEqual(rects);
    expect(content.viewports[0].sides[0]).not.toHaveProperty('redact');
    expect(cleared.viewports[0].sides[0]).not.toHaveProperty('redact');
    expect(() => withCapturedRedact(content, { viewport: 'tablet', side: 0, rects })).toThrow(
      'pr/content.json has no viewport named tablet'
    );
  });

  it('refuses a viewport the content does not list', () => {
    expect(() => withCapturedRect(content, { viewport: 'tablet', side: 0, rect: RECT })).toThrow(
      'pr/content.json has no viewport named tablet'
    );
  });

  it('floors the origin and ceils the far edges before scaling', () => {
    expect(captureRect({ x: 10.4, y: 5.6, width: 20.2, height: 9.9 }, 2)).toEqual({ x: 20, y: 11, w: 42, h: 20 });
  });

  it('refuses nine regions in redactMatches', () => {
    const boxes = Array.from({ length: 9 }, (_, index) => ({ x: index * 10, y: 0, width: 5, height: 5 }));

    expect(() => redactMatches([{ selector: '.card', boxes }], 1, { width: 1280, height: 720 })).toThrow(
      /9 regions match/
    );
  });
});
