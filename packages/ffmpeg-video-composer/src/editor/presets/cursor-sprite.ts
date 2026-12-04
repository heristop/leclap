// The built-in cursor skins as compile-time sprites (`cursor:` URLs): an arrow, a pointing hand and a touch dot (plus
// the click ripple's ring, drawn the same way so it reads on light and dark UI alike), each
// a signed-distance silhouette rendered at its exact on-screen size with a rim and a soft drop shadow baked in. Plain
// arithmetic into a Uint8Array, like fx-sprites.ts, so Node, Hermes and WASM write the same bytes, and no blur or
// outline filter runs in FFmpeg.
//
// Colour convention: straight alpha, and where the sprite is fully transparent its RGB is the outermost layer's colour
// (the shadow's black, else the rim's), so scaling it for the press never pulls a foreign fringe in.

import { fnv1a32 } from '../../core/determinism/hash';
import { parseColor, rgbToHex } from '../../core/color-contrast';
import { fmt } from '../../core/motion/hermite';
import { encodePng, type PngImage } from './png-encode';

export type CursorSkin = 'arrow' | 'hand' | 'dot' | 'ring';

export interface CursorSpriteSpec {
  skin: CursorSkin;
  /** Design pixels to sprite pixels: 1 draws the arrow about 24 px tall. */
  scale: number;
  /** Body and rim colours, 6-hex without `#`. */
  color: string;
  outline: string;
  shadow: boolean;
}

/** The sprite's size and its hotspot (the pixel that points), in sprite pixels. */
export interface CursorSpriteLayout {
  w: number;
  h: number;
  hx: number;
  hy: number;
}

type Point = [number, number];

interface Skin {
  /** Signed distance (design px) to the body: negative inside. */
  distance: (x: number, y: number) => number;
  bounds: { x0: number; y0: number; x1: number; y1: number };
  hotspot: Point;
  /**
   * A line, not a body: `distance` is to its centre line and it is drawn this many design px either side, but never
   * wider than `max` sprite px, with a rim of at most `rim` px; so a ring scaled up stays a fine line.
   */
  stroke?: { half: number; max: number; rim: number };
}

const SCHEME = 'cursor:';
const SKINS: readonly CursorSkin[] = ['arrow', 'hand', 'dot', 'ring'];
const RIM = 1.5;
const SHADOW_ALPHA = 0.32;
const SHADOW_OFFSET = 1.5;
const SHADOW_SOFT = 1.6;
const MIN_SCALE = 0.25;
const MAX_SCALE = 8;
/**
 * The ring goes larger: the ripple around the largest cursor (192 px, layout-walkthrough-cursor.ts) is 24× its design,
 * and drawing it at that size keeps its stroke a fine line where scaling a smaller sprite up would thicken it.
 */
export const RING_MAX_SCALE = 24;
const HEX = /^[0-9a-f]{6}$/;

// The classic pointer: tip at the origin, the left edge straight down, the tail out to the lower right.
const ARROW: Point[] = [
  [0, 0],
  [0, 17],
  [4.1, 13.2],
  [6.9, 19.8],
  [9.7, 18.6],
  [6.9, 12.2],
  [12.3, 12.2],
];

function polygonDistance(points: readonly Point[], x: number, y: number): number {
  let best = Infinity;
  let inside = false;

  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[j];
    const [bx, by] = points[i];
    const [ex, ey] = [bx - ax, by - ay];
    const p = Math.min(1, Math.max(0, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)));

    best = Math.min(best, Math.hypot(x - ax - ex * p, y - ay - ey * p));

    if (ay > y !== by > y && x < ax + ((y - ay) * ex) / ey) inside = !inside;
  }

  return inside ? -best : best;
}

function capsule(a: Point, b: Point, r: number, x: number, y: number): number {
  const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
  const p = Math.min(1, Math.max(0, ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey)));

  return Math.hypot(x - a[0] - ex * p, y - a[1] - ey * p) - r;
}

interface Box {
  cx: number;
  cy: number;
  hw: number;
  hh: number;
  r: number;
}

