import {
  TemplateValidator,
  nodeGeometryWarnings,
  nodeGlyphWarnings,
  nodeLabelFit,
  type GeometryWarning,
  type ProjectConfig,
} from 'ffmpeg-video-composer';
import { EngineFailure } from './render-errors.js';

/** A validation advisory with the fix the validator knows, when it knows one. */
export type Advisory = GeometryWarning & { hint?: string };

function stderr(line: string): void {
  process.stderr.write(line);
}

/**
 * The copy checks of a render. A comparison label or chip that does not fit its pill or pane is a copy bug the
 * render would bake in: refuse it, naming each authored field and the widths. A character the chosen font has
 * no glyph for draws as a box: return it (glyph_missing) for the render to print, and go on.
 */
export async function checkCopy(template: unknown, config: ProjectConfig): Promise<GeometryWarning[]> {
  const { fields, project, assetsDir, fontDirs, format } = config;
  const options = { fields, project, assetsDir, fontDirs };
  // Measured in the format the render selects (`--format`, a `--formats` pass): its canvas, its `formats` entry.
  const { errors, warnings } = await nodeLabelFit(template, { ...options, format });

  if (errors.length > 0) throw new EngineFailure(errors.map((error) => `${error.path}: ${error.message}`).join('\n'));

  return [...warnings.filter((w) => w.code === 'glyph_missing'), ...(await nodeGlyphWarnings(template, options))];
}

/**
 * The advisories `validate` prints for the template a render is about to compile: the validator's own (the
 * evidence rules, the comparison findings) and the geometry ones, read with the content and project values.
 */
export async function validationAdvisories(template: unknown, config: ProjectConfig): Promise<Advisory[]> {
  const { fields, project } = config;
  const validator = new TemplateValidator();
  const { warnings = [] } = validator.validateTemplate(template, {
    ...(fields !== undefined && { fields }),
    ...(project !== undefined && { project }),
  });
  const advised = warnings.map((found): Advisory => ({
    path: found.path,
    message: found.message,
    code: found.code,
    severity: 'warn',
    approx: false,
    ...(found.hint && { hint: found.hint }),
  }));
  const geometry = await nodeGeometryWarnings(template as Parameters<typeof nodeGeometryWarnings>[0], { validator });

  return [...advised, ...geometry];
}

/** The union of the validation and the copy advisories, one per code and path. */
export function renderAdvisories(result: { warnings?: Advisory[] }, copy: Advisory[]): Advisory[] {
  const seen = new Set<string>();

  return [...(result.warnings ?? []), ...copy].filter((found) => {
    const key = `${found.code} ${found.path}`;

    if (seen.has(key)) return false;

    seen.add(key);

    return true;
  });
}

/** `! <path>: <message>` per advisory, its hint beneath as `  → <hint>`: on stderr, so `--json` stays parseable. */
export function printAdvisories(list: Advisory[], write: (line: string) => void = stderr): void {
  for (const found of list) {
    write(`! ${found.path}: ${found.message}\n`);

    if (found.hint) write(`  → ${found.hint}\n`);
  }
}
