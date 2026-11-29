// Draws an SVG image to a PNG in the build assets dir (never the user's library) before FFmpeg reads it.

import type AbstractFilesystem from '../../platform/filesystem/AbstractFilesystem';
import { fnv1a32 } from '@/core/determinism/hash';
import { SVG_EXPORT_HINT, isSvgUrl, svgRasterWidth, svgRasteriser } from '@/core/svg-raster';

/**
 * The staged PNG for the SVG at `source`, drawn `drawnWidth` px wide on screen (rasterised at twice that);
 * with no pixel width known, at the SVG's own size, as a PNG of that size would be drawn.
 */
export async function stageSvgRaster(
  filesystem: AbstractFilesystem,
  source: { path: string; url: string; drawnWidth?: number },
  assetsDir: string
): Promise<string> {
  const rasterise = svgRasteriser();

  if (!rasterise) {
    throw new Error(
      `image_svg_unsupported: "${source.url}" is an SVG, which this host cannot draw. ${SVG_EXPORT_HINT}`
    );
  }

  const width = svgRasterWidth(source.drawnWidth);
  const svg = await filesystem.readFile(source.path);
  const stem = (source.url.split('?')[0].split('/').at(-1) ?? 'image').replace(/\.svg$/i, '');
  // Keyed on the SVG text and the width, so an edited logo under the same name is drawn again.
  const key = fnv1a32(`${new TextDecoder().decode(svg)}@${width ?? 'intrinsic'}`).toString(36);
  const target = `${assetsDir}/${stem}-${key}.png`;

  if (await filesystem.stat(target)) return target;

  await filesystem.writeFile(target, await rasterise(svg, width === undefined ? {} : { width }));

  return target;
}

/**
 * An SVG image input drawn to a PNG in the build assets dir (never beside the user's file) at its own size:
 * an input's filters scale it from there, as they would a PNG; any other file is returned as it is.
 */
export async function rasteriseIfSvg(filesystem: AbstractFilesystem, url: string, path: string): Promise<string> {
  if (!isSvgUrl(url)) return path;

  return stageSvgRaster(filesystem, { path, url }, await filesystem.getBuildPath('assets'));
}
