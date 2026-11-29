import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { resolveTimeRefs, type TimingOptions } from '@/core/timing/resolve';
import type AbstractFFmpeg from '../platform/ffmpeg/AbstractFFmpeg';
import type Project from '../core/models/Project';
import type Template from '../core/models/Template';
import { tapFFmpegCommands } from '@/core/determinism/command-tap';
import { resolveDeterministic } from '@/core/determinism/contract';
import { scaleAuthoredPixels, type PixelOffset } from '@/core/resolution-pixels';
import { resolveMotionDescriptor } from '@/core/motion/tokens';
import { resolveThemeDescriptor } from '@/core/theme/resolve';
import { expandAutoSfx } from '@/core/audio/auto-sfx';
import { assertEffectsResolved, PartialError } from '@/core/partials';
import { expandSectionsSafe, retimeComparisons } from '@/core/expand-sections';
import { RepeatError } from '@/core/repeat';
import type AbstractLogger from '../platform/logging/AbstractLogger';
import { analyzeTemplateMusic } from './beats-analysis';
import { resolveBuildFormat } from '@/core/formats/resolve';
import { assertFieldsResolved, fillScope } from '@/core/fields';
import { assertRawFiltersAllowed } from '../editor/utils/filter-allow-list';
import { requestBudget } from '@/core/request-budget';

export { discardOutput, publishOutput, resolveOutputPaths } from './output-staging';
export { buildPixelFactor, buildPixelMap, resolveBuildFrame, resolveBuildVideoConfig } from './build-frame';
export { qcExpectations } from './qc-expectations';
export { awaitsBeatsAnalysis } from './beats-analysis';
export { boundaryTransitions } from './boundary-transitions';
export type { TimingOptions } from '@/core/timing/resolve';

// Per-build preparation the director runs once per compile, kept out of TemplateDirector for its line
// and dependency budgets.

// A comparison slot the project or a field fills is read only after those fills: its duration, cues and anchors too.
function retimed<T>(
  filled: T,
  expansion: ReturnType<typeof expandSectionsSafe>,
  logger: AbstractLogger,
  fps: number | undefined
): T {
  const again = retimeComparisons(filled, fps, expansion.ok ? expansion.warnings : []);

  for (const finding of again.findings) logger.warn(`[Director] ${finding.path}: ${finding.message}`);

  return again.descriptor;
}

/**
 * Routes every FFmpeg command of the build through the determinism tap: the deterministic encoder
 * profile unless the host opts out (core/determinism/contract.ts), and a record on
 * `project.ffmpegCommands` for the render manifest. Returns the restore function.
 */
export function recordBuildCommands(adapter: AbstractFFmpeg, project: Project): () => void {
  return tapFFmpegCommands(adapter, {
    deterministic: resolveDeterministic(project.config.deterministic),
    onCommand: (command) => project.ffmpegCommands.push(command),
    intercept: project.commandInterceptor,
  });
}

function logExpansionWarnings(expansion: ReturnType<typeof expandSectionsSafe>, logger: AbstractLogger): void {
  for (const warning of expansion.ok ? (expansion.warnings ?? []) : []) {
    logger.warn(`[Director] ${warning.path}: ${warning.message}`);
  }
}

type ExpansionError = Extract<ReturnType<typeof expandSectionsSafe>, { ok: false }>['error'];

// A repeat that cannot expand (empty or unknown list) would render a video without its sections, a ref
// variable or a scope placeholder left without its value a section with the wrong copy, and an expansion past
// its budget the raw template: refuse all three.
function refuseUnexpandable(error: ExpansionError): void {
  if (error.code.startsWith('repeat_')) throw new RepeatError(error.code, error.path, error.message);

  if (/^(prefill_|scope_|partial_expansion_too_large$|partial_variables_too_)/.test(error.code)) {
    throw new Error(`${error.path}: ${error.message} (${error.code})`);
  }
}

function projectFilled<T>(descriptor: T, project: unknown, budget: ReturnType<typeof requestBudget>): T {
  try {
    return fillScope(descriptor, 'project', project, undefined, budget);
  } catch (error) {
    if (!(error instanceof PartialError)) throw error;

    throw new Error(`project: ${error.message} (${error.code})`);
  }
}

/**
 * The descriptor a build compiles. Deep-cloned: section.filters are mutated in place during builds
 * (sugar/scale prepend preset filters), so compiling the same descriptor twice would double-apply them
 * (Ken Burns twice, contrast squared). Then `{ type:'partial', ref }` sections are expanded into real
 * sections, the single point where the descriptor used for compilation is set: callers pass the raw
 * descriptor (Node `compile` never validates; the browser path validates into the template but the
 * director overwrites it), so without this every partial — logo bumper, flash-card — is dropped
 * downstream by the rendering-type filter. Idempotent: re-expanding an expanded descriptor is a no-op.
 * Then the requested format's composition (core/formats: `formats[format]` and `$format` values), the
 * FIRST pass before orientation, theme, tokens and time references; then the registered-effects check.
 */
