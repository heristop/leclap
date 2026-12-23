// The kept windows of a `trimSilence` take, shared by the render (director/footage-plan.ts) and by
// `leclap transcribe` (services/transcribe-node/transcribe-template-node.ts), so the captions follow the very
// cut the render makes: the silence analysis, plus the spoken-hesitation cuts when the take asks for them.

import type { KeepRange, TrimSilence } from '@/core/types';
import type { FootageAnalyzer } from '@/core/footage/analyzer';
import {
  computeKeepRanges,
  FILLER_JOIN_FADE,
  resolveTrimSilence,
  silenceCuts,
  type FillerCuts,
  type FillerParams,
} from '@/core/footage/keep-ranges';
import { silencesAroundSpeech } from '@/core/footage/speech-spans';
import { resolveFillerCuts, type FillerContext, type FillerSection } from './filler-cuts';

export interface TrimKeep {
  keep: KeepRange[];
  /** The silences cut (the hesitations are in the filler record), for a report. */
  silences: KeepRange[];
  /** Set when hesitations were cut or `crossfade` is on: the audio fades at the joins (editor/footage/footage-graph.ts). */
  joinFade?: number;
}

export interface TrimKeepDeps {
  analyzer: FootageAnalyzer;
  fillers?: FillerContext;
}

async function hesitations(
  deps: TrimKeepDeps,
  section: FillerSection,
  source: string,
  duration: number,
  params: FillerParams | null
): Promise<FillerCuts> {
  const found =
    params && deps.fillers ? await resolveFillerCuts(deps.fillers, section, source, duration, params) : null;

  return found?.cuts ?? { cuts: [], protect: [] };
}

/** The windows to keep of `source` (`duration` seconds long) for a section's `trimSilence` option. */
export async function trimKeep(
  deps: TrimKeepDeps,
  section: FillerSection,
  source: string,
  duration: number,
  option: true | TrimSilence
): Promise<TrimKeep> {
  const params = resolveTrimSilence(option);
  const quiet = params.edges || params.gaps ? await deps.analyzer.silences(source, params) : [];
  const found = await hesitations(deps, section, source, duration, params.fillers);
  const silences = silencesAroundSpeech(quiet, found.speech ?? [], duration);
  const keep = computeKeepRanges(silences, duration, params, found);
  const crossfade = params.crossfade || found.cuts.length > 0;

  return {
    keep,
    silences: silenceCuts(silences, duration, params),
    ...(crossfade ? { joinFade: FILLER_JOIN_FADE } : {}),
  };
}
