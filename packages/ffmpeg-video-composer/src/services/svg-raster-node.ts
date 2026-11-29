// Node only: draws an SVG to a transparent PNG with resvg (WebAssembly, shared with the HTML layers).
// Registered by the Node entry (registerSvgRasteriser); the browser and React Native builds never import it.
// resvg's defaults apply and no resourcesDir is given: an <image href> to a URL or a file is not loaded.

import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { sharedResvg } from '@/core/html/satori-raster';
import { SVG_MAX_BYTES, SVG_MAX_WIDTH, setSvgRasteriser } from '@/core/svg-raster';
import { HTML_WASM_FILES } from '@/core/html/html-engine';

const requireModule = createRequire(import.meta.url);

function readResvgWasm(): Promise<Uint8Array<ArrayBuffer>> {
  const { package: name, file } = HTML_WASM_FILES.resvg;

  return fs.readFile(requireModule.resolve(`${name}/${file}`));
}

// The SVG's own width (its `width`, else its viewBox width), read from an instance freed straight after.
function intrinsicWidth(resvg: Awaited<ReturnType<typeof sharedResvg>>, text: string): number {
  const probe = new resvg.Resvg(text);

  try {
    return probe.width;
  } finally {
    probe.free();
  }
}

/** PNG bytes of `svg` at `options.width` pixels wide, else at its own width (capped at 4096), transparency kept. */
export async function rasteriseSvg(svg: Uint8Array, options: { width?: number }): Promise<Uint8Array> {
  if (svg.byteLength > SVG_MAX_BYTES) {
    throw new Error(`The SVG is ${svg.byteLength} bytes, over the ${SVG_MAX_BYTES / (1024 * 1024)} MB limit`);
  }

  const text = new TextDecoder().decode(svg);

  if (!/<svg[\s>]/i.test(text)) {
    throw new Error('The file is not an SVG (no <svg> element)');
  }

  const resvg = await sharedResvg(readResvgWasm);
  const asked = options.width ?? intrinsicWidth(resvg, text);
  const width = Math.min(SVG_MAX_WIDTH, Math.max(1, Math.round(asked)));
  // Each wasm object is freed once read: none is garbage-collected on the JS side.
  const drawer = new resvg.Resvg(text, { fitTo: { mode: 'width', value: width } });

  try {
    const image = drawer.render();

    try {
      return image.asPng();
    } finally {
      image.free();
    }
  } finally {
    drawer.free();
  }
}

/** Lets the Node entry draw SVG images; the browser and React Native entries never call it. */
export function registerSvgRasteriser(): void {
  setSvgRasteriser(rasteriseSvg);
}
