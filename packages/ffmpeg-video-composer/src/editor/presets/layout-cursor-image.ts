// A project's own cursor image (`cursor.skin: { image, hotspot }`): a PNG or WebP the host loaded and vouched for
// (ProjectConfig.cursorImages, by the string the template wrote; the CLI reads it from inside the project only). The
// engine never opens the path itself: it reads the host's entry, and the file reaches FFmpeg as one `-i` through the
// staged extra inputs, read by its type alone: the image2 demuxer with no file-name pattern (a `%d` in the name is
// literal), the PNG or WebP decoder pinned, and no frame past CURSOR_IMAGE_MAX² pixels whatever the header says.
//
// The image is fitted in a square of the cursor height (its longer side at that height, its aspect kept), drawn on the
// same grid as the built-in sprites (layout-cursor-subpixel.ts): CURSOR_GRID times larger, with two clear cells around
// it and sides a multiple of two cells, so the leg's crop and area scale place it by quarter pixels and the press
// scales it about its hotspot. The drop shadow is the built-in one, made from the image's alpha: a black copy at
// SHADOW_ALPHA, offset down and blurred. All of it runs once, before `loop` repeats the finished sprite.
// Filters: format, scale, pad, split, colorchannelmixer, gblur, overlay, loop: all on the device allowlist. A build
// without one of IMAGE_NEEDS draws the built-in arrow instead.

import type { Filter, FilterGraphChain } from '../../core/types';
import { fmt } from '../../core/motion/hermite';
import { CURSOR_GRID, type GridWindow } from './layout-cursor-subpixel';
import type { CursorEnv } from './layout-cursor-canvas';

/** The raster types a cursor image may have: each pins FFmpeg's decoder. */
export type CursorImageType = 'png' | 'webp';

/** An image the host loaded for a cursor skin: where FFmpeg reads it, its pixel size and its type from its bytes. */
export interface CursorImage {
  path: string;
  width: number;
  height: number;
  type: CursorImageType;
}

export interface CursorImageSkin {
  image: string;
  hotspot: readonly [number, number];
}

/** The largest side of a cursor image, in pixels: past it the image is not drawn (the CLI refuses it first). */
export const CURSOR_IMAGE_MAX = 512;
// The types a host may give (a runtime value: the host is not type-checked).
const IMAGE_TYPES: readonly string[] = ['png', 'webp'];
/** The filters the image sprite adds to a built-in cursor's: past them, the arrow is drawn. */
const IMAGE_NEEDS = ['format', 'pad', 'split', 'colorchannelmixer', 'gblur'];
/** The largest side the image is drawn at before the window scales it up (the built-in sprites' cap: 8 × 24 px). */
const DRAWN_MAX = 192;
/** The sprites' design height: the built-in shadow is sized in its pixels (cursor-sprite.ts). */
const DESIGN = 24;
const SHADOW_ALPHA = 0.32;
const SHADOW_OFFSET = 1.5;
const SHADOW_SOFT = 1.6;

/** The image sprite on the grid: the window the leg crops (GridWindow) and how the image is laid in it. */
export interface ImageGrid extends GridWindow {
  /** The whole sprite, in sprite px (sides a multiple of two cells). */
  layout: { w: number; h: number };
  /** The image body once scaled, and its top-left corner in the sprite. */
  body: { w: number; h: number; x: number; y: number };
  /** The shadow's offset down and its blur, in sprite px; null without one. */
  shadow: { dy: number; sigma: number } | null;
}

function roundUp(value: number, step: number): number {
  return step * Math.ceil(value / step);
}

function even(value: number): number {
  return Math.max(2, 2 * Math.round(value / 2));
}

function clamp(value: number, max: number): number {
  return Math.min(max, Math.max(0, value));
}

/**
 * The grid sprite of `image` drawn at `height` canvas px (its longer side), the hotspot in image px. A cursor taller
 * than DRAWN_MAX is drawn there and its window scaled up, as a built-in sprite past its cap is.
 */
export function imageGrid(image: CursorImage, hotspot: readonly [number, number], height: number, shadow: boolean) {
  const G = CURSOR_GRID;
  const longer = Math.max(image.width, image.height);
  const drawn = Math.min(DRAWN_MAX, height);
  const up = height / drawn;
  const body = {
    w: Math.max(1, Math.round((drawn * G * image.width) / longer)),
    h: Math.max(1, Math.round((drawn * G * image.height) / longer)),
  };
  const unit = (drawn * G) / DESIGN;
  const shade = shadow ? { dy: SHADOW_OFFSET * unit, sigma: (SHADOW_SOFT * unit) / 2 } : null;
  const margin = (shade ? Math.ceil(shade.dy + 2 * SHADOW_SOFT * unit + 1) : 0) + 2 * G;
  const layout = { w: roundUp(body.w + 2 * margin, 2 * G), h: roundUp(body.h + 2 * margin, 2 * G) };
  const win = { w: layout.w - 2 * G, h: layout.h - 2 * G };
  const rest = { w: even((win.w * up) / G), h: even((win.h * up) / G) };
  const hx = margin + (clamp(hotspot[0], image.width) * body.w) / image.width;
  const hy = margin + (clamp(hotspot[1], image.height) * body.h) / image.height;

  return {
    layout,
    body: { ...body, x: margin, y: margin },
    shadow: shade,
    win,
    rest,
    hx: (hx * rest.w) / win.w,
    hy: (hy * rest.h) / win.h,
  } satisfies ImageGrid;
}

