// The built-in cursor skins as compile-time sprites (`cursor:` URLs): the silhouettes of cursor-shapes.ts (arrows,
// hands, a touch point, an I-beam, the page's other cursors, plus the click ripple's ring, drawn the same way so it
// reads on light and dark UI alike), each rendered at its exact on-screen size with a rim and a drop shadow baked in.
// Plain arithmetic into a Uint8Array, like fx-sprites.ts, computed at compile time from the same inputs on Node, Hermes
// and WASM, and no blur or outline filter runs in FFmpeg. (The sketch skin's pen strokes use sin and hypot, which a
// platform's maths library may round differently in the last bit: coverage is quantised to 8 bits, so a flipped byte is
// rare.)
//
// Colour convention: straight alpha, and where the sprite is fully transparent its RGB is the outermost layer's colour
// (the shadow's black, else the rim's), so scaling it for the press never pulls a foreign fringe in.

import { fnv1a32 } from '../../core/determinism/hash';
import { parseColor, rgbToHex } from '../../core/color-contrast';
import { fmt } from '../../core/motion/hermite';
import { CURSOR_SHAPES, type CursorShape, type CursorSkin } from './cursor-shapes';
import { encodePng, type PngImage } from './png-encode';

export type { CursorSkin } from './cursor-shapes';

export interface CursorSpriteSpec {
  skin: CursorSkin;
  /** Design pixels to sprite pixels: 1 draws the arrow about 24 px tall. */
  scale: number;
  /** Body and rim colours, 6-hex without `#`. */
  color: string;
  outline: string;
  shadow: boolean;
  /**
   * Supersampled (2 or 4): the sprite is drawn at `scale` (already that many times its on-screen size) with a fully
   * transparent margin of two grid cells and sides a multiple of two cells, so a leg can crop it by up to two cells
   * and scale it down by the grid to place it between pixels (layout-cursor-subpixel.ts).
   */
  grid?: number;
}

/** The sprite's size and its hotspot (the pixel that points), in sprite pixels. */
export interface CursorSpriteLayout {
  w: number;
  h: number;
  hx: number;
  hy: number;
}

const SCHEME = 'cursor:';
const SKINS: readonly string[] = Object.keys(CURSOR_SHAPES);
const RIM = 1.5;
/** Two layers under the rim: a tight one that sets the pointer on the page, a wide one that lifts it off. */
const SHADOWS = [
  { alpha: 0.22, offset: 0.6, soft: 1.1 },
  { alpha: 0.3, offset: 2.1, soft: 4.2 },
] as const;
const MIN_SCALE = 0.25;
const MAX_SCALE = 8;
/**
 * The ring goes larger: the ripple around the largest cursor (192 px, layout-walkthrough-cursor.ts) is 24× its design,
 * and drawing it at that size keeps its stroke a fine line where scaling a smaller sprite up would thicken it.
 */
export const RING_MAX_SCALE = 24;
const HEX = /^[0-9a-f]{6}$/;
const GRIDS = [2, 4];

/** Each skin's body and rim when the template names neither: dark on white, or white on a dark rim for the light ones. */
export const CURSOR_SKIN_COLORS: Record<Exclude<CursorSkin, 'ring'>, { color: string; outline: string }> = {
  arrow: { color: '#111111', outline: '#ffffff' },
  'arrow-light': { color: '#ffffff', outline: '#111111' },
  'arrow-bold': { color: '#ffffff', outline: '#111111' },
  'arrow-round': { color: '#111111', outline: '#ffffff' },
  'arrow-sketch': { color: '#ffffff', outline: '#1d1d1f' },
  hand: { color: '#111111', outline: '#ffffff' },
  grab: { color: '#111111', outline: '#ffffff' },
  grabbing: { color: '#111111', outline: '#ffffff' },
  dot: { color: '#111111', outline: '#ffffff' },
  touch: { color: '#6e6e78', outline: '#ffffff' },
  ibeam: { color: '#111111', outline: '#ffffff' },
  crosshair: { color: '#111111', outline: '#ffffff' },
  'not-allowed': { color: '#111111', outline: '#ffffff' },
  'resize-x': { color: '#111111', outline: '#ffffff' },
  'resize-y': { color: '#111111', outline: '#ffffff' },
};

