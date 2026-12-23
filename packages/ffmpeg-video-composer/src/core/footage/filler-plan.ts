// The hesitation cuts of one take, from its transcript and its sound. The lexicon, the context rules and the planner
// are reached through here only, on demand (director/filler-cuts.ts): a host that never looks for a hesitation, such as
// the browser, never loads them.

import type { Transcript } from '../captions/transcript';
import { closePauses } from './filler-pauses';
import { hearing, planFillerCuts } from './filler-refine';
import { splitFillers } from './fillers';
import type { FillerLanguage } from './filler-languages';
import { framePitch } from './frame-pitch';
import type { FillerCuts, FillerParams } from './keep-ranges';
import { frameTone } from './loose-sounds';
import { REFINE_DEFAULTS } from './refine-params';
import { clipLevels, frameLevels } from './sound-levels';
import { speechSpans } from './speech-spans';

export interface TakeRequest {
  language: FillerLanguage;
  duration: number;
  params: Pick<FillerParams, 'words' | 'margin'>;
}

export function planTake(
  { samples, sampleRate }: { samples: Float32Array; sampleRate: number },
  transcript: Pick<Transcript, 'words' | 'clauses'>,
  { language, duration, params }: TakeRequest
): FillerCuts & { dropped: number } {
  const { fillers, real } = splitFillers(transcript.clauses ?? transcript.words, { language, words: params.words });
  const levels = frameLevels(samples, sampleRate);
  const refine = { ...REFINE_DEFAULTS, margin: params.margin };
  const { cuts, protect, dropped } = planFillerCuts({
    hints: fillers,
    real,
    levels,
    pitch: framePitch(samples, sampleRate),
    tone: frameTone(samples, sampleRate),
    duration,
    params: refine,
  });

  return {
    cuts,
    closed: closePauses(cuts, levels, hearing(clipLevels(levels), refine).quiet),
    protect,
    speech: speechSpans(real, levels),
    dropped: dropped.length,
  };
}