function roundedBox({ cx, cy, hw, hh, r }: Box, x: number, y: number): number {
  const qx = Math.abs(x - cx) - (hw - r);
  const qy = Math.abs(y - cy) - (hh - r);

  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

// A pointing hand: the index finger up (its tip is the hotspot), three knuckles, the palm and the thumb.
function handDistance(x: number, y: number): number {
  return Math.min(
    capsule([6.5, 2.2], [6.5, 11], 2.2, x, y),
    capsule([10.3, 8.6], [10.3, 12], 2, x, y),
    capsule([13.8, 9.6], [13.8, 13], 1.9, x, y),
    capsule([16.9, 10.9], [16.9, 14], 1.7, x, y),
    roundedBox({ cx: 11.4, cy: 16.3, hw: 6.9, hh: 4.7, r: 3.4 }, x, y),
    capsule([2.4, 12.4], [5.6, 16.6], 2, x, y)
  );
}

const SKIN_SHAPES: Record<CursorSkin, Skin> = {
  arrow: {
    distance: (x, y) => polygonDistance(ARROW, x, y),
    bounds: { x0: 0, y0: 0, x1: 12.3, y1: 19.8 },
    hotspot: [0, 0],
  },
  hand: { distance: handDistance, bounds: { x0: 0.4, y0: 0, x1: 18.6, y1: 21 }, hotspot: [6.5, 0] },
  dot: { distance: (x, y) => Math.hypot(x - 6, y - 6) - 6, bounds: { x0: 0, y0: 0, x1: 12, y1: 12 }, hotspot: [6, 6] },
  // The ripple: a circle of radius 12 centred on the hotspot, a fine line at any scale (1.5 design px, 2.5 px at most).
  ring: {
    distance: (x, y) => Math.abs(Math.hypot(x - 13, y - 13) - 12),
    bounds: { x0: 0, y0: 0, x1: 26, y1: 26 },
    hotspot: [13, 13],
    stroke: { half: 0.75, max: 1.25, rim: 1 },
  },
};

interface Metrics {
  rim: number;
  offset: number;
  soft: number;
  pad: number;
}

function metricsOf(spec: CursorSpriteSpec): Metrics {
  const stroke = SKIN_SHAPES[spec.skin].stroke;
  const rim = Math.min(stroke?.rim ?? Number.POSITIVE_INFINITY, Math.max(1, RIM * spec.scale));
  const offset = spec.shadow ? SHADOW_OFFSET * spec.scale : 0;
  const soft = spec.shadow ? SHADOW_SOFT * spec.scale : 0;

  return { rim, offset, soft, pad: Math.ceil(rim + offset + 2 * soft + 1) };
}

function evenUp(value: number): number {
  return 2 * Math.ceil(value / 2);
}

export function cursorSpriteLayout(spec: CursorSpriteSpec): CursorSpriteLayout {
  const { bounds, hotspot } = SKIN_SHAPES[spec.skin];
  const { pad } = metricsOf(spec);

  return {
    w: evenUp((bounds.x1 - bounds.x0) * spec.scale + 2 * pad),
    h: evenUp((bounds.y1 - bounds.y0) * spec.scale + 2 * pad),
    hx: pad + (hotspot[0] - bounds.x0) * spec.scale,
    hy: pad + (hotspot[1] - bounds.y0) * spec.scale,
  };
}

function hexRgb(hex: string): [number, number, number] {
  return [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
}

function coverage(distance: number): number {
  return Math.min(1, Math.max(0, 0.5 - distance));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const p = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));

  return p * p * (3 - 2 * p);
}

// Sprite pixels to design pixels around the hotspot; distances back in sprite pixels, less a stroke's half width.
function spriteDistance(skin: Skin, layout: CursorSpriteLayout, scale: number): (x: number, y: number) => number {
  const half = skin.stroke ? Math.min(skin.stroke.half * scale, skin.stroke.max) : 0;

  return (x, y) =>
    skin.distance(skin.hotspot[0] + (x - layout.hx) / scale, skin.hotspot[1] + (y - layout.hy) / scale) * scale - half;
}