export function expandForBuild(
  descriptor: TemplateDescriptor,
  logger: AbstractLogger,
  format?: string,
  fields?: ProjectConfig['fields'],
  scope?: { project?: ProjectConfig['project']; fps?: number }
): ReturnType<typeof assertEffectsResolved> {
  const cloned = structuredClone(descriptor);
  // One text budget for the expansion, the project fill and the field pass (core/partial-budget.ts).
  const budget = requestBudget();
  const expansion = expandSectionsSafe(cloned, fields ?? {}, { fps: scope?.fps, project: scope?.project, budget });

  if (!expansion.ok) {
    refuseUnexpandable(expansion.error);

    // Unknown ref: keep the clone (the stray partial is skipped by compileVideoSegments, as before).
    logger.warn(`[Director] partial expansion failed: ${expansion.error.message}`);
  }

  logExpansionWarnings(expansion, logger);

  // `{{ project.* }}` placeholders take the project's values after repeats expand, so a repeated section can
  // still name them. A no-op without `ProjectConfig.project`.
  const expanded = expansion.ok ? expansion.data : cloned;
  const project = scope?.project;
  const scoped = project === undefined ? expanded : projectFilled(expanded, project, budget);
  // Declared fields (core/fields) take this build's values, strictly: a missing or ill-typed value fails the
  // build here, before any section is encoded. A no-op without `global.fields`.
  const filled = assertFieldsResolved(scoped, fields, { budget });

  return assertEffectsResolved(resolveBuildFormat(retimed(filled, expansion, logger, scope?.fps), format));
}

/** What the time-reference pass needs from the build: output frame, fps, locale and form fields. */
export function timingOptions(config: ProjectConfig): TimingOptions & Pick<ProjectConfig, 'allowRawFilters'> {
  return {
    scale: config.videoConfig?.scale,
    fps: config.videoConfig?.fps,
    locale: config.currentLocale,
    fields: config.fields,
    allowRawFilters: config.allowRawFilters,
  };
}

/**
 * The descriptor with every theme token (`$color.*`, `$font.*`) resolved and the theme's motion feel merged
 * into `global.motion` (core/theme), every motion `$token` resolved, travel scaled by `global.motion.energy`
 * (core/motion/tokens.ts), then every time reference ("title.end + 0.2", "beat:12"...) resolved to
 * seconds (core/timing/resolve.ts), then `global.audio.sfx: "auto"` expanded into section sound effects
 * (core/audio/auto-sfx.ts). Lowering only ever sees numbers; a reference that cannot be resolved fails the
 * build here, naming the field, rather than rendering a wrong frame.
 *
 * Last, the raw filter allow-list on this fully resolved descriptor (formats, partial variables, fields and
 * theme tokens all substituted), on every entry (Node, browser, device), validated or not: the gate that
 * holds, since each of those passes rewrites filter text after the authored descriptor was validated.
 */
export function prepareMotion<T extends { meta?: unknown; global?: unknown; sections?: unknown }>(
  descriptor: T,
  timing: TimingOptions &
    Pick<ProjectConfig, 'allowRawFilters'> & { pixelFactor?: number; pixelOffset?: PixelOffset } = {}
): T {
  const { descriptor: resolved, issues } = resolveTimeRefs(
    resolveMotionDescriptor(resolveThemeDescriptor(descriptor)),
    timing
  );

  if (issues.length > 0) {
    throw new Error(`Time references: ${issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`);
  }

  const prepared = expandAutoSfx(resolved, timing);

  assertRawFiltersAllowed(prepared, timing.allowRawFilters);

  // Last: every pass above reads the authored pixels, then they grow with `global.resolution` (core/resolution-pixels.ts).
  return scaleAuthoredPixels(prepared, timing.pixelFactor ?? 1, timing.pixelOffset);
}

/**
 * prepareMotion for a template whose `global.beats` awaited a music analysis: the music track (already
 * resolved to a local file) is measured first (director/beats-analysis.ts), then the template's
 * descriptor is replaced by the prepared one.
 */
export async function prepareMeasuredMotion(
  template: Template,
  project: Project,
  timing: TimingOptions & { pixelFactor?: number; pixelOffset?: PixelOffset }
): Promise<void> {
  const measured = await analyzeTemplateMusic(template.descriptor, project.buildInfos.musicPath);

  template.descriptor = prepareMotion(measured, { ...timing, allowRawFilters: project.config.allowRawFilters });
}

/** Logs which sections the host bound recorded clips to. */
export function logVideoPaths(config: ProjectConfig, logger: AbstractLogger): void {
  const paths = config.userVideoPaths;

  logger.info(
    paths
      ? `TemplateDirector received userVideoPaths for sections: ${Object.keys(paths).join(', ')}`
      : 'TemplateDirector: No userVideoPaths provided in config'
  );
}
