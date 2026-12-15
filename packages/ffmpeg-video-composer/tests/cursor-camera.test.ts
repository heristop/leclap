import { describe, expect, it } from 'vitest';
import {
  CAMERA_HOLD,
  CAMERA_MAX_MOVES,
  FOLLOW_DEFAULTS,
  FOLLOW_SCALE,
  cursorCameraMoves,
  heldMoves,
  type FollowInput,
  type PointerSample,
} from '@/core/layout/cursor-camera';
import type { CameraView } from '@/core/layout/walkthrough-camera-path';

// A camera that follows the pointer: the cursor track (clip seconds, capture px) in, the camera's moves out, in the
// shape the walkthrough camera lowers. Pure and deterministic.

const SIZE = { w: 1280, h: 720 };
const WHOLE: CameraView = { scale: 1, x: 0, y: 0 };
const RAMP = 0.4;

// The view of the given scale centred on a point, kept inside the capture.
function around(x: number, y: number, scale = FOLLOW_SCALE): CameraView {
  const [w, h] = [SIZE.w / scale, SIZE.h / scale];

  return {
    scale,
    x: Math.min(Math.max(x - w / 2, 0), SIZE.w - w),
    y: Math.min(Math.max(y - h / 2, 0), SIZE.h - h),
  };
}

function follow(samples: PointerSample[], extra: Partial<FollowInput> = {}) {
  return cursorCameraMoves({ samples, size: SIZE, duration: 4, ramp: RAMP, fps: 30, idle: 5, ...extra });
}

function inside(view: CameraView): boolean {
  const [w, h] = [SIZE.w / view.scale, SIZE.h / view.scale];

  return view.scale >= 1 && view.x >= 0 && view.y >= 0 && view.x + w <= SIZE.w + 1e-6 && view.y + h <= SIZE.h + 1e-6;
}

describe('cursor camera', () => {
  it('has the documented defaults', () => {
    expect(FOLLOW_DEFAULTS).toEqual({ deadZone: 0.3, idle: 1.5, minDwell: 0.4 });
    expect(FOLLOW_SCALE).toBe(2);
    expect(CAMERA_MAX_MOVES).toBe(12);
    expect(CAMERA_HOLD).toBe(1);
  });

  it('a still pointer gives no move', () => {
    expect(follow([{ t: 0, x: 640, y: 360 }])).toEqual([]);
    expect(
      follow([
        { t: 0, x: 300, y: 200 },
        { t: 4, x: 300, y: 200 },
      ])
    ).toEqual([]);
  });

  it('a dwell gives one push-in around the pointer, from where it slows down', () => {
    const moves = follow(
      [
        { t: 0, x: 200, y: 200 },
        { t: 0.5, x: 900, y: 500 },
      ],
      { duration: 1.8 }
    );

    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ span: RAMP, from: WHOLE, to: around(900, 500) });
    expect(moves[0].at).toBeCloseTo(0.5, 6);
  });

  it('a dwell shorter than minDwell gives no push-in', () => {
    const samples = [
      { t: 0, x: 200, y: 200 },
      { t: 0.5, x: 900, y: 500 },
      { t: 0.8, x: 900, y: 500 },
      { t: 1.5, x: 200, y: 200 },
    ];

    expect(follow(samples, { duration: 1.5 })).toEqual([]);
    expect(follow(samples, { duration: 1.5, minDwell: 0.2 })).toHaveLength(1);
  });

  it('a click pushes in on the click, even while the pointer moves', () => {
    const moves = follow(
      [
        { t: 0, x: 100, y: 360 },
        { t: 3, x: 1180, y: 360 },
      ],
      { presses: [{ down: 1, up: 1.1, x: 460, y: 360 }], duration: 3 }
    );

    expect(moves[0]).toMatchObject({ from: WHOLE, to: around(460, 360) });
    expect(moves[0].at).toBeCloseTo(1, 6);
  });

  it('a move inside the dead zone gives no move', () => {
    const moves = follow([
      { t: 0, x: 100, y: 100 },
      { t: 0.5, x: 400, y: 300 },
      { t: 1.9, x: 400, y: 300 },
      { t: 2.1, x: 480, y: 340 },
    ]);

    expect(moves).toHaveLength(1);
  });

  it('a move out of the dead zone that stays within the window pans at the same zoom', () => {
    const moves = follow([
      { t: 0, x: 100, y: 100 },
      { t: 0.5, x: 400, y: 300 },
      { t: 1.9, x: 400, y: 300 },
      { t: 2.1, x: 700, y: 400 },
    ]);

    expect(moves).toHaveLength(2);
    expect(moves[1]).toMatchObject({ from: around(400, 300), to: around(700, 400) });
    expect(moves[1].at).toBeGreaterThanOrEqual(1.9);
    expect(moves[1].at).toBeLessThan(2.1);
  });

  it('a long move pulls out to the whole capture, then pushes in where the pointer stops', () => {
    const moves = follow([
      { t: 0, x: 100, y: 100 },
      { t: 0.5, x: 200, y: 150 },
      { t: 1.9, x: 200, y: 150 },
      { t: 2.7, x: 1100, y: 600 },
    ]);

    expect(moves.map((move) => move.to)).toEqual([around(200, 150), WHOLE, around(1100, 600)]);
    expect(moves[1].at).toBeLessThan(2.7);
    expect(moves[2].at).toBeGreaterThanOrEqual(moves[1].at + RAMP);
  });

  it('pulls back to the whole capture once the pointer has been idle', () => {
    const moves = follow(
      [
        { t: 0, x: 200, y: 200 },
        { t: 0.5, x: 900, y: 500 },
      ],
      { idle: 1.5 }
    );

    expect(moves.map((move) => move.to)).toEqual([around(900, 500), WHOLE]);
    expect(moves[1].at).toBeCloseTo(2, 6);
  });

  it('holds a view at least CAMERA_HOLD seconds before it moves again', () => {
    const moves = follow(
      [
        { t: 0, x: 200, y: 200 },
        { t: 0.5, x: 900, y: 500 },
      ],
      { idle: 0.5 }
    );

    expect(moves[1].at).toBeCloseTo(0.5 + RAMP + CAMERA_HOLD, 6);
  });

  it('merges moves closer together than the ramp: the camera goes straight to the later one', () => {
    const moves = follow(
      [
        { t: 0, x: 100, y: 100 },
        { t: 1, x: 200, y: 200 },
        { t: 1.1, x: 1100, y: 600 },
      ],
      {
        presses: [
          { down: 1, up: 1.05, x: 200, y: 200 },
          { down: 1.15, up: 1.2, x: 1100, y: 600 },
        ],
        duration: 2,
      }
    );

    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ from: WHOLE, to: around(1100, 600) });
  });

  it('caps the moves', () => {
    const corners = [
      [150, 120],
      [1130, 600],
    ];
    const samples = Array.from({ length: 40 }, (_, i) => [
      { t: i * 1.5, x: corners[i % 2][0], y: corners[i % 2][1] },
      { t: i * 1.5 + 1.2, x: corners[i % 2][0], y: corners[i % 2][1] },
    ]).flat();

    const moves = follow(samples, { duration: 60, idle: 0.8 });

    expect(moves.length).toBeGreaterThan(0);
    expect(moves.length).toBeLessThanOrEqual(CAMERA_MAX_MOVES);
  });

  it('keeps every view inside the capture, and moves one after the other', () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;

      return seed / 2147483648;
    };
    const samples: PointerSample[] = [];
    const presses = [];

    for (let t = 0; t < 10; t += 0.9 + random()) {
      const [x, y] = [random() * SIZE.w * 1.1 - 40, random() * SIZE.h * 1.1 - 30];

      samples.push({ t, x, y }, { t: t + 0.6, x, y });

      if (random() > 0.6) presses.push({ down: t + 0.1, up: t + 0.15, x, y });
    }

    const moves = follow(samples, { presses, duration: 10, idle: 1.5, scale: 3 });

    expect(moves.length).toBeGreaterThan(2);

    for (const [index, move] of moves.entries()) {
      expect(inside(move.from), `move ${index} from`).toBe(true);
      expect(inside(move.to), `move ${index} to`).toBe(true);
      expect(move.at + move.span).toBeLessThanOrEqual(10);

      if (index > 0) {
        expect(move.from).toEqual(moves[index - 1].to);
        expect(move.at).toBeGreaterThanOrEqual(moves[index - 1].at + moves[index - 1].span - 1e-9);
      }
    }

    // Deterministic: the same track gives the same moves.
    expect(follow(samples, { presses, duration: 10, idle: 1.5, scale: 3 })).toEqual(moves);
  });

  it('moves with a caption or after it has been read, never while it is read', () => {
    const track = [
      { t: 0, x: 200, y: 200 },
      { t: 1.2, x: 900, y: 500 },
    ];

    // Wanted 0.2 s after the caption arrives: it rides in with it.
    expect(follow(track, { cues: [1], duration: 3 })[0].at).toBeCloseTo(1, 6);
    // Wanted while the caption is read (after its arrival ramp): it waits for the read to end.
    expect(follow(track, { cues: [0.6], duration: 3 })[0].at).toBeCloseTo(0.6 + RAMP + CAMERA_HOLD, 6);
  });
});

