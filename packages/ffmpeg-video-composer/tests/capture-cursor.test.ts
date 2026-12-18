import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CURSOR_TRACK_VERSION } from '@/schemas/layout-cursor.schemas';
import {
  cursorEvent,
  cursorKindOf,
  cursorTrack,
  pageCursorAt,
  recordCursor,
  withCapturedCursor,
} from '@/services/capture';

const content = {
  ticket: 'T-1',
  viewports: [{ name: 'desktop', mode: 'walkthrough', sides: [{ capture: 'raw/desktop-after.webm' }] }],
};

// A Playwright page stand-in: records every mouse call with the clock at that moment.
function fakePage(clock: { now: number }, step = 0.01) {
  const calls: Array<[string, ...number[]]> = [];
  const mouse = {
    move: async (x: number, y: number) => {
      clock.now += step * 1000;
      calls.push(['move', x, y]);
    },
    down: async () => {
      clock.now += step * 1000;
      calls.push(['down']);
    },
    up: async () => {
      clock.now += step * 1000;
      calls.push(['up']);
    },
  };

  return {
    page: {
      mouse,
      waitForTimeout: async (ms: number) => {
        clock.now += ms;
      },
    },
    calls,
  };
}

describe('capture-cursor', () => {
  it('turns a pointer position in CSS px into a track event in capture px, to a tenth of a pixel and a millisecond', () => {
    expect(cursorEvent(1.23456, 100.04, 20.06, 'move', 2)).toEqual({ t: 1.235, x: 200.1, y: 40.1, type: 'move' });
    expect(cursorEvent(0, 10, 10, 'down', 1)).toEqual({ t: 0, x: 10, y: 10, type: 'down' });
  });

  it('writes a versioned track with its capture size', () => {
    const events = [cursorEvent(0.5, 10, 20, 'move', 1)];

    expect(cursorTrack({ width: 1024, height: 768 }, events)).toEqual({
      version: CURSOR_TRACK_VERSION,
      size: [1024, 768],
      events,
    });
  });

  it('refuses a track past 5000 events, which the engine would refuse too', () => {
    const events = Array.from({ length: 5001 }, (_, i) => cursorEvent(i / 100, 1, 1, 'move', 1));

    expect(() => cursorTrack({ width: 10, height: 10 }, events)).toThrow(/5000/);
  });

  it('records each step of a move, then the press and release of a click, on the capture clock', async () => {
    const clock = { now: 1000 };
    const { page, calls } = fakePage(clock);
    const cursor = recordCursor(page, { size: { width: 800, height: 600 }, now: () => clock.now });

    await cursor.move(0, 0);
    await cursor.move(100, 50, { steps: 2 });
    await cursor.click({ x: 100, y: 50 }, { hold: 80 });

    const { events, size } = cursor.track();

    expect(size).toEqual([800, 600]);
    expect(calls).toEqual([['move', 0, 0], ['move', 50, 25], ['move', 100, 50], ['down'], ['up']]);
    expect(events).toEqual([
      { t: 0.01, x: 0, y: 0, type: 'move' },
      { t: 0.02, x: 50, y: 25, type: 'move' },
      { t: 0.03, x: 100, y: 50, type: 'move' },
      { t: 0.04, x: 100, y: 50, type: 'down' },
      { t: 0.13, x: 100, y: 50, type: 'up' },
    ]);
  });

  it('starts where the flow first points: the first position is set, not glided to from the corner', async () => {
    const clock = { now: 0 };
    const { page, calls } = fakePage(clock);
    const cursor = recordCursor(page, { size: { width: 800, height: 600 }, now: () => clock.now });

    await cursor.move(300, 200, { steps: 8 });
    await cursor.move(400, 200, { steps: 2 });

    expect(calls).toEqual([
      ['move', 300, 200],
      ['move', 350, 200],
      ['move', 400, 200],
    ]);
  });

  it('glides to the centre of an element before clicking it', async () => {
    const clock = { now: 0 };
    const { page } = fakePage(clock);
    const cursor = recordCursor(page, { size: { width: 800, height: 600 }, scale: 2, now: () => clock.now });
    const locator = { boundingBox: async () => ({ x: 10, y: 20, width: 40, height: 20 }) };

    await cursor.click(locator, { steps: 1 });

    expect(cursor.track().events).toMatchObject([
      { x: 60, y: 60, type: 'move' },
      { x: 60, y: 60, type: 'down' },
      { x: 60, y: 60, type: 'up' },
    ]);
  });

  it('refuses to click an element that is not on screen', async () => {
    const clock = { now: 0 };
    const cursor = recordCursor(fakePage(clock).page, { size: { width: 8, height: 6 }, now: () => clock.now });

    await expect(cursor.click({ boundingBox: async () => null })).rejects.toThrow(/not on screen/);
  });

  it('matches the frozen track of the copied recorder', async () => {
    const clock = { now: 1000 };
    const { page } = fakePage(clock);
    const cursor = recordCursor(page, { size: { width: 1280, height: 720 }, scale: 2, now: () => clock.now });

    await cursor.move(10, 10);
    await cursor.click({ x: 10, y: 10 });
    await cursor.move(200, 40, { steps: 4 });

    const golden = JSON.parse(
      readFileSync(new URL('./fixtures/capture/cursor-track.golden.json', import.meta.url), 'utf8')
    );

    expect(cursor.track()).toEqual(golden);
  });

  it('writes the track path as the side cursor, and clears it when none is given', () => {
    const marked = withCapturedCursor(content, {
      viewport: 'desktop',
      side: 0,
      cursor: 'raw/desktop-after.cursor.json',
    });
    const cleared = withCapturedCursor(marked, { viewport: 'desktop', side: 0, cursor: null });

    expect(marked.viewports[0].sides[0].cursor).toBe('raw/desktop-after.cursor.json');
    expect(cleared.viewports[0].sides[0]).not.toHaveProperty('cursor');
    expect(content.viewports[0].sides[0]).not.toHaveProperty('cursor');
    expect(() => withCapturedCursor(content, { viewport: 'phone', side: 0, cursor: null })).toThrow(/phone/);
  });

  it('maps the page cursor to a track kind: a link hand, a text I-beam, an arrow for the rest', () => {
    expect(cursorKindOf('pointer', false)).toBe('hand');
    expect(cursorKindOf('text', false)).toBe('ibeam');
    expect(cursorKindOf('vertical-text', false)).toBe('ibeam');
    expect(cursorKindOf('auto', true)).toBe('ibeam');
    expect(cursorKindOf('auto', false)).toBe('arrow');
    expect(cursorKindOf('default', true)).toBe('arrow');
    expect(cursorKindOf('wait', false)).toBe('arrow');
  });

  // #260: the browser shows an I-beam over plain text, whose computed cursor stays `auto`.
  it('maps auto over page text to the I-beam, and leaves other cursors over text alone', () => {
    expect(cursorKindOf('auto', false, true)).toBe('ibeam');
    expect(cursorKindOf('default', false, true)).toBe('arrow');
    expect(cursorKindOf('pointer', false, true)).toBe('hand');
  });

  it('maps the cursors of a page you drag, draw and resize on, each CSS name to the kind that draws it', () => {
    const kinds: Record<string, string[]> = {
      grab: ['grab', '-webkit-grab'],
      grabbing: ['grabbing', '-webkit-grabbing'],
      crosshair: ['crosshair', 'cell'],
      'not-allowed': ['not-allowed', 'no-drop'],
      'resize-x': ['ew-resize', 'e-resize', 'w-resize', 'col-resize'],
      'resize-y': ['ns-resize', 'n-resize', 's-resize', 'row-resize'],
    };

    for (const [kind, names] of Object.entries(kinds)) {
      for (const name of names) expect(cursorKindOf(name, false), name).toBe(kind);
    }

    // A refused field is refused before it is text.
    expect(cursorKindOf('not-allowed', true)).toBe('not-allowed');
  });

  it('records the page cursor kind on the events where it changes, when the page can tell', async () => {
    const clock = { now: 0 };
    const { page } = fakePage(clock);
    // A link from x 100, a text field from x 200.
    const cursorAt = ({ x }: { x: number }) =>
      x >= 200 ? { cursor: 'auto', editable: true } : { cursor: x >= 100 ? 'pointer' : 'default', editable: false };
    const evaluating = { ...page, evaluate: async (_fn: unknown, point: { x: number; y: number }) => cursorAt(point) };
    const cursor = recordCursor(evaluating, { size: { width: 800, height: 600 }, now: () => clock.now });

    await cursor.move(50, 10);
    await cursor.move(250, 10, { steps: 4 });
    await cursor.click({ x: 250, y: 10 });

    expect(cursor.track().events.map((event) => [event.x, event.type, event.kind])).toEqual([
      [50, 'move', 'arrow'],
      [100, 'move', 'hand'],
      [150, 'move', undefined],
      [200, 'move', 'ibeam'],
      [250, 'move', undefined],
      [250, 'down', undefined],
      [250, 'up', undefined],
    ]);
  });

  it('records a drag: pressed at its start, moved while held with the page cursor of the drag, released at its end', async () => {
    let held = false;
    const page = {
      mouse: {
        move: async () => {},
        down: async () => {
          held = true;
        },
        up: async () => {
          held = false;
        },
      },
      waitForTimeout: async () => {},
      evaluate: async () => ({ cursor: held ? 'grabbing' : 'grab', editable: false }),
    };
    const cursor = recordCursor(page, { size: { width: 800, height: 600 }, now: () => 0 });

    await cursor.move(100, 100);
    await cursor.drag({ x: 200, y: 100 }, { x: 400, y: 300 }, { steps: 2 });
    await cursor.move(400, 320, { steps: 1 });

    expect(cursor.track().events.map((event) => [event.x, event.y, event.type, event.kind])).toEqual([
      [100, 100, 'move', 'grab'],
      [150, 100, 'move', undefined],
      [200, 100, 'move', undefined],
      [200, 100, 'down', undefined],
      [300, 200, 'move', 'grabbing'],
      [400, 300, 'move', undefined],
      [400, 300, 'up', undefined],
      [400, 320, 'move', 'grab'],
    ]);
  });

  it('records no kind on a page that cannot tell (no evaluate)', async () => {
    const clock = { now: 0 };
    const cursor = recordCursor(fakePage(clock).page, { size: { width: 800, height: 600 }, now: () => clock.now });

    await cursor.move(50, 10);

    expect(cursor.track().events[0]).not.toHaveProperty('kind');
  });

  // A page stand-in for pageCursorAt: one element under the point, holding one text node whose glyphs span
  // `glyphs` (a viewport box), the computed styles by element.
  describe('the page text under the pointer', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    interface Scene {
      cursor?: string;
      userSelect?: string;
      inside?: string | null;
      field?: boolean;
      editable?: boolean;
      data?: string;
      glyphs?: { left: number; top: number; right: number; bottom: number };
      caret?: 'position' | 'none';
      textNode?: boolean;
    }

    function stage(scene: Scene = {}) {
      const glyphs = scene.glyphs ?? { left: 10, top: 10, right: 90, bottom: 30 };
      const node = {
        nodeType: scene.textNode === false ? 1 : 3,
        data: scene.data ?? 'Plain words',
        parentElement: null as unknown,
      };
      const element = {
        isContentEditable: scene.editable === true,
        closest: (selector: string) => {
          if (selector.includes('textarea')) return scene.field ? element : null;

          return scene.inside && selector.includes(scene.inside) ? element : null;
        },
        contains: (other: unknown) => other === node,
      };
      node.parentElement = element;
      const range = {
        setStart: vi.fn(),
        setEnd: vi.fn(),
        getClientRects: () => [glyphs],
      };
      const ranges = vi.fn(() => range);
      const document = {
        elementFromPoint: () => element,
        createRange: ranges,
        ...(scene.caret === 'none' ? {} : { caretPositionFromPoint: () => ({ offsetNode: node, offset: 3 }) }),
      };

      vi.stubGlobal('document', document);
      vi.stubGlobal('getComputedStyle', () => ({
        cursor: scene.cursor ?? 'auto',
        userSelect: scene.userSelect ?? 'auto',
      }));

      return { ranges };
    }

    it('finds text under the pointer on a glyph of a selectable text node', () => {
      stage();

      expect(pageCursorAt({ x: 40, y: 20 })).toEqual({ cursor: 'auto', editable: false, text: true });
    });

    it('finds no text beside the glyphs, on blank text, unselectable text, or with no caret API', () => {
      for (const scene of [
        { glyphs: { left: 10, top: 10, right: 30, bottom: 30 } },
        { data: '   ' },
        { userSelect: 'none' },
        { caret: 'none' as const },
        { textNode: false },
      ]) {
        stage(scene);

        expect(pageCursorAt({ x: 40, y: 20 }).text).toBe(false);
      }
    });

    it('finds no text inside a link or a button, which show their own cursor', () => {
      for (const inside of ['a[href]', 'button']) {
        stage({ inside });

        expect(pageCursorAt({ x: 40, y: 20 }).text).toBe(false);
      }
    });

    it('skips the text hit test when the cursor is not auto, or the element is a field', () => {
      const { ranges } = stage({ cursor: 'pointer' });

      expect(pageCursorAt({ x: 40, y: 20 })).toEqual({ cursor: 'pointer', editable: false, text: false });
      expect(ranges).not.toHaveBeenCalled();

      stage({ field: true });
      expect(pageCursorAt({ x: 40, y: 20 })).toMatchObject({ editable: true, text: false });

      stage({ editable: true });
      expect(pageCursorAt({ x: 40, y: 20 })).toMatchObject({ editable: true, text: false });
    });

    it('records the I-beam where the pointer crosses page text', async () => {
      const clock = { now: 0 };
      const { page } = fakePage(clock);
      const cursorAt = ({ x }: { x: number }) => ({ cursor: 'auto', editable: false, text: x >= 100 });
      const evaluating = {
        ...page,
        evaluate: async (_fn: unknown, point: { x: number; y: number }) => cursorAt(point),
      };
      const cursor = recordCursor(evaluating, { size: { width: 800, height: 600 }, now: () => clock.now });

      await cursor.move(50, 10);
      await cursor.move(150, 10, { steps: 2 });

      expect(cursor.track().events.map((event) => event.kind)).toEqual(['arrow', 'ibeam', undefined]);
    });
  });
});
