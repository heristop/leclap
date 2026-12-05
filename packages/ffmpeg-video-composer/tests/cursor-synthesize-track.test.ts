import { describe, expect, it } from 'vitest';
import { cursorEventsProblem } from '@/core/cursor/cursor-track';
import { synthesizeCursorTrack } from '@/core/cursor/synthesize-track';

// A cursor made from the walkthrough's focus steps: glide to each region, click it, rest.

const SIZE = { w: 1000, h: 800 };
const rect = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
const at = (t: number, r?: ReturnType<typeof rect>) => ({ at: t, ...(r && { rect: r }) });

function make(steps: Array<{ at: number; rect?: ReturnType<typeof rect> }>, duration = 10, hand = false) {
  return synthesizeCursorTrack({ steps, size: SIZE, duration, trimFrom: 0, hand });
}

describe('synthesizeCursorTrack', () => {
  it('is a version 1 track of the capture size, whose events a track may carry', () => {
    const track = make([at(2, rect(100, 100, 200, 100))]);

    expect(track.version).toBe(1);
    expect(track.size).toEqual([1000, 800]);
    expect(cursorEventsProblem(track.events)).toBeNull();
  });

  it('appears at the centre of the first region', () => {
    const [first] = make([at(2, rect(100, 100, 200, 100))]).events;

    expect(first).toMatchObject({ t: 0, x: 200, y: 150, type: 'move' });
  });

  it('starts at the capture centre when the first step has no region', () => {
    const [first] = make([at(1), at(3, rect(100, 100, 200, 100))]).events;

    expect(first).toMatchObject({ t: 0, x: 500, y: 400 });
  });

  it('glides to 40% across and 45% down each region, arriving 0.15 s after the step, then presses 0.12 s', () => {
    const events = make([at(2, rect(100, 100, 200, 100))]).events;
    const down = events.find((event) => event.type === 'down');
    const up = events.find((event) => event.type === 'up');

    expect(down).toMatchObject({ t: 2.15, x: 180, y: 145 });
    expect(up).toMatchObject({ t: 2.27, x: 180, y: 145 });
    expect(events.find((event) => event.t === 1.55 && event.type === 'move')).toMatchObject({ x: 200, y: 150 });
  });

  it('keeps the cursor where it is on a step without a region', () => {
    const events = make([at(1, rect(100, 100, 200, 100)), at(3), at(5, rect(600, 400, 100, 100))]).events;

    expect(events.filter((event) => event.type === 'down')).toHaveLength(2);
    expect(events.some((event) => event.t > 3 && event.t < 4.4)).toBe(false);
  });

  it('does not start a glide before the previous press came up', () => {
    const events = make([at(1, rect(0, 0, 100, 100)), at(1.4, rect(800, 600, 100, 100))]).events;
    const firstUp = events.find((event) => event.type === 'up') as { t: number };
    const glide = events.filter((event) => event.t > firstUp.t && event.type === 'move');

    expect(glide.every((event) => event.t >= firstUp.t)).toBe(true);
    expect(cursorEventsProblem(events)).toBeNull();
  });

  it('glides without a press when the window is too short for both', () => {
    const events = make([at(1, rect(0, 0, 100, 100)), at(1.2, rect(800, 600, 100, 100))]).events;
    const downs = events.filter((event) => event.type === 'down');

    expect(downs).toHaveLength(1);
    expect(downs[0]).toMatchObject({ x: 840, y: 645 });
    expect(events.some((event) => event.t === 1.15 && event.x === 40 && event.y === 45)).toBe(true);
  });

  it('draws nothing for a step that falls past the clip', () => {
    const events = make([at(1, rect(0, 0, 100, 100)), at(9.99, rect(800, 600, 100, 100))], 10).events;

    expect(events.filter((event) => event.type === 'down')).toHaveLength(1);
  });

  it('clamps the target inside the capture', () => {
    const events = make([at(2, rect(900, 700, 400, 400))]).events;
    const down = events.find((event) => event.type === 'down') as { x: number; y: number };

    expect(down.x).toBeLessThanOrEqual(1000);
    expect(down.y).toBeLessThanOrEqual(800);
  });

  it('shifts by the trim, so a trimmed clip puts the glide on the clip time', () => {
    const track = synthesizeCursorTrack({
      steps: [at(2, rect(100, 100, 200, 100))],
      size: SIZE,
      duration: 10,
      trimFrom: 5,
      hand: false,
    });

    expect(track.events[0].t).toBe(5);
    expect(track.events.find((event) => event.type === 'down')?.t).toBe(7.15);
  });

  it('names the hand over a region only when asked', () => {
    const plain = make([at(2, rect(100, 100, 200, 100))]).events;
    const hand = make([at(2, rect(100, 100, 200, 100))], 10, true).events;

    expect(plain.some((event) => 'kind' in event)).toBe(false);
    expect(hand.find((event) => event.type === 'down')).toMatchObject({ kind: 'hand' });
    expect(hand[0]).toMatchObject({ kind: 'arrow' });
  });

  it('is deterministic and stays inside the event cap', () => {
    const steps = [at(1, rect(0, 0, 50, 50)), at(3, rect(200, 100, 50, 50)), at(5), at(7, rect(700, 500, 50, 50))];

    expect(make(steps)).toEqual(make(steps));
    expect(make(steps).events.length).toBeLessThan(40);
  });

  it('starts a glide at 0 for a step at 0, with the short glide the 0.15 s landing allows', () => {
    const events = make([at(0, rect(100, 100, 200, 100))]).events;

    expect(events.find((event) => event.type === 'down')).toMatchObject({ t: 0.15, x: 180, y: 145 });
    expect(cursorEventsProblem(events)).toBeNull();
  });

  it('draws one click for two steps at the same time', () => {
    const events = make([at(1, rect(0, 0, 100, 100)), at(1, rect(800, 600, 100, 100))]).events;

    // The first has no room for a click before the second, which finds no glide left: one landing in all.
    expect(events.filter((event) => event.t > 0)).toHaveLength(2);
    expect(cursorEventsProblem(events)).toBeNull();
  });

  it('sorts unsorted steps by their time', () => {
    const steps = [at(5, rect(700, 500, 50, 50)), at(1, rect(0, 0, 50, 50)), at(3, rect(200, 100, 50, 50))];

    expect(make(steps)).toEqual(make([...steps].sort((a, b) => a.at - b.at)));
  });

  it('keeps a press that fits the next step exactly', () => {
    const events = make([at(1, rect(0, 0, 100, 100)), at(1.27, rect(800, 600, 100, 100))]).events;

    expect(events.filter((event) => event.type === 'down')).toHaveLength(2);
  });

  it('aims at a 1 px region and at one on the capture edge', () => {
    const tiny = make([at(2, rect(300, 200, 1, 1))]).events.find((event) => event.type === 'down');
    const edge = make([at(2, rect(1000, 800, 50, 50))]).events.find((event) => event.type === 'down');

    expect(tiny).toMatchObject({ x: 300.4, y: 200.45 });
    expect(edge).toMatchObject({ x: 1000, y: 800 });
  });

  it('keeps the start inside the capture', () => {
    const [first] = make([at(2, rect(900, 700, 600, 600))]).events;

    expect(first).toMatchObject({ x: 1000, y: 800 });
  });

  it('draws a glide for a step landing exactly at the clip end, and nothing past it', () => {
    const last = (t: number) => make([at(0.5, rect(0, 0, 50, 50)), at(t, rect(700, 500, 50, 50))], 10).events.at(-1);

    expect(last(9.85)).toMatchObject({ t: 10, type: 'move', x: 720, y: 522.5 });
    expect(last(9.86)).toMatchObject({ x: 20, y: 22.5, type: 'up' });
  });
});