/** The sprite's RGBA pixels (straight alpha). */
export function cursorSpriteImage(spec: CursorSpriteSpec): PngImage {
  const skin = SKIN_SHAPES[spec.skin];
  const layout = cursorSpriteLayout(spec);
  const { rim, offset, soft } = metricsOf(spec);
  const [fill, edge] = [hexRgb(spec.color), hexRgb(spec.outline)];
  const ground: [number, number, number] = spec.shadow ? [0, 0, 0] : edge;
  const data = new Uint8Array(layout.w * layout.h * 4);
  const distanceAt = spriteDistance(skin, layout, spec.scale);

  for (let py = 0; py < layout.h; py++) {
    for (let px = 0; px < layout.w; px++) {
      const [x, y] = [px + 0.5, py + 0.5];
      const d = distanceAt(x, y);
      const af = coverage(d);
      const ao = coverage(d - rim);
      const as = spec.shadow ? SHADOW_ALPHA * (1 - smoothstep(-soft, soft, distanceAt(x, y - offset) - rim)) : 0;
      // Body over rim over shadow, premultiplied, then back to straight alpha.
      const wo = ao * (1 - af);
      const ws = as * (1 - ao) * (1 - af);
      const alpha = af + wo + ws;
      const rgb = alpha > 0 ? [0, 1, 2].map((c) => (fill[c] * af + edge[c] * wo) / alpha) : ground;

      data.set([...rgb.map((c) => Math.round(c)), Math.round(255 * alpha)], (py * layout.w + px) * 4);
    }
  }

  return { width: layout.w, height: layout.h, channels: 4, data };
}

export function cursorSpritePng(spec: CursorSpriteSpec): Uint8Array {
  return encodePng(cursorSpriteImage(spec));
}

/** The canonical `cursor:` URL of a spec (scale to 3 decimals), so equal specs share a file. */
export function cursorSpriteUrl(spec: CursorSpriteSpec): string {
  const scale = Number(spec.scale.toFixed(3));

  return `${SCHEME}skin=${spec.skin},s=${scale},c=${spec.color},o=${spec.outline},sh=${spec.shadow ? 1 : 0}`;
}

/** The spec of a `cursor:` URL; null for any other string or an invalid spec. */
export function parseCursorSpriteUrl(url: string): CursorSpriteSpec | null {
  if (!url.startsWith(SCHEME)) return null;

  const pairs = new Map(
    url
      .slice(SCHEME.length)
      .split(',')
      .map((part) => part.split('=') as [string, string])
  );
  const skin = pairs.get('skin') as CursorSkin;
  const scale = Number(pairs.get('s'));
  const [color, outline, shadow] = [pairs.get('c') ?? '', pairs.get('o') ?? '', pairs.get('sh') ?? ''];

  if (!SKINS.includes(skin) || !validScale(scale, skin) || !validColors(color, outline, shadow)) return null;

  return { skin, scale, color, outline, shadow: shadow === '1' };
}

function validScale(scale: number, skin: CursorSkin): boolean {
  return scale >= MIN_SCALE && scale <= (skin === 'ring' ? RING_MAX_SCALE : MAX_SCALE);
}

function validColors(color: string, outline: string, shadow: string): boolean {
  return HEX.test(color) && HEX.test(outline) && ['0', '1'].includes(shadow);
}

/** A deterministic file name for a spec, e.g. `cursor-arrow-1a2b3c4d.png`. */
export function cursorSpriteFileName(spec: CursorSpriteSpec): string {
  return `cursor-${spec.skin}-${fnv1a32(cursorSpriteUrl(spec)).toString(16).padStart(8, '0')}.png`;
}

/** A colour as the 6-hex sprite colour (no `#`), or null when it does not parse. */
export function cursorHex(color: string | undefined): string | null {
  const paint = color ? parseColor(color) : null;

  return paint ? rgbToHex(paint.rgb).slice(1).toLowerCase() : null;
}

/** An even, at least 2 px size expression: `base` px times the per-frame `factor` expression. */
export function evenSize(base: number, factor: string): string {
  return `max(2,2*trunc(${fmt(base / 2)}*(${factor})+0.5))`;
}