/** Why the host's image cannot be drawn, or null. */
function imageProblem(image: CursorImage): string | null {
  if (!IMAGE_TYPES.includes(image.type)) return 'its type is not PNG or WebP';

  const sides = [image.width, image.height];

  if (sides.some((side) => !Number.isInteger(side) || side < 1)) return 'its size is not known';

  if (sides.some((side) => side > CURSOR_IMAGE_MAX)) {
    return `it is ${image.width}x${image.height}, more than ${CURSOR_IMAGE_MAX} px a side`;
  }

  return typeof image.path === 'string' && image.path !== '' ? null : 'it has no path';
}

// Why the skin's image cannot be drawn with this build and this host, or null.
function unusable(skin: CursorImageSkin, image: CursorImage | undefined, env: CursorEnv): string | null {
  const missing = IMAGE_NEEDS.find((filter) => env.missing?.has(filter));

  if (missing) return `this FFmpeg build has no ${missing}`;

  return image ? imageProblem(image) : `the host loaded no image named "${skin.image}"`;
}

/** The host's image for a skin; null, with an advisory saying the built-in arrow is drawn instead, when there is none. */
export function loadedImage(skin: CursorImageSkin, env: CursorEnv): CursorImage | null {
  const images = env.images;
  const image = images && Object.hasOwn(images, skin.image) ? images[skin.image] : undefined;
  const problem = unusable(skin, image, env);

  if (!problem) return image as CursorImage;

  env.warn?.(`[cursor_skin_unavailable] ${env.owner}: ${problem}, so the cursor is drawn with the arrow skin`);

  return null;
}

/** Warns once when the hotspot leaves the image: it is clamped to its edge. */
export function checkHotspot(skin: CursorImageSkin, image: CursorImage, env: CursorEnv): void {
  const [x, y] = skin.hotspot;

  if (x <= image.width && y <= image.height) return;

  env.warn?.(
    `[cursor_skin_hotspot_outside] ${env.owner}: the hotspot [${x}, ${y}] leaves the ${image.width}x${image.height} cursor image, clamped to its edge`
  );
}

function pad(grid: ImageGrid, dy = 0): Filter {
  const { layout, body } = grid;

  return { type: 'pad', value: `${layout.w}:${layout.h}:${body.x}:${fmt(body.y + dy)}:color=black@0` };
}

/**
 * The chains that turn the image input `label` into the finished grid sprite on `out`, once, then repeat it: scaled
 * to the body (an area scale when it shrinks), laid in its clear margin, over its shadow.
 */
export function imageSpriteChains(grid: ImageGrid, image: CursorImage, label: string, out: string): FilterGraphChain[] {
  const shrinks = grid.body.h < image.height;
  const head: Filter[] = [
    { type: 'format', value: 'rgba' },
    { type: 'scale', value: `${grid.body.w}:${grid.body.h}:flags=${shrinks ? 'area' : 'bicubic'}` },
  ];
  const hold: Filter = { type: 'loop', value: 'loop=-1:size=1' };

  if (!grid.shadow) return [{ inputs: [label], filters: [...head, pad(grid), hold], outputs: [out] }];

  const [body, shade, shaded] = [`${out}_b`, `${out}_s`, `${out}_d`];
  const black = 'rr=0:rg=0:rb=0:gr=0:gg=0:gb=0:br=0:bg=0:bb=0';

  return [
    { inputs: [label], filters: [...head, { type: 'split', value: '2' }], outputs: [body, shade] },
    {
      inputs: [shade],
      filters: [
        { type: 'colorchannelmixer', value: `${black}:aa=${SHADOW_ALPHA}` },
        pad(grid, Math.round(grid.shadow.dy)),
        { type: 'gblur', value: `sigma=${fmt(grid.shadow.sigma)}` },
      ],
      outputs: [shaded],
    },
    { inputs: [body], filters: [pad(grid)], outputs: [`${body}p`] },
    { inputs: [shaded, `${body}p`], filters: [{ type: 'overlay', value: 'format=rgb' }, hold], outputs: [out] },
  ];
}
