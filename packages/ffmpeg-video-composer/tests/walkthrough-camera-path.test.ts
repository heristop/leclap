import { describe, expect, it } from 'vitest';
import { cameraPath, type CameraView } from '@/core/layout/walkthrough-camera-path';
import { focusView } from '@/core/layout/comparison-geometry';

// The path of the walkthrough zoom camera between two views of the capture, as a function of the (eased) path
// parameter q in [0, 1]. A view is a zoom factor and the window's top-left corner, in capture pixels.

const SIZE = { w: 1280, h: 720 };
const WHOLE: CameraView = { scale: 1, x: 0, y: 0 };
const view = (rect: { x: number; y: number; w: number; h: number }): CameraView => {
  const { scale, vx, vy } = focusView(rect, SIZE);

  return { scale, x: vx, y: vy };
};
const A = view({ x: 120, y: 100, w: 300, h: 180 });
const B = view({ x: 760, y: 420, w: 360, h: 220 });
const Q = Array.from({ length: 41 }, (_, i) => i / 40);

function inside(v: CameraView): boolean {
  const [w, h] = [SIZE.w / v.scale, SIZE.h / v.scale];

  return v.scale >= 1 - 1e-9 && v.x >= -0.5 && v.y >= -0.5 && v.x + w <= SIZE.w + 0.5 && v.y + h <= SIZE.h + 0.5;
}

function close(a: CameraView, b: CameraView): void {
  expect(a.scale).toBeCloseTo(b.scale, 6);
  expect(a.x).toBeCloseTo(b.x, 4);
  expect(a.y).toBeCloseTo(b.y, 4);
}

describe('walkthrough camera path', () => {
  it('starts on the first view and lands on the second', () => {
    for (const [from, to] of [
      [WHOLE, A],
      [A, WHOLE],
      [A, B],
      [B, A],
    ]) {
      const path = cameraPath(from, to, SIZE);

      close(path(0), from);
      close(path(1), to);
    }
  });

  it('zooms at a constant perceived speed: the log of the scale moves linearly', () => {
    const path = cameraPath(WHOLE, A, SIZE);
    const logs = Q.map((q) => Math.log(path(q).scale));

    for (const [i, q] of Q.entries()) expect(logs[i]).toBeCloseTo(q * Math.log(A.scale), 6);
  });

  it('keeps the point the two views share still on screen, so the region grows where it sits', () => {
    for (const [from, to] of [
      [WHOLE, A],
      [A, WHOLE],
    ]) {
      const path = cameraPath(from, to, SIZE);
      // The fixed point of the similarity from one window to the other.
      const [w0, w1] = [SIZE.w / from.scale, SIZE.w / to.scale];
      const px = (to.x * w0 - from.x * w1) / (w0 - w1);
      const py = (to.y * (w0 * 0.5625) - from.y * (w1 * 0.5625)) / ((w0 - w1) * 0.5625);
      const screen = (v: CameraView) => [((px - v.x) * v.scale) / SIZE.w, ((py - v.y) * v.scale) / SIZE.h];
      const [sx, sy] = screen(from);

      for (const q of Q) {
        const [x, y] = screen(path(q));

        expect(x).toBeCloseTo(sx, 6);
        expect(y).toBeCloseTo(sy, 6);
      }
    }
  });

  it('pulls out mid-flight between two regions apart, and pushes back in', () => {
    const path = cameraPath(A, B, SIZE);
    const lowest = Math.min(...Q.map((q) => path(q).scale));

    expect(lowest).toBeLessThan(Math.min(A.scale, B.scale) * 0.8);
    expect(path(0.5).scale).toBeLessThan(Math.min(A.scale, B.scale));
  });

  it('keeps every frame inside the capture, the pull-out included', () => {
    const far = view({ x: 0, y: 0, w: 200, h: 112 });
    const corner = view({ x: 1080, y: 600, w: 200, h: 120 });

    for (const [from, to] of [
      [WHOLE, A],
      [A, B],
      [far, corner],
      [corner, WHOLE],
    ]) {
      const path = cameraPath(from, to, SIZE);

      for (const q of Q) expect(inside(path(q)), JSON.stringify({ from, to, q })).toBe(true);
    }
  });

  it('moves the centre one way only, never back', () => {
    const path = cameraPath(A, B, SIZE);
    const centres = Q.map((q) => path(q).x + SIZE.w / path(q).scale / 2);

    for (let i = 1; i < centres.length; i++) expect(centres[i]).toBeGreaterThanOrEqual(centres[i - 1] - 1e-6);
  });

  it('holds still between two equal views', () => {
    const path = cameraPath(A, A, SIZE);

    for (const q of Q) close(path(q), A);
  });
});
