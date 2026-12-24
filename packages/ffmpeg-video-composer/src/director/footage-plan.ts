// The footage plan of each video/project_video section, resolved once the clips are probed and before
// any segment renders: the source windows kept (explicit `options.keep`, or `trimSilence` analysed with
// silencedetect on Node), whether an HDR source is tone-mapped, and the section's resulting length — so
// buildInfos.durations, the QC expectations and the music windows all see the edited take.

import type { FFMpegInfos, KeepRange, ProjectBuildInfos, Section, SectionFootage } from '@/core/types';
import { assertSafeArgToken } from '@/core/arg-guard';
import { TONEMAP_FILTERS, type FootageAnalyzer } from '@/core/footage/analyzer';
import { assertSteadyClip } from '@/core/footage/clock-jumps';
import { clipKeepRanges, keptDuration } from '@/core/footage/keep-ranges';
import { pictureEnd } from '@/core/footage/media-traits';
import type { IEventEmitter } from '../platform/AbstractEventManager';
import type Template from '../core/models/Template';
import { footageSource, probeFootage, type FootageSourceDeps } from './footage-source';
import { recordRedactSources } from './redact-probe';
import type { FillerContext } from './filler-cuts';
import { trimKeep, type TrimKeep } from './trim-keep';

export interface FootagePlanDeps extends FootageSourceDeps {
  analyzer: FootageAnalyzer | null;
  /** The build's emitter: long host work (the transcription pass) stops on its `task-cancelled`. */
  events?: IEventEmitter;
  /** The spoken-hesitation cuts' context (pins, one Whisper run per clip); absent where the host has no transcriber. */
  fillers?: FillerContext;
}

/** Advisory code logged when an HDR clip renders on the SDR pipeline without a tone-map. */
export const HDR_ADVISORY = 'hdr_source_sdr_pipeline';

/** Options that change a section's length: explicit keep windows or silence trimming. */
export function editsFootageLength(section: Section): boolean {
  return section.options?.keep !== undefined || section.options?.trimSilence !== undefined;
}

/** Record what the length probe of a project_video learnt about its clip (traits, audio). */
export function recordProbe(buildInfos: ProjectBuildInfos, name: string, infos: FFMpegInfos): void {
  buildInfos.footage ??= {};
  buildInfos.footage[name] = {
    ...buildInfos.footage[name],
    traits: infos.traits,
    hasAudio: infos.audioCodec !== null,
    ...(infos.pictureStart && { pictureStart: infos.pictureStart }),
  };
}

async function tonemapFor(deps: FootagePlanDeps, section: Section, plan: SectionFootage): Promise<boolean> {
  const hdr = plan.traits?.hdr;

  if (!hdr) return false;

  if (deps.analyzer && (await deps.analyzer.hasFilters(TONEMAP_FILTERS))) {
    deps.logger.info(`[Footage] ${section.name}: ${hdr} HDR source tone-mapped to SDR (zscale + tonemap)`);

    return true;
  }

  deps.logger.warn(
    `[${HDR_ADVISORY}] ${section.name}: ${hdr} HDR source on the SDR pipeline without a tone-map (this FFmpeg ` +
      'build has no zscale/tonemap); colours will look washed out. Export or capture the clip in SDR.'
  );

  return false;
}

async function trimmedRanges(
  deps: FootagePlanDeps,
  section: Section,
  source: string | null,
  sourceDuration: number | null
): Promise<TrimKeep | undefined> {
  const option = section.options?.trimSilence;

  if (!option) return undefined;

  if (!deps.analyzer || !source || !sourceDuration || source === '') {
    deps.logger.warn(
      `[Footage] ${section.name}: trimSilence needs the Node analysis (silencedetect) and a probed clip; ` +
        'rendering the take untrimmed. Pass precomputed windows as options.keep on this host.'
    );

    return undefined;
  }

  const { analyzer, fillers, config } = deps;

  return trimKeep({ analyzer, fillers, fps: config.videoConfig?.fps }, section, source, sourceDuration, option);
}

// Length of the edited take: a project_video is its kept length (the QC caps it by the declared
// duration), a video section renders `-t duration`, so the declared length still caps the kept one.
function editedLength(section: Section, keep: KeepRange[]): number {
  const kept = keptDuration(keep);
  const declared = section.options?.duration ?? 0;

  return section.type === 'video' && declared > 0 ? Math.min(declared, kept) : kept;
}

