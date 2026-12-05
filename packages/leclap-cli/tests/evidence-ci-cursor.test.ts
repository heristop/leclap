import { describe, expect, it } from 'vitest';
import {
  CURSOR_TRACK_VERSION,
  cursorEvent,
  cursorKindOf,
  cursorTrack,
  recordCursor,
  withCapturedCursor,
} from '../../../examples/evidence-ci/capture-cursor.mjs';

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

    expect(cursor.track().events.map((event: { x: number; y: number; type: string }) => event)).toMatchObject([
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
    expect(cursorKindOf('grab', false)).toBe('arrow');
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

  it('records no kind on a page that cannot tell (no evaluate)', async () => {
    const clock = { now: 0 };
    const cursor = recordCursor(fakePage(clock).page, { size: { width: 800, height: 600 }, now: () => clock.now });

    await cursor.move(50, 10);

    expect(cursor.track().events[0]).not.toHaveProperty('kind');
  });
});
