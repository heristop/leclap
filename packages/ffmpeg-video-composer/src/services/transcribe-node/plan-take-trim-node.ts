// What `trimSilence` would cut from one clip, measured without a render (`leclap transcribe --autotrim`): the
// render's own function (director/trim-keep.ts) over the length the render probes, so the report is the cut.

import type { FFMpegInfos, KeepRange, TrimSilence } from '@/core/types';
import { frameLevels } from '@/core/footage/filler-refine';
import { keptDuration } from '@/core/footage/keep-ranges';
import { silenceThreshold } from '@/core/footage/silence-threshold';
import { decodeMonoPcm } from '../../platform/ffmpeg/decode-pcm-node';
import FFmpegNodeAdapter from '../../platform/ffmpeg/FFmpegNodeAdapter';
import type { FillerRecord } from '../../schemas/transcribe.schemas';
import { createFillerContext, type FillerContext } from '../../director/filler-cuts';
import type { TranscriptionService } from '../../director/transcribe-sections';
import { trimKeep } from '../../director/trim-keep';
import { createFootageAnalyzer } from '../footage-analysis-node';
import { nodeTranscriptionService } from './transcribe-media-node';

export interface TakeTrim {
  /** Source seconds of the clip, as the render measures it. */
  duration: number;
  /** The windows the render keeps. */
  keep: KeepRange[];
  silences: KeepRange[];
  fillers: KeepRange[];
  /** Seconds the render removes in all (0 when it keeps the whole clip). */
  removed: number;
  /** The hesitation cuts to pin, so the render does not run Whisper again. */
  record?: FillerRecord;
  /** What the hesitation pass reported (`[fillers_unavailable]`, `[fillers_coarse]`…). */
  warnings: string[];
}

export interface PlanTakeTrimOptions {
  /** The section the record is pinned for (default `take`). */
  section?: string;
  ffmpeg?: string;
  service?: TranscriptionService;
  signal?: AbortSignal;
  now?: () => string;
  /** The clip's probe, when the caller already has it. */
  infos?: FFMpegInfos;
}

// The length the render reads, refusing a clip with nothing to listen to.
function soundLength(file: string, infos: FFMpegInfos): number {
  const duration = infos.duration ?? infos.tagDuration;

  if (!duration) throw new Error(`${file}: the length of its picture cannot be read`);

  if (infos.audioCodec !== null) return duration;

  throw new Error(`${file} has no audio track: there is no silence or hesitation to find`);
}

function contextOf(options: PlanTakeTrimOptions, warnings: string[]): FillerContext {
  const service = options.service ?? nodeTranscriptionService(() => options.ffmpeg);

  return createFillerContext({
    service: async () => service,
    logger: {
      info: () => null,
      warn: (message) => {
        warnings.push(message);
      },
    },
    ...(options.now && { now: options.now }),
    ...(options.signal && { signal: options.signal }),
  });
}

/** The silences and hesitations `trimSilence` cuts from a clip that has sound. Whisper runs only for `fillers`. */
export async function planTakeTrim(
  file: string,
  trimSilence: TrimSilence,
  options: PlanTakeTrimOptions = {}
): Promise<TakeTrim> {
  const duration = soundLength(file, options.infos ?? (await new FFmpegNodeAdapter().getInfos(file)));
  const warnings: string[] = [];
  const name = options.section ?? 'take';
  const fillers = contextOf(options, warnings);
  const analyzer = createFootageAnalyzer(options.ffmpeg ?? 'ffmpeg');
  const { keep, silences } = await trimKeep({ analyzer, fillers }, { name }, file, duration, trimSilence);
  const record = fillers.fresh[name] as FillerRecord | undefined;
  const removed = Math.max(0, Number((duration - keptDuration(keep)).toFixed(3)));
  // A clip that is silent from end to end is kept whole: nothing was cut from it.
  const cuts = removed > 0 ? { silences, fillers: record?.cuts ?? [] } : { silences: [], fillers: [] };

  return { duration, keep, ...cuts, removed, ...(record && { record }), warnings };
}

/**
 * The silence threshold of a clip, from its own speech and room levels, for `trimSilence.gaps.threshold`; null when
 * the two are too close for its pauses to be told from its quiet speech.
 */
export async function clipSilenceThreshold(file: string, ffmpeg?: string): Promise<number | null> {
  const { samples, sampleRate } = await decodeMonoPcm(file, { ffmpeg });

  return silenceThreshold(frameLevels(samples, sampleRate));
}