function shapeOf(skin: CursorSkin): CursorShape {
  return CURSOR_SHAPES[skin];
}

interface Metrics {
  rim: number;
  pad: number;
}

function metricsOf(spec: CursorSpriteSpec): Metrics {
  const shape = shapeOf(spec.skin);
  const rim = Math.min(shape.stroke?.rim ?? Number.POSITIVE_INFINITY, Math.max(1, (shape.rim ?? RIM) * spec.scale));
  const reach = spec.shadow ? Math.max(...SHADOWS.map(({ offset, soft }) => offset + soft)) * spec.scale : 0;

  return { rim, pad: Math.ceil(rim + reach + 1) };
}

function roundUp(value: number, step: number): number {
  return step * Math.ceil(value / step);
}

export function cursorSpriteLayout(spec: CursorSpriteSpec): CursorSpriteLayout {
  const { bounds, hotspot } = shapeOf(spec.skin);
  const grid = spec.grid ?? 1;
  // A gridded sprite keeps two clear cells on every side, which a sub-pixel crop may take off.
  const pad = metricsOf(spec).pad + (grid > 1 ? 2 * grid : 0);

  return {
    w: roundUp((bounds.x1 - bounds.x0) * spec.scale + 2 * pad, 2 * grid),
    h: roundUp((bounds.y1 - bounds.y0) * spec.scale + 2 * pad, 2 * grid),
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
function spriteDistance(
  shape: CursorShape,
  layout: CursorSpriteLayout,
  scale: number
): (x: number, y: number) => number {
  const half = shape.stroke ? Math.min(shape.stroke.half * scale, shape.stroke.max) : 0;

  return (x, y) =>
    shape.distance(shape.hotspot[0] + (x - layout.hx) / scale, shape.hotspot[1] + (y - layout.hy) / scale) * scale -
    half;
}

/** How much of each layer a pixel shows, front to back: the body, its rim (or ink), the shadow. */
type Weights = [body: number, rim: number, shadow: number];

function rimUnder(d: number, rim: number, shadow: number): Weights {
  const body = coverage(d);
  const edge = coverage(d - rim);

  return [body, edge * (1 - body), shadow * (1 - edge) * (1 - body)];
}

// A hand's: its creases, in the rim's colour, over the body.
function creased(d: number, crease: number, rim: number, shadow: number): Weights {
  const [body, edge, ground] = rimUnder(d, rim, shadow);
  const line = body * coverage(crease);

  return [body - line, edge + line, ground];
}

// The touch point's: a translucent body inside its rim, and no shadow seen through it.
function glassed(d: number, opacity: number, rim: number, shadow: number): Weights {
  const [body, edge, ground] = rimUnder(d, rim, shadow);

  return [body * opacity, edge, ground];
}

// The sketch's: its ink over the body over the shadow.
function inkOver(d: number, ink: number, shadow: number): Weights {
  const line = coverage(ink);
  const body = coverage(d) * (1 - line);

  return [body, line, shadow * (1 - line) * (1 - coverage(d))];
}

// The weights at a sprite pixel, as its shape draws them.
function weightsOf(shape: CursorShape, layout: CursorSpriteLayout, scale: number, rim: number) {
  const { crease, glass, ink } = shape;

  function design(x: number, y: number): [number, number] {
    return [shape.hotspot[0] + (x - layout.hx) / scale, shape.hotspot[1] + (y - layout.hy) / scale];
  }

  return (d: number, x: number, y: number, shadow: number): Weights => {
    if (ink) return inkOver(d, ink(...design(x, y), scale), shadow);

    if (crease) return creased(d, crease(...design(x, y)) * scale, rim, shadow);

    if (glass) return glassed(d, glass(d / scale), rim, shadow);

    return rimUnder(d, rim, shadow);
  };
}

// The silhouette's signed distance at the centre of every sprite pixel, row by row. Measured once: the shadow layers
// read it again, shifted, where measuring the shape again for each would triple the work.
function distanceField(shape: CursorShape, layout: CursorSpriteLayout, scale: number): Float64Array {
  const distanceAt = spriteDistance(shape, layout, scale);
  const field = new Float64Array(layout.w * layout.h);

  for (let i = 0; i < field.length; i++) field[i] = distanceAt((i % layout.w) + 0.5, Math.floor(i / layout.w) + 0.5);

  return field;
}

// The shadow at a sprite pixel: its layers, each the rim's silhouette shifted down and softened, one over the other.
function shadowOf(spec: CursorSpriteSpec, field: Float64Array, width: number, rim: number) {
  if (!spec.shadow) return () => 0;

  const layers = SHADOWS.map(({ alpha, offset, soft }) => {
    const drop = offset * spec.scale;

    // Between two rows: the share of the upper one.
    return { alpha, reach: soft * spec.scale, rows: Math.ceil(drop), upper: 1 - (Math.ceil(drop) - drop) };
  });

  return (px: number, py: number) => {
    let clear = 1;

    for (const { alpha, reach, rows, upper } of layers) {
      // Nothing above the sprite: its padding keeps the silhouette further than any layer reaches.
      if (py < rows) continue;

      const at = (py - rows) * width + px;
      const distance = field[at] * upper + field[at + width] * (1 - upper);

      clear *= 1 - alpha * (1 - smoothstep(-reach, reach, distance - rim));
    }

    return 1 - clear;
  };
}

/** The sprite's RGBA pixels (straight alpha). */
export function cursorSpriteImage(spec: CursorSpriteSpec): PngImage {
  const shape = shapeOf(spec.skin);
  const layout = cursorSpriteLayout(spec);
  const { rim } = metricsOf(spec);
  const [fill, edge] = [hexRgb(spec.color), hexRgb(spec.outline)];
  const ground: [number, number, number] = spec.shadow ? [0, 0, 0] : edge;
  const data = new Uint8Array(layout.w * layout.h * 4);
  const field = distanceField(shape, layout, spec.scale);
  const shadowAt = shadowOf(spec, field, layout.w, rim);
  const weightsAt = weightsOf(shape, layout, spec.scale, rim);

  for (let py = 0; py < layout.h; py++) {
    for (let px = 0; px < layout.w; px++) {
      const at = py * layout.w + px;
      const d = field[at];
      // No shadow shows under the rim.
      const covered = !shape.ink && d <= rim - 0.5;
      const [body, line, shadow] = weightsAt(d, px + 0.5, py + 0.5, covered ? 0 : shadowAt(px, py));
      const alpha = body + line + shadow;

      for (let c = 0; c < 3; c++) {
        data[at * 4 + c] = alpha > 0 ? Math.round((fill[c] * body + edge[c] * line) / alpha) : ground[c];
      }

      data[at * 4 + 3] = Math.round(255 * alpha);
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

  const grid = spec.grid && spec.grid > 1 ? `,g=${spec.grid}` : '';

  return `${SCHEME}skin=${spec.skin},s=${scale},c=${spec.color},o=${spec.outline},sh=${spec.shadow ? 1 : 0}${grid}`;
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

  const grid = pairs.has('g') ? Number(pairs.get('g')) : 1;

  if (!SKINS.includes(skin) || !validScale(scale, skin, grid) || !validColors(color, outline, shadow)) return null;

  return { skin, scale, color, outline, shadow: shadow === '1', ...(grid > 1 && { grid }) };
}

// A gridded sprite is that many times larger: the cap grows with it (a 192 px cursor at grid 4 is 768 px tall).
function validScale(scale: number, skin: CursorSkin, grid: number): boolean {
  if (grid !== 1 && (skin === 'ring' || !GRIDS.includes(grid))) return false;

  return scale >= MIN_SCALE && scale <= (skin === 'ring' ? RING_MAX_SCALE : MAX_SCALE * grid);
}

function validColors(color: string, outline: string, shadow: string): boolean {
  return HEX.test(color) && HEX.test(outline) && ['0', '1'].includes(shadow);
}

/**
 * Which drawing of the skins this is: bump it whenever a shape, a rim or a shadow changes. A build folder keeps its
 * sprites and reads them back by name, so a new drawing needs a new name.
 */
export const CURSOR_SPRITE_REVISION = 2;

/** A deterministic file name for a spec and this drawing of it, e.g. `cursor-arrow-1a2b3c4d.png`. */
export function cursorSpriteFileName(spec: CursorSpriteSpec): string {
  return `cursor-${spec.skin}-${fnv1a32(`${CURSOR_SPRITE_REVISION}:${cursorSpriteUrl(spec)}`)
    .toString(16)
    .padStart(8, '0')}.png`;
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