// A comparison's hold freezes the picture: the camera does not move while it holds, and shows the whole capture, so
// what the hold draws on the capture (highlights, spotlight, callout) lands where it is drawn.
describe('the camera around a hold', () => {
  const zoomed = around(500, 300);
  const later = around(200, 600);
  const moves = [
    { at: 1, span: RAMP, from: WHOLE, to: zoomed },
    { at: 4, span: RAMP, from: zoomed, to: later },
  ];

  function viewAt(list: ReturnType<typeof heldMoves>, t: number): CameraView {
    const done = list.filter((move) => move.at + move.span <= t + 1e-9);

    return done.at(-1)?.to ?? WHOLE;
  }

  it('pulls out to the whole capture by the hold, holds still through it, then goes on one hold later', () => {
    const held = heldMoves(moves, { at: 3, span: 2 }, RAMP);

    expect(held.some((move) => move.at < 5 && move.at + move.span > 3)).toBe(false);
    expect(viewAt(held, 3)).toEqual(WHOLE);
    expect(viewAt(held, 2)).toEqual(zoomed);
    expect(held.at(-1)).toEqual({ at: 6, span: RAMP, from: WHOLE, to: later });
  });

  it('drops a move the hold cuts through, and leaves the moves before an unzoomed hold as they are', () => {
    const held = heldMoves([{ at: 2.8, span: RAMP, from: WHOLE, to: zoomed }], { at: 3, span: 1 }, RAMP);

    expect(held).toEqual([]);
    expect(heldMoves(moves.slice(0, 1), { at: 0.5, span: 1 }, RAMP)).toEqual([
      { at: 2, span: RAMP, from: WHOLE, to: zoomed },
    ]);
  });

  it('keeps the moves chained and apart', () => {
    const held = heldMoves(moves, { at: 2, span: 1.5 }, RAMP);

    const previous = [{ at: 0, span: 0, from: WHOLE, to: WHOLE }, ...held];

    for (const [index, move] of held.entries()) {
      expect(move.from).toEqual(previous[index].to);
      expect(move.at).toBeGreaterThanOrEqual(previous[index].at + previous[index].span);
    }
  });
});
