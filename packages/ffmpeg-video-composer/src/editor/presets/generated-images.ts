// Images the engine generates at compile time instead of fetching: a `panel:` URL (rounded caption
// panel, rounded-panel.ts), a `sprite:` URL (fx sprite, fx-sprites.ts), a `trace:` URL (a path graphic's
// stroke or arc-length mask, path-raster.ts), a `shape:` URL (a shape graphic's filled outline,
// shape-raster.ts), a `mask:` URL (a shape mask, mask-raster.ts) or a `cursor:` URL (a walkthrough cursor skin,
// cursor-sprite.ts). The asset stage writes the bytes to the
// build FS under `name`, so the same URL is a cache hit on every platform.

import { parsePanelUrl, panelFileName, roundedPanelPng } from './rounded-panel';
import { parseSpriteUrl, spriteFileName, spritePng } from './fx-sprites';
import { parseShapeUrl, shapeFileName, shapePng } from './shape-raster';
import { maskFileName, maskPng, maskUrlProblem, parseMaskUrl } from './mask-raster';
import { parseTraceUrl, traceFileName, tracePng } from './path-raster';
import { cursorSpriteFileName, cursorSpritePng, parseCursorSpriteUrl } from './cursor-sprite';

export interface GeneratedImage {
  /** Deterministic file name, unique per spec. */
  name: string;
  /** Log label. */
  label: 'Panel' | 'Sprite' | 'Trace' | 'Shape' | 'Mask' | 'Cursor';
  produce: () => Uint8Array;
}

const SCHEMES = ['panel:', 'sprite:', 'trace:', 'shape:', 'mask:', 'cursor:'] as const;

/** True for a URL in one of the generated-image schemes (valid or not): it is never a file path or a download. */
export function isGeneratedUrl(url: string): boolean {
  return SCHEMES.some((scheme) => url.startsWith(scheme));
}

/** The generated image a URL describes, or null for an ordinary (fetchable) URL. */
export function generatedImage(url: string): GeneratedImage | null {
  const panel = parsePanelUrl(url);

  if (panel) return { name: panelFileName(panel), label: 'Panel', produce: () => roundedPanelPng(panel) };

  const trace = parseTraceUrl(url);

  if (trace) return { name: traceFileName(trace), label: 'Trace', produce: () => tracePng(trace) };

  const shape = parseShapeUrl(url);

  if (shape) return { name: shapeFileName(shape), label: 'Shape', produce: () => shapePng(shape) };

  const mask = parseMaskUrl(url);
  const problem = maskUrlProblem(url);

  if (problem) throw new Error(`invalid mask URL: ${problem}`);

  if (mask) return { name: maskFileName(mask), label: 'Mask', produce: () => maskPng(mask) };

  const cursor = parseCursorSpriteUrl(url);

  if (cursor) return { name: cursorSpriteFileName(cursor), label: 'Cursor', produce: () => cursorSpritePng(cursor) };

  const sprite = parseSpriteUrl(url);

  return sprite ? { name: spriteFileName(sprite), label: 'Sprite', produce: () => spritePng(sprite) } : null;
}
