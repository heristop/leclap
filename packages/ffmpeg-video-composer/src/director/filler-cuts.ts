// The spoken-hesitation cuts of a take (`trimSilence.fillers`): Whisper is prompted to write the "euh"s down
// (core/footage/fillers.ts), its words are only hints, and each cut is recomputed on the audio
// (core/footage/filler-refine.ts). The result is pinned in `meta.resolved.fillers[section]` with the clip digest
// and the options it came from: a render from a valid pin never runs Whisper, a stale pin (other clip, other
// options) is dropped with `fillers_stale`, never applied, since old cuts on a new take would remove real
// speech. `transcribe` is memoised per clip, so the captions of the same clip reuse the prompted run.

import type { Transcriber, Transcript } from '@/core/captions/transcript';
import { fingerprintOf } from '@/core/captions/edit-fingerprint';
import { fillerLanguage, findFillers, type Filler } from '@/core/footage/fillers';
import { frameLevels, planFillerCuts, REFINE_DEFAULTS, type Span } from '@/core/footage/filler-refine';
import type { FillerCuts, FillerParams } from '@/core/footage/keep-ranges';
import type { FillerRecord } from '../schemas/transcribe.schemas';
import type { IEventEmitter } from '../platform/AbstractEventManager';
import type { TranscriptionService } from './transcribe-sections';

/** Bump when the refinement changes what it cuts: every older pin turns stale. */
export const FILLER_ALGORITHM = 4;

export interface FillerContext {
  /** The host's transcription service (resolved on first use), null when the host has none. */
  service: () => Promise<TranscriptionService | null>;
  /** Pinned records by section (`meta.resolved.fillers`); a fresh result is added so a later call reuses it. */
  pins: Partial<Record<string, FillerRecord>>;
  /** The records computed (not reused) during this context's life, for the caller to pin. */
  fresh: Record<string, FillerRecord>;
  logger: { info: (message: string) => void; warn: (message: string) => void };
  now?: () => string;
  /**
   * Runs a Whisper pass with an abort signal that fires when the build's emitter says `task-cancelled` (or the
   * caller's own signal aborts). The listener lives for that pass only: nothing is left on a shared emitter.
   */
  cancellable: <T>(task: (signal: AbortSignal) => Promise<T>) => Promise<T>;
  /** The service's transcriber, run once per clip, language and model. */
  transcribe: (service: TranscriptionService) => Transcriber;
  /** Runs tasks one after the other: Whisper runs never compete. */
  serial: <T>(task: () => Promise<T>) => Promise<T>;
}

export interface FillerContextInit {
  service: () => Promise<TranscriptionService | null>;
  pins?: Partial<Record<string, FillerRecord>>;
  logger: FillerContext['logger'];
  now?: () => string;
  /** The build's emitter: its `task-cancelled` kills the running Whisper. */
  events?: IEventEmitter;
  signal?: AbortSignal;
}

export function createFillerContext(init: FillerContextInit): FillerContext {
  const memo = new Map<string, Promise<Transcript>>();
  let queue: Promise<unknown> = Promise.resolve();

  return {
    service: init.service,
    logger: init.logger,
    ...(init.now && { now: init.now }),
    pins: { ...init.pins },
    fresh: {},
    transcribe: (service) => (file, request) => {
      const key = JSON.stringify([file, request.language ?? null, request.model ?? null]);
      const cached = memo.get(key);

      if (cached) return cached;

      const run = service.transcribe(file, request);

      memo.set(key, run);
      run.catch(() => memo.delete(key));

      return run;
    },
    cancellable: async (task) => {
      const cancellation = new AbortController();
      function cancel(): void {
        cancellation.abort();
      }

      init.signal?.addEventListener('abort', cancel, { once: true });
      init.events?.on('task-cancelled', cancel);

      try {
        return await task(cancellation.signal);
      } finally {
        init.signal?.removeEventListener('abort', cancel);
        init.events?.off?.('task-cancelled', cancel);
      }
    },
    serial: (task) => {
      const next = queue.then(task, task);

      queue = next.catch(() => null);

      return next;
    },
  };
}

export interface FillerSection {
  name: string;
  options?: unknown;
  subtitles?: unknown;
}

export interface FillerResolution {
  cuts: FillerCuts;
  /** True when a valid pin answered and Whisper never ran. */
  reused: boolean;
  record: FillerRecord;
}

// What the cuts depend on besides the clip: the request and the refinement.
function paramsKey(language: string, params: FillerParams): string {
  return fingerprintOf({
    algorithm: FILLER_ALGORITHM,
    language,
    model: params.model ?? null,
    words: params.words,
    margin: params.margin,
    refine: { ...REFINE_DEFAULTS, margin: params.margin },
  });
}

