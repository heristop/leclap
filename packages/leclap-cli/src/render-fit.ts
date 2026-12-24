import {
  TemplateValidator,
  nodeGeometryWarnings,
  nodeGlyphWarnings,
  nodeLabelFit,
  type FieldInput,
  type GeometryWarning,
  type MotionWarning,
  type ProjectConfig,
} from 'ffmpeg-video-composer';
import { EngineFailure } from './render-errors.js';
import { resolveAssetsDir } from './resolve-assets-dir.js';
import { backdropChecks } from './backdrop.js';
import { templateCaptureChecks } from './capture-size.js';
import { engineCaptureProbe } from './capture-probe.js';
import { musicBedAdvisories } from './music-bed.js';
import { degradedFailure, degradedSummary, missingFeatures } from './render-capability.js';

export { degradedSummary };

/** A validation advisory with the fix the validator knows, when it knows one. */
export type Advisory = Omit<GeometryWarning, 'severity'> & { severity: 'warn' | 'info'; hint?: string };

/** The one shape of an advisory in `validate --json` and `render --json`: the finding with its hint, when it has one. */
export function toAdvisory(found: {
  path: string;
  message: string;
  code: string;
  severity?: 'warn' | 'info';
  hint?: string;
}): Advisory {
  return {
    path: found.path,
    message: found.message,
    code: found.code,
    severity: found.severity ?? 'warn',
    approx: false,
    ...(found.hint && { hint: found.hint }),
  };
}

function stderr(line: string): void {
  process.stderr.write(line);
}

/**
 * The copy checks of a render. A comparison label or chip that does not fit its pill or pane is a copy bug the
 * render would bake in: refuse it, naming each authored field and the widths. A character the chosen font has
 * no glyph for draws as a box: return it (glyph_missing) for the render to print, and go on.
 */
export async function checkCopy(template: unknown, config: ProjectConfig): Promise<Advisory[]> {
  const { fields, project, assetsDir, fontDirs, format } = config;
  const options = { fields, project, assetsDir, fontDirs };
  // Measured in the format the render selects (`--format`, a `--formats` pass): its canvas, its `formats` entry.
  const { errors, warnings } = await nodeLabelFit(template, { ...options, format });

  if (errors.length > 0) throw new EngineFailure(errors.map((error) => `${error.path}: ${error.message}`).join('\n'));

  return [...warnings, ...(await nodeGlyphWarnings(template, options))];
}

// What `validate` says about the other hosts (browser, on-device): false in a render, which runs on Node.
const OTHER_HOSTS_ONLY = new Set(['trim_silence_host_only']);

/**
 * The advisories `validate` reports for the template a render is about to compile: the validator's own (the
 * evidence rules, the comparison findings), the geometry ones, the capture ones (a capture not the size of its viewport or a redact rect past it refuses, any other rect past it
 * advises) and the motion ones, read with the content and project values. The label-fit and glyph findings come from `checkCopy`.
 */
export async function validationAdvisories(
  template: unknown,
  config: ProjectConfig,
  measured?: Set<string>
): Promise<Advisory[]> {
  const { fields, project } = config;
  const validator = new TemplateValidator();
  const { warnings = [], success } = validator.validateTemplate(template, {
    ...(fields !== undefined && { fields }),
    ...(project !== undefined && { project }),
  });
  const advised = warnings.map(toAdvisory);
  const captures = await templateCaptureChecks(template, config, engineCaptureProbe, measured);

  const backdrop = await backdropChecks(template, config, {
    assetsDir: config.assetsDir ?? resolveAssetsDir(process.cwd()),
    accepted: config.trustedFiles ?? [],
  });
  const refused = [
    ...captures.errors.map((found) => `${found.path}: ${found.message}\n  → ${found.hint}`),
    ...backdrop.errors.map((found) => `${found.path}: ${found.message}`),
  ];

  if (refused.length > 0) throw new EngineFailure(refused.join('\n'));

  const geometry = await nodeGeometryWarnings(template as Parameters<typeof nodeGeometryWarnings>[0], { validator });

  const found = [
    ...advised,
    ...musicBedAdvisories(fields, project).map(toAdvisory),
    ...captures.warnings.map(toAdvisory),
    ...backdrop.warnings.map(toAdvisory),
    ...geometry,
    ...(success ? motionFindings(validator, template, { fields, project }, advised).map(toAdvisory) : []),
  ];

  return found.filter((advisory) => !OTHER_HOSTS_ONLY.has(advisory.code));
}

/**
 * The config the compile gets: the captures whose length `validationAdvisories` compared with their clip already
 * got their short-capture warning, so the engine is told not to repeat it for those. Any other capture (not probed,
 * no duration, a clip it could not read) is still the engine's to check.
 */
export function lengthsChecked(config: ProjectConfig, measured: ReadonlySet<string>): ProjectConfig {
  return measured.size > 0 ? { ...config, hostCheckedCaptureLengths: [...measured] } : config;
}

/**
 * The motion findings the validator did not already report (it shows the comparison ones with the content's values),
 * read with the render's values: the content and the project file (the cover moment of a merged scope needs both).
 */
export function motionFindings(
  validator: TemplateValidator,
  data: unknown,
  inputs: { fields?: Record<string, FieldInput>; project?: Record<string, unknown> },
  reported: readonly { code: string; path: string }[]
): MotionWarning[] {
  const shown = new Set(reported.map((found) => `${found.code} ${found.path}`));

  return validator
    .getMotionWarnings(data, undefined, inputs.fields, inputs.project)
    .filter((found) => !shown.has(`${found.code} ${found.path}`));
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

/** What a run has printed: the keys of its last pass, so a `--formats` or `--watch` pass prints only what changed. */
export interface AdvisoryMemory {
  last: Set<string>;
  /** The advisories known only after a pass compiled (the output size), printed once per run. */
  late: Set<string>;
}

function advisoryKey(found: Advisory): string {
  return `${found.code} ${found.path} ${found.message}`;
}

/** Print the advisories the previous pass of this run did not show; remember this pass's set. */
export function announceAdvisories(
  list: Advisory[],
  memory: AdvisoryMemory,
  write: (line: string) => void = stderr
): void {
  printAdvisories(
    list.filter((found) => !memory.last.has(advisoryKey(found))),
    write
  );
  memory.last = new Set(list.map(advisoryKey));
}

/** Print an advisory found after the compile (the output size) unless this run already showed it. */
export function announceLate(found: Advisory, memory: AdvisoryMemory, write: (line: string) => void = stderr): void {
  const key = advisoryKey(found);

  if (memory.late.has(key)) return;

  memory.late.add(key);
  printAdvisories([found], write);
}

/**
 * The capability gate of a render: the features the template needs that this FFmpeg cannot run. Refuses (exit 1,
 * before any rendering) unless `--allow-degraded`, which carries them as warnings and as the final line's note.
 */
export async function degradedGate(
  template: unknown,
  allowDegraded: boolean
): Promise<{ features: string[]; advisories: Advisory[] }> {
  const missing = await missingFeatures(template);

  if (missing.length > 0 && !allowDegraded) throw degradedFailure(missing);

  return { features: missing.map((found) => found.feature), advisories: missing.map((found) => found.advisory) };
}

/** The `warnings` and `degraded` keys of `render --json`: present only when there is something to say. */
export function advisoryJson(opts: { advisories?: Advisory[]; degraded?: string[] }): Record<string, unknown> {
  const dropped = degradedSummary(opts.degraded ?? []);

  return {
    ...((opts.advisories?.length ?? 0) > 0 && { warnings: opts.advisories }),
    ...(dropped && { degraded: dropped }),
  };
}
