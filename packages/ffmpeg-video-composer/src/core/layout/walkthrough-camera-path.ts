import type { Size } from './comparison-geometry';

// The path of the walkthrough zoom camera from one view of the capture to the next. Pure. A view is a zoom factor
// and the window's top-left corner in capture pixels; the window is the capture's size divided by the zoom.
//
// - When one window contains the other (the whole capture and a region, or nested regions), the move is the
//   similarity between them: the zoom runs in log space, so it reads at one speed, and the point both windows
//   share stays still on screen, so the region grows from where it sits instead of drifting.
// - Between two regions that do not contain each other, it is van Wijk & Nuij's smooth zoom-and-pan path: the
//   camera pulls out mid-flight, travels and pushes back in, rather than whip-panning at full zoom. Its curvature
//   (rho) is lowered until the pulled-out window still fits the capture.

export interface CameraView {
  scale: number;
  x: number;
  y: number;
}

/** One move of the camera: from the view it is on to the next, over `span` seconds from `at`. */
export interface CameraMove {
  at: number;
  span: number;
  from: CameraView;
  to: CameraView;
}

/** The view at path parameter q in [0, 1] (0: the first view, 1: the second). */
export type CameraPath = (q: number) => CameraView;

const EPSILON = 1e-9;
const RHO = Math.SQRT2;
const RHO_TRIES = 12;

interface Window {
  x: number;
  y: number;
  w: number;
  h: number;
}

function windowOf(view: CameraView, size: Size): Window {
  return { x: view.x, y: view.y, w: size.w / view.scale, h: size.h / view.scale };
}

function contains(outer: Window, inner: Window): boolean {
  const slack = 0.5;

  return (
    outer.x <= inner.x + slack &&
    outer.y <= inner.y + slack &&
    outer.x + outer.w >= inner.x + inner.w - slack &&
    outer.y + outer.h >= inner.y + inner.h - slack
  );
}

// The similarity from one window to the other: the width runs geometrically, and the corner keeps the fixed point
// P = (x1·w0 − x0·w1) / (w0 − w1) at the same place on screen.
function similarity(from: CameraView, to: CameraView, size: Size): CameraPath {
  const [a, b] = [windowOf(from, size), windowOf(to, size)];
  const ratio = b.w / a.w;

  if (Math.abs(a.w - b.w) < EPSILON) return () => ({ ...from });

  const px = (b.x * a.w - a.x * b.w) / (a.w - b.w);
  const py = (b.y * a.h - a.y * b.h) / (a.h - b.h);

  return (q) => {
    const k = ratio ** q;

    return { scale: from.scale / k, x: px - (px - a.x) * k, y: py - (py - a.y) * k };
  };
}

// van Wijk & Nuij (2003), "Smooth and efficient zooming and panning": the width w(s) and the distance u(s) along
// the line between the two centres, for arc length s in [0, S].
function smoothZoom(a: Window, b: Window, rho: number): (q: number) => { w: number; u: number } {
  const u1 = Math.hypot(b.x + b.w / 2 - (a.x + a.w / 2), b.y + b.h / 2 - (a.y + a.h / 2));
  const [w0, w1] = [a.w, b.w];

  if (u1 < EPSILON) {
    const k = Math.log(w1 / w0);

    return (q) => ({ w: w0 * Math.exp(k * q), u: 0 });
  }

  const r2 = rho * rho;
  const b0 = (w1 * w1 - w0 * w0 + r2 * r2 * u1 * u1) / (2 * w0 * r2 * u1);
  const b1 = (w1 * w1 - w0 * w0 - r2 * r2 * u1 * u1) / (2 * w1 * r2 * u1);
  const r0 = Math.log(-b0 + Math.sqrt(b0 * b0 + 1));
  const r1 = Math.log(-b1 + Math.sqrt(b1 * b1 + 1));
  const length = (r1 - r0) / rho;

  return (q) => {
    const s = q * length;

    return {
      w: (w0 * Math.cosh(r0)) / Math.cosh(rho * s + r0),
      u: (w0 / r2) * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0)),
    };
  };
}

const PROBES = Array.from({ length: 33 }, (_, i) => i / 32);

// The flight between two windows, with the largest curvature whose pulled-out window fits the capture.
function flight(from: CameraView, to: CameraView, size: Size): CameraPath {
  const [a, b] = [windowOf(from, size), windowOf(to, size)];
  const [ux, uy] = [b.x + b.w / 2 - (a.x + a.w / 2), b.y + b.h / 2 - (a.y + a.h / 2)];
  const distance = Math.hypot(ux, uy);
  const aspect = size.h / size.w;
  let rho = RHO;
  let curve = smoothZoom(a, b, rho);

  for (let i = 0; i < RHO_TRIES && PROBES.some((q) => curve(q).w > size.w + EPSILON); i++) {
    rho *= 0.8;
    curve = smoothZoom(a, b, rho);
  }

  return (q) => {
    const { w, u } = curve(q);
    const width = Math.min(w, size.w);
    const share = distance < EPSILON ? 0 : u / distance;
    const cx = a.x + a.w / 2 + ux * share;
    const cy = a.y + a.h / 2 + uy * share;
    // Kept inside the capture: a pulled-out window near an edge slides along it.
    const x = Math.min(Math.max(cx - width / 2, 0), size.w - width);
    const y = Math.min(Math.max(cy - (width * aspect) / 2, 0), size.h - width * aspect);

    return { scale: size.w / width, x, y };
  };
}

/**
 * The point of the capture a move keeps still on screen, in capture px: the fixed point of the similarity when one
 * window contains the other and their sizes differ; null for a flight, or a move that keeps its size.
 */
export function cameraAnchor(from: CameraView, to: CameraView, size: Size): { x: number; y: number } | null {
  const [a, b] = [windowOf(from, size), windowOf(to, size)];

  if (!(contains(a, b) || contains(b, a)) || Math.abs(a.w - b.w) < EPSILON) return null;

  return { x: (b.x * a.w - a.x * b.w) / (a.w - b.w), y: (b.y * a.h - a.y * b.h) / (a.h - b.h) };
}

/** The camera's path from one view to the next (see the header for the two kinds of move). */
export function cameraPath(from: CameraView, to: CameraView, size: Size): CameraPath {
  const [a, b] = [windowOf(from, size), windowOf(to, size)];

  if (contains(a, b) || contains(b, a)) return similarity(from, to, size);

  return flight(from, to, size);
}