function languageOf(section: FillerSection, params: FillerParams): string | null {
  const transcribe = (section.subtitles as { transcribe?: { language?: string } } | undefined)?.transcribe;

  return fillerLanguage(params.language ?? transcribe?.language);
}

// Words that belong to a hint (a hesitation entry can span several words): they are not "real" words.
function insideHint(word: Span, hints: readonly Filler[]): boolean {
  return hints.some((hint) => hint.start <= word.start && word.end <= hint.end);
}

function summary(name: string, record: FillerRecord, reused: boolean): string {
  const seconds = record.cuts.reduce((sum, [from, to]) => sum + (to - from), 0).toFixed(1);
  const dropped = record.dropped ? `, ${record.dropped} hint${record.dropped === 1 ? '' : 's'} left alone` : '';
  const how = reused ? 'from the pin' : `${record.model ?? 'whisper'} + audio`;

  return `[Fillers] ${name}: ${record.cuts.length} hesitation${record.cuts.length === 1 ? '' : 's'} cut (${seconds}s${dropped}; ${how})`;
}

async function compute(
  ctx: FillerContext,
  service: TranscriptionService & { pcm: NonNullable<TranscriptionService['pcm']> },
  run: { section: FillerSection; file: string; duration: number; language: string; params: FillerParams },
  digest: string
): Promise<FillerRecord | null> {
  const { section, file, duration, language, params } = run;
  const transcript = await ctx.cancellable((signal) =>
    ctx.transcribe(service)(file, {
      language,
      ...(params.model === undefined ? {} : { model: params.model }),
      hesitations: language,
      signal,
    })
  );

  if (transcript.coarse) {
    ctx.logger.warn(
      `[fillers_coarse] ${section.name}: this transcriber only timed phrases, so the hesitations cannot be located; ` +
        'rendering the take without cutting them. Install whisper.cpp (whisper-cli) for word timings.'
    );

    return null;
  }

  const { fillers } = findFillers(transcript.words, { language, words: params.words });
  const real = transcript.words.filter((word) => !insideHint(word, fillers));
  const { samples, sampleRate } = await service.pcm(file);
  const plan = planFillerCuts({
    hints: fillers,
    real,
    levels: frameLevels(samples, sampleRate),
    duration,
    params: { ...REFINE_DEFAULTS, margin: params.margin },
  });

  return {
    from: section.name,
    engine: transcript.engine,
    ...(transcript.model === undefined ? {} : { model: transcript.model }),
    language,
    digest,
    params: paramsKey(language, params),
    cuts: plan.cuts,
    protect: plan.protect,
    ...(plan.dropped.length > 0 ? { dropped: plan.dropped.length } : {}),
    ...(ctx.now ? { at: ctx.now() } : {}),
  };
}

/**
 * The hesitation cuts of one section's clip: from its valid pin, else from a prompted Whisper run refined on
 * the audio. Null (the take renders uncut, with a warning) when the host cannot do it.
 */
export function resolveFillerCuts(
  ctx: FillerContext,
  section: FillerSection,
  file: string,
  duration: number,
  params: FillerParams
): Promise<FillerResolution | null> {
  return ctx.serial(async () => {
    const language = languageOf(section, params);
    const service = await ctx.service();

    if (language === null || !service?.pcm) {
      ctx.logger.warn(
        `[fillers_unavailable] ${section.name}: cutting hesitations needs the Node transcription pass (whisper.cpp) ` +
          'and a language of en, fr, es, de or it; rendering the take without cutting them.'
      );

      return null;
    }

    const digest = await service.digest(file);
    const pinned = ctx.pins[section.name];
    const current = pinned?.digest === digest && pinned.params === paramsKey(language, params);

    if (pinned && current) {
      ctx.logger.info(summary(section.name, pinned, true));

      return { cuts: { cuts: pinned.cuts, protect: pinned.protect }, reused: true, record: pinned };
    }

    if (pinned) {
      ctx.logger.warn(
        `[fillers_stale] ${section.name}: its hesitation cuts were pinned for another clip or other filler options; ` +
          'looking for them again (`leclap transcribe --force` pins the new ones).'
      );
    }

    const record = await compute(
      ctx,
      { ...service, pcm: service.pcm },
      { section, file, duration, language, params },
      digest
    );

    if (!record) return null;

    ctx.pins[section.name] = record;
    ctx.fresh[section.name] = record;
    ctx.logger.info(summary(section.name, record, false));

    return { cuts: { cuts: record.cuts, protect: record.protect }, reused: false, record };
  });
}
