import type { ProjectBuildInfos, Section, TemplateDescriptorGlobal } from '@/core/types';
import { FFmpegError } from '../core/errors/FFmpegError';
import type AbstractFFmpeg from '../platform/ffmpeg/AbstractFFmpeg';
import { hasWholeVideoOverlays } from '../editor/presets/watermark';
import { needsAssembly } from '../editor/utils/transition-graph';
import { probeComparisonSources } from './comparison-probe';
import { comparisonFrame, placeProbedAnchors } from '@/core/layout/comparison-anchors';

// The finalize steps one compile runs, read once music has loaded and the transitions are built.
// Shared by the finalize path selection and the probe pre-flight so the two can't disagree.
export interface RenderNeeds {
  /** Any non-cut boundary, or a `global.cover`, sends the join through the filter assembly. */
  hasTransition: boolean;
  /** Whole-video overlays (global.animations or the watermark), composited over the joined video. */
  hasAnimations: boolean;
  /** Music mixes only when enabled AND a track resolved — loadMusic leaves musicPath empty otherwise. */
  musicWillRun: boolean;
}

export function renderNeeds(global: TemplateDescriptorGlobal | undefined, buildInfos: ProjectBuildInfos): RenderNeeds {
  return {
    hasTransition: needsAssembly(buildInfos.transitions, global),
    hasAnimations: hasWholeVideoOverlays(global),
    musicWillRun: Boolean(global?.musicEnabled) && Boolean(buildInfos.musicPath),
  };
}

// Each of those steps probes media through getInfos, and so does reading a project_video clip's length.
// When the adapter can't probe at all (ffmpeg-static without ffprobe), stop before the first segment
// encodes: the join would otherwise fail only once every segment has rendered, and a clip's failed
// probe falls back to its declared duration with its audio replaced by silence.
export function assertCanProbe(ffmpegAdapter: AbstractFFmpeg, needs: RenderNeeds, segments: Section[]): void {
  const reason = ffmpegAdapter.probeUnavailableReason;
  const probes =
    needs.hasTransition ||
    needs.hasAnimations ||
    needs.musicWillRun ||
    segments.some((section) => section.type === 'project_video');

  if (!reason || !probes) {
    return;
  }

  throw new FFmpegError(reason);
}

/**
 * Probes the captures of every comparison and walkthrough layout into `buildInfos.layoutSources` before any segment
 * builds; a comparison capture that is too short or does not match its partner rejects here
 * (director/comparison-probe.ts).
 */
export async function recordComparisonSources(
  descriptorSections: unknown,
  buildInfos: ProjectBuildInfos,
  deps: {
    ffmpeg: AbstractFFmpeg;
    /** The build's descriptor: the frame the anchors are laid out on. */
    descriptor: unknown;
    userVideoPaths?: Record<string, string>;
    isFile?: (path: string) => Promise<boolean>;
    warn?: (message: string) => void;
  }
): Promise<void> {
  const sections = (Array.isArray(descriptorSections) ? descriptorSections : []) as Section[];

  buildInfos.layoutSources = await probeComparisonSources(sections, {
    ...deps,
    sourceInfos: (url) => deps.ffmpeg.getInfos(url),
  });
  // An `auto` comparison follows the probed captures: its anchored layers move to the panes they now give.
  placeProbedAnchors(sections, buildInfos.layoutSources, comparisonFrame(deps.descriptor));
}

/** recordComparisonSources fed from the director's own adapters (the build's descriptor, config and filesystem). */
export function recordBuildComparisonSources(
  descriptor: { sections?: unknown },
  buildInfos: ProjectBuildInfos,
  deps: {
    config: { userVideoPaths?: Record<string, string>; hostCheckedCaptureLengths?: readonly string[] };
    ffmpegAdapter: AbstractFFmpeg;
    filesystemAdapter: { stat: (path: string) => Promise<boolean> };
    logger?: { warn: (message: string) => void };
  }
): Promise<void> {
  return recordComparisonSources(descriptor.sections, buildInfos, {
    ffmpeg: deps.ffmpegAdapter,
    descriptor,
    userVideoPaths: deps.config.userVideoPaths,
    isFile: (path) => deps.filesystemAdapter.stat(path),
    warn: (message) => deps.logger?.warn(message),
    // The captures whose length the host already compared with their clip (leclap render) are not reported twice.
    ...(deps.config.hostCheckedCaptureLengths && { lengthsReported: new Set(deps.config.hostCheckedCaptureLengths) }),
  });
}
