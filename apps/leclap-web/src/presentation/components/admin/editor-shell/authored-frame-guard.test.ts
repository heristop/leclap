// @vitest-environment node
// Pixels (drags, drops, sugar, overlay geometry, font scale, new elements) are measured in the frame the template is
// AUTHORED in (`authoredKeyOf`, the engine's own authoredOrientation). `frameKeyOf` is the OUTPUT frame: only the
// monitor that draws it may read it. A new consumer reaching for it would silently mis-measure an imported
// orientation + aspect template (authored 1280x720, drawn in 2160x720).
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

// Draws the output frame (the monitor's size and the player's frame fit); passes the authored key on for geometry.
const OUTPUT_FRAME_READERS = new Set([
  'presentation/components/admin/editor-shell/EditorMonitor.tsx',
  'presentation/components/admin/editor-shell/program-player.tsx',
]);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);

    if (entry.isDirectory()) return sources(file);

    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [file] : [];
  });
}

describe('authored-pixel paths measure in the authored frame', () => {
  it('only the monitor and the player read the output frame key', () => {
    const readers = sources(src)
      .filter((file) => /\bframeKeyOf\(/.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(src, file));

    expect(readers.filter((file) => !OUTPUT_FRAME_READERS.has(file))).toEqual([]);
  });

  it('the geometry, drag and drop modules take their frame from authoredKeyOf', () => {
    for (const file of [
      'presentation/components/admin/editor-shell/EditorPanelSwitch.tsx',
      'presentation/components/admin/editor-shell/ElementBlock.tsx',
      'presentation/components/admin/editor-shell/PartialPanelSwitch.tsx',
      'presentation/components/admin/editor-shell/fx-preview/preview-env.ts',
      'presentation/components/admin/editor/WholeVideoAnimations.tsx',
    ]) {
      expect(readFileSync(path.join(src, file), 'utf8'), file).toMatch(/\bauthoredKeyOf\(/);
    }
  });
});
