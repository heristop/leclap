import type { ProjectConfig, TemplateDescriptor, VideoConfig } from '@/core/types';
import { resolveTimeRefs, type TimingOptions } from '@/core/timing/resolve';
import type AbstractFFmpeg from '../platform/ffmpeg/AbstractFFmpeg';
import type Project from '../core/models/Project';
import type Template from '../core/models/Template';
import { tapFFmpegCommands } from '@/core/determinism/command-tap';
import { resolveDeterministic } from '@/core/determinism/contract';
import { resolveFps, resolveOrientationScale } from './resolve-video-config';
import { scaleAuthoredPixels, type PixelOffset } from '@/core/resolution-pixels';
import { assertResolutionSupported, pixelMap, resolveBuildScale, type PixelMap } from '@/core/resolution';
import { resolveMotionDescriptor } from '@/core/motion/tokens';
import { authoredOrientation, effectiveOrientation } from '@/core/platforms';
import { resolveThemeDescriptor } from '@/core/theme/resolve';
import { expandAutoSfx } from '@/core/audio/auto-sfx';
import { assertEffectsResolved, expandPartialsSafe } from '@/core/partials';
import type AbstractLogger from '../platform/logging/AbstractLogger';
import { analyzeTemplateMusic } from './beats-analysis';
import { resolveBuildFormat } from '@/core/formats/resolve';
import { assertFieldsResolved } from '@/core/fields';
import { assertRawFiltersAllowed } from '../editor/utils/filter-allow-list';

export { discardOutput, publishOutput, resolveOutputPaths } from './output-staging';
export { qcExpectations } from './qc-expectations';
export { awaitsBeatsAnalysis } from './beats-analysis';
export { boundaryTransitions } from './boundary-transitions';
export type { TimingOptions } from '@/core/timing/resolve';

// Per-build preparation the director runs once per compile, kept out of TemplateDirector for its line
// and dependency budgets.

/**
 * The build's video config: orientation swap/square preset (the authored orientation, else the
 * `global.platform` default), then the descriptor's fps.
 */
export function resolveBuildVideoConfig(
  videoConfig: VideoConfig | undefined,
  descriptor: Pick<TemplateDescriptor, 'global'>,
  hostScale?: string
): VideoConfig | undefined {
  const orientation = effectiveOrientation(descriptor.global);
  const { scale } = resolveBuildScale(orientation, assertResolutionSupported(descriptor.global?.resolution), hostScale);

  return resolveFps(resolveOrientationScale(videoConfig, orientation, scale), descriptor.global?.fps);
}

/**
 * The factor authored pixels grow by at this build's resolution (1 when `global.resolution` is omitted
 * or the host forced its own scale): text sizes, strokes and positions are written for a 720p frame.
 */
export function buildPixelFactor(descriptor: Pick<TemplateDescriptor, 'global'>, hostScale?: string): number {
  return buildPixelMap(descriptor, hostScale).factor;
}

/**
 * How authored pixels land in this build's frame: sizes by `factor`, absolute positions by `factor` plus the
 * centring offset when the authored frame is fitted inside another one (core/resolution.ts). Nothing moves
 * under a host `videoConfig.scale`.
 */
export function buildPixelMap(descriptor: Pick<TemplateDescriptor, 'global'>, hostScale?: string): PixelMap {
  const { global } = descriptor;

  return pixelMap(effectiveOrientation(global), global?.resolution, authoredOrientation(global), hostScale);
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
  fields?: ProjectConfig['fields']
): ReturnType<typeof assertEffectsResolved> {
  const cloned = structuredClone(descriptor);
  const expansion = expandPartialsSafe(cloned);

  if (!expansion.ok) {
    // Unknown ref: keep the clone (the stray partial is skipped by compileVideoSegments, as before).
    logger.warn(`[Director] partial expansion failed: ${expansion.error.message}`);
  }

  for (const warning of expansion.ok ? (expansion.warnings ?? []) : []) {
    logger.warn(`[Director] ${warning.path}: ${warning.message}`);
  }

  // Declared fields (core/fields) take this build's values, strictly: a missing or ill-typed value fails the
  // build here, before any section is encoded. A no-op without `global.fields`.
  const filled = assertFieldsResolved(expansion.ok ? expansion.data : cloned, fields);

  return assertEffectsResolved(resolveBuildFormat(filled, format));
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