interface SectionProbe {
  source: string | null;
  duration: number | null;
}

/** What the template knows of the clips it names by a URL. */
export function templateClips({ assets, descriptor }: Template): Pick<FootagePlanDeps, 'mediaCache' | 'variables'> {
  return {
    mediaCache: assets.inputs as unknown as Record<string, string>,
    variables: descriptor.global?.variables,
  };
}

// The clip of an edited section, refused when its clock jumps too far to be cut on. project_video clips were probed for
// their length already; a video section is probed here only when its length edit needs it (silence analysis).
async function probeSection(deps: FootagePlanDeps, section: Section, probed: number | null): Promise<SectionProbe> {
  const source = await footageSource(deps, section);

  if (source) await assertSteadyClip(deps.ffmpegAdapter, assertSafeArgToken(source, 'source'), section.name);

  if (section.type === 'project_video') return { source, duration: probed };

  const infos = source && section.options?.trimSilence !== undefined ? await probeFootage(deps, source) : null;

  return { source, duration: infos ? pictureEnd(infos) : null };
}

// The take edit of a section: its explicit windows, or the trimSilence analysis (plus the hesitation cuts).
async function takeEdit(
  deps: FootagePlanDeps,
  section: Section,
  probed: number | null
): Promise<Omit<TrimKeep, 'silences'> | undefined> {
  const explicit = section.options?.keep;
  const { source, duration } = await probeSection(deps, section, probed);

  if (explicit) return { keep: clipKeepRanges(explicit, duration) };

  return trimmedRanges(deps, section, source, duration);
}

async function planSection(deps: FootagePlanDeps, section: Section, probed: number | null): Promise<SectionFootage> {
  if (!section.options?.keep && !section.options?.trimSilence) return {};

  const edit = await takeEdit(deps, section, probed);

  if (!edit) return {};

  const { keep, joinFade, dissolve } = edit;

  return { keep, ...(joinFade && { joinFade }), ...(dissolve && { dissolve }) };
}

/**
 * Resolves every rendering video/project_video section's footage plan into `buildInfos.footage` and
 * rewrites its entry in `durations` (same order as `sections`) when the edit changes its length.
 */
export async function planFootage(
  deps: FootagePlanDeps,
  sections: readonly Section[],
  durations: number[],
  buildInfos: ProjectBuildInfos
): Promise<void> {
  const footage = (buildInfos.footage ??= {});

  async function resolve(section: Section, index: number): Promise<SectionFootage | null> {
    if (section.type !== 'video' && section.type !== 'project_video') return null;

    const known = footage[section.name] as SectionFootage | undefined;
    const probed = pictureEnd({ duration: durations[index] || null, pictureStart: known?.pictureStart });
    const plan: SectionFootage = { ...known, ...(await planSection(deps, section, probed)) };
    plan.tonemap = await tonemapFor(deps, section, plan);

    if (plan.traits?.vfr) deps.logger.info(`[Footage] ${section.name}: variable-frame-rate source, conformed to CFR`);

    return plan;
  }

  const plans = await Promise.all(sections.map(resolve));

  for (const [index, plan] of plans.entries()) {
    if (!plan) continue;

    if (plan.keep) durations[index] = editedLength(sections[index], plan.keep);

    footage[sections[index].name] = plan;
  }
}

/**
 * Runs the take plans after the clip/ramp/freeze lengths are recorded: each section's current length is
 * its source length (take edits never combine with clip/ramp/freeze), and a kept-windows length replaces
 * it in buildInfos.durations and totalLength.
 */
export async function applyTakePlans(
  deps: FootagePlanDeps,
  sections: readonly Section[],
  buildInfos: ProjectBuildInfos
): Promise<void> {
  const durations = sections.map((section) => buildInfos.durations[section.name] ?? 0);
  const before = durations.reduce((sum, value) => sum + value, 0);

  await planFootage(deps, sections, durations, buildInfos);

  for (const [index, section] of sections.entries()) buildInfos.durations[section.name] = durations[index];

  buildInfos.totalLength += durations.reduce((sum, value) => sum + value, 0) - before;

  await recordRedactSources(deps, sections, buildInfos);
}
