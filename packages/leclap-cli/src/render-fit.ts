import { nodeGlyphWarnings, nodeLabelFit, type GeometryWarning, type ProjectConfig } from 'ffmpeg-video-composer';
import { EngineFailure } from './render-errors.js';

function stderr(line: string): void {
  process.stderr.write(line);
}

/**
 * The copy checks of a render. A comparison label or chip that does not fit its pill or pane is a copy bug the
 * render would bake in: refuse it, naming each authored field and the widths. A character the chosen font has
 * no glyph for draws as a box: say so (glyph_missing, on stderr so `--json` stays parseable) and go on.
 */
export async function checkCopy(
  template: unknown,
  config: ProjectConfig,
  write: (line: string) => void = stderr
): Promise<GeometryWarning[]> {
  const { fields, project, assetsDir, fontDirs, format } = config;
  const options = { fields, project, assetsDir, fontDirs };
  // Measured in the format the render selects (`--format`, a `--formats` pass): its canvas, its `formats` entry.
  const { errors, warnings } = await nodeLabelFit(template, { ...options, format });

  if (errors.length > 0) throw new EngineFailure(errors.map((error) => `${error.path}: ${error.message}`).join('\n'));

  const gaps = [...warnings.filter((w) => w.code === 'glyph_missing'), ...(await nodeGlyphWarnings(template, options))];

  for (const gap of gaps) write(`! ${gap.path}: ${gap.message}\n`);

  return gaps;
}
