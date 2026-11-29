// SVG images (a logo, a watermark): drawn to a PNG by the host before FFmpeg reads them. The rasteriser is a
// Node-only capability (resvg over WebAssembly, services/svg-raster-node), registered by the Node entry; this
// module is the slot the browser and React Native builds can load, where none is ever registered and
// validation reports image_svg_unsupported.

/** `width` in px, when the drawn width is known; without it the SVG's own width (or viewBox width) is kept. */
export type SvgRasteriser = (svg: Uint8Array, options: { width?: number }) => Promise<Uint8Array>;

/** The largest SVG source read, so a hostile file cannot stall the render. */
export const SVG_MAX_BYTES = 5 * 1024 * 1024;

/** The widest PNG an SVG is drawn to. */
export const SVG_MAX_WIDTH = 4096;

export const SVG_EXPORT_HINT = 'This host cannot draw SVG; export it as PNG.';

let registered: SvgRasteriser | null = null;

export function setSvgRasteriser(rasterise: SvgRasteriser | null): void {
  registered = rasterise;
}

export function svgRasteriser(): SvgRasteriser | null {
  return registered;
}

/** Whether this host can draw SVG images. */
export function hasSvgRasteriser(): boolean {
  return registered !== null;
}

/** Whether a url or path names an SVG file (a query string is ignored). */
export function isSvgUrl(url: string): boolean {
  return /\.svg(\?.*)?$/i.test(url.trim());
}

/**
 * The PNG width for an image drawn `drawnWidth` px wide: twice that for a crisp edge, capped. With no pixel
 * width known (an unscaled input, a scale relative to the image's own `iw`) undefined: the SVG's own size.
 */
export function svgRasterWidth(drawnWidth: number | undefined): number | undefined {
  if (drawnWidth === undefined) return undefined;

  return Math.min(SVG_MAX_WIDTH, Math.max(1, Math.round(drawnWidth * 2)));
}
