// The poster of an export: what it is drawn from, and the engine call that draws it in the browser.
import { posterDescriptorBrowser, renderPosterBrowser } from 'ffmpeg-video-composer/src/browser.ts';
import type BrowserFilesystemAdapter from 'ffmpeg-video-composer/src/platform/filesystem/BrowserFilesystemAdapter.ts';
import type { TemplateDescriptor } from 'ffmpeg-video-composer/src/core/types.d.ts';
import { compilationLogger } from '@/lib/logger';
import { loadSelfHostedHtmlWasm } from '@/infrastructure/html-engine';

import type { PosterImage, PosterSource } from './coreCompilationService';

interface PosterInput {
  blob: Blob;
  poster?: PosterSource;
}

// The footer's faces are the bundled ones the app serves; null when one cannot be fetched (the footer is dropped).
async function loadPosterFont(file: string): Promise<Uint8Array | null> {
  try {
    const response = await fetch(`/fonts/${file}`);

    return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

// The template as the render drew it, as the poster reads its moment and footer from; the authored template
// stands when it does not expand (the render reports that itself).
async function drawnDescriptor(
  descriptor: TemplateDescriptor,
  fields: Record<string, unknown>
): Promise<TemplateDescriptor> {
  try {
    return await posterDescriptorBrowser(descriptor, { fields });
  } catch (error) {
    console.warn('poster: the template did not expand, reading the moment from the authored one', error);

    return descriptor;
  }
}

// The render's output is removed from the filesystem once its bytes are in the blob (and the next render clears
// the filesystem), so the video is written back for the engine and removed after.
export async function renderPosterImage(
  filesystem: BrowserFilesystemAdapter,
  result: PosterInput,
  name: string
): Promise<PosterImage> {
  const source = result.poster;

  if (!source) throw new Error('This export has no poster source');

  await filesystem.writeFile(source.outputPath, new Uint8Array(await result.blob.arrayBuffer()));

  try {
    const poster = await renderPosterBrowser(
      source.outputPath,
      await drawnDescriptor(source.descriptor, source.fields),
      {
        name,
        sizeBytes: result.blob.size,
        loadHtmlWasm: loadSelfHostedHtmlWasm,
        loadFont: loadPosterFont,
      }
    );

    return { blob: new Blob([new Uint8Array(poster.bytes)], { type: 'image/webp' }), warnings: poster.warnings ?? [] };
  } finally {
    await filesystem.remove(source.outputPath).catch((error: unknown) => {
      compilationLogger.warn('Poster cleanup warning:', error);
    });
  }
}
