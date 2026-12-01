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

// The Expo app draws no output-frame monitor of its own. The one reader is the export resolution picker: whether
// 4K is offered depends on the size of the OUTPUT frame (OpenH264 opens at most 9,437,184 pixels), not on where
// authored pixels sit.
const EXPO_OUTPUT_FRAME_READERS = new Set(['features/templates/components/WizardStepViews.tsx']);

const expoSrc = path.resolve(src, '../../leclap-expo/src');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);

    if (entry.isDirectory()) return sources(file);

    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [file] : [];
  });
}

// The code with comments removed: a mention in prose is not a read.
const code = (file: string): string =>
  readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');

// The identifier itself, so an alias, a re-export or passing it as a value is caught as well as a call.
const readersOf = (root: string): string[] =>
  sources(root)
    .filter((file) => /\bframeKeyOf\b/.test(code(file)))
    .map((file) => path.relative(root, file));

describe('authored-pixel paths measure in the authored frame', () => {
  it('only the monitor and the player read the output frame key in the web app', () => {
    expect(readersOf(src).filter((file) => !OUTPUT_FRAME_READERS.has(file))).toEqual([]);
  });

  it('the Expo app reads none outside its allow-list', () => {
    expect(readersOf(expoSrc).filter((file) => !EXPO_OUTPUT_FRAME_READERS.has(file))).toEqual([]);
  });

  it('sees through comments but not code (the scanner itself works)', () => {
    expect(readersOf(src)).toEqual(expect.arrayContaining([...OUTPUT_FRAME_READERS]));
  });

  it('the geometry, drag and drop modules take their frame from authoredKeyOf', () => {
    for (const file of [
      'presentation/components/admin/editor-shell/EditorPanelSwitch.tsx',
      'presentation/components/admin/editor-shell/ElementBlock.tsx',
      'presentation/components/admin/editor-shell/PartialPanelSwitch.tsx',
      'presentation/components/admin/editor-shell/fx-preview/preview-env.ts',
      'presentation/components/admin/editor/WholeVideoAnimations.tsx',
    ]) {
      expect(code(path.join(src, file)), file).toMatch(/\bauthoredKeyOf\b/);
    }
  });
});
