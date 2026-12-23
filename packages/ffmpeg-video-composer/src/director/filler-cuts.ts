// The spoken-hesitation cuts of a take (`trimSilence.fillers`): Whisper is prompted to write the "euh"s down
// (core/footage/fillers.ts), its words are only hints, and each cut is recomputed on the audio
// (core/footage/filler-refine.ts). The result is pinned in `meta.resolved.fillers[section]` with the clip digest
// and the options it came from: a render from a valid pin never runs Whisper, a stale pin (other clip, other
// options) is dropped with `fillers_stale`, never applied, since old cuts on a new take would remove real
// speech. `transcribe` is memoised per clip, so the captions of the same clip reuse the prompted run.

import type { Transcriber, Transcript } from '@/core/captions/transcript';
import { fingerprintOf } from '@/core/captions/edit-fingerprint';
import { MIN_LANGUAGE_CONFIDENCE, type DetectedLanguage } from '@/core/footage/detection-window';
import { FILLER_LANGUAGE_LIST, fillerLanguage, type FillerLanguage } from '@/core/footage/filler-languages';
import { MAX_HESITATION_SECONDS, spokenLength } from '@/core/footage/analysis-limits';
import { REFINE_DEFAULTS } from '@/core/footage/refine-params';
import type { FillerCuts, FillerParams } from '@/core/footage/keep-ranges';
import type { FillerRecord } from '../schemas/transcribe.schemas';
import type { IEventEmitter } from '../platform/AbstractEventManager';
import type { TranscriptionService } from './transcribe-sections';

/** Bump when the refinement changes what it cuts: every older pin turns stale. */
export const FILLER_ALGORITHM = 10;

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
      function keyOf(model: string | null): string {
        return JSON.stringify([file, request.language ?? null, model]);
      }

      const cached = memo.get(keyOf(request.model ?? null));

      if (cached) return cached;

      const run = service.transcribe(file, request);
      // Captions that name no model read the words of the hesitation pass, whichever model it ran.
      const keys = [keyOf(request.model ?? null), ...(request.hesitations === undefined ? [] : [keyOf(null)])];

      for (const key of keys) memo.set(key, run);

      run.catch(() => {
        for (const key of keys) memo.delete(key);
      });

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

// What the cuts depend on besides the clip: the request (not the language it resolved to) and the refinement.
function paramsKey(language: string | null, params: FillerParams): string {
  return fingerprintOf({
    algorithm: FILLER_ALGORITHM,
    language,
    model: params.model,
    words: params.words,
    margin: params.margin,
    refine: { ...REFINE_DEFAULTS, margin: params.margin },
  });
}

// The language the template names for the take, undefined when it leaves it to the detection.
function namedLanguage(section: FillerSection, params: FillerParams): string | undefined {
  const transcribe = (section.subtitles as { transcribe?: { language?: string } } | undefined)?.transcribe;

  return params.language ?? transcribe?.language;
}

function summary(name: string, record: FillerRecord, reused: boolean): string {
  const seconds = record.cuts.reduce((sum, [from, to]) => sum + (to - from), 0).toFixed(1);
  const dropped = record.dropped ? `, ${record.dropped} hint${record.dropped === 1 ? '' : 's'} left alone` : '';
  const how = reused ? 'from the pin' : `${record.model ?? 'whisper'} + audio`;

  return `[Fillers] ${name}: ${record.cuts.length} hesitation${record.cuts.length === 1 ? '' : 's'} cut (${seconds}s${dropped}; ${how})`;
}

type PcmService = TranscriptionService & { pcm: NonNullable<TranscriptionService['pcm']> };

interface FillerRun {
  section: FillerSection;
  file: string;
  duration: number;
  params: FillerParams;
  /** The language named by the template, or undefined to detect it. */
  named: string | undefined;
  digest: string;
}

interface SpokenLanguage {
  language: FillerLanguage | null;
  detected?: DetectedLanguage;
}

// Why no hesitation is cut from a take whose language was detected.
function unsupported(name: string, detected: DetectedLanguage | null): string {
  if (!detected || detected.confidence < MIN_LANGUAGE_CONFIDENCE) {
    const heard = detected ? ` (best guess ${detected.language}, ${detected.confidence.toFixed(2)})` : '';

    return (
      `[fillers_language_unsure] ${name}: the spoken language could not be told${heard}, so no hesitation is cut. ` +
      `Name it: ${FILLER_LANGUAGE_LIST}.`
    );
  }

  return (
    `[fillers_language_unsupported] ${name}: the speech is in "${detected.language}", whose hesitations are not ` +
    `known, so none is cut. Known: ${FILLER_LANGUAGE_LIST}.`
  );
}

async function spokenLanguage(ctx: FillerContext, service: PcmService, run: FillerRun): Promise<SpokenLanguage> {
  if (run.named !== undefined) return { language: fillerLanguage(run.named) };

  const detected = await ctx.cancellable(
    async (signal) => (await service.detectLanguage?.(run.file, { model: run.params.model, signal })) ?? null
  );
  const sure = detected !== null && detected.confidence >= MIN_LANGUAGE_CONFIDENCE;
  const language = sure ? fillerLanguage(detected.language) : null;

  if (language === null) ctx.logger.warn(unsupported(run.section.name, detected));

  return { language, ...(detected && { detected }) };
}

type Found = Pick<FillerRecord, 'engine' | 'model' | 'cuts' | 'closed' | 'protect' | 'speech' | 'dropped'>;

async function findCuts(
  ctx: FillerContext,
  service: PcmService,
  run: FillerRun,
  language: FillerLanguage
): Promise<Found | null> {
  const { section, file, duration, params } = run;
  const transcript = await ctx.cancellable((signal) =>
    ctx.transcribe(service)(file, {
      language,
      model: params.model,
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

  const { planTake } = await import('@/core/footage/filler-plan');
  const { dropped, ...plan } = planTake(await service.pcm(file), transcript, { language, duration, params });

  return {
    engine: transcript.engine,
    ...(transcript.model === undefined ? {} : { model: transcript.model }),
    ...plan,
    ...(dropped > 0 && { dropped }),
  };
}

const NOTHING: Found = { engine: 'whisper.cpp', cuts: [], protect: [] };

async function compute(ctx: FillerContext, service: PcmService, run: FillerRun): Promise<FillerRecord | null> {
  const { language, detected } = await spokenLanguage(ctx, service, run);
  // A take in a language without hesitations to know is pinned too: the render need not listen to it again.
  const found = language === null ? NOTHING : await findCuts(ctx, service, run, language);

  if (!found) return null;

  return {
    from: run.section.name,
    ...found,
    language: language ?? detected?.language ?? 'und',
    ...(detected && { languageConfidence: detected.confidence }),
    digest: run.digest,
    params: paramsKey(run.named ?? null, run.params),
    ...(ctx.now ? { at: ctx.now() } : {}),
  };
}

// The analysis of a take without a valid pin; null when the host lacks what it takes.
async function look(ctx: FillerContext, service: PcmService, run: FillerRun): Promise<FillerRecord | null> {
  const { section, duration, params } = run;
  const missing = await service.missing?.({ model: params.model });

  // Nothing is pinned: the next render looks again, with Whisper if it is there by then.
  if (missing) {
    ctx.logger.warn(`[fillers_unavailable] ${section.name}: ${missing}`);

    return null;
  }

  // Before Whisper runs for an hour on a take whose sound cannot be held.
  if (duration > MAX_HESITATION_SECONDS) {
    throw new Error(
      `[fillers_too_long] ${section.name}: hesitations are looked for in takes of up to ` +
        `${spokenLength(MAX_HESITATION_SECONDS)}, and this one lasts ${spokenLength(duration)}. Split it first.`
    );
  }

  return compute(ctx, service, run);
}

function isCovered(named: string | undefined): boolean {
  return named === undefined || fillerLanguage(named) !== null;
}

function isCurrent(pinned: FillerRecord, digest: string, params: string): boolean {
  return pinned.digest === digest && pinned.params === params;
}

function stale(name: string): string {
  return (
    `[fillers_stale] ${name}: its hesitation cuts were pinned for another clip or other filler options; ` +
    'looking for them again (`leclap transcribe --force` pins the new ones).'
  );
}

function unavailable(name: string, named: string | undefined): string {
  return (
    `[fillers_unavailable] ${name}: cutting hesitations needs the Node transcription pass (whisper.cpp)` +
    `${named === undefined ? '' : ` and a language of ${FILLER_LANGUAGE_LIST}`}; rendering the take without cutting them.`
  );
}

/**
 * The hesitation cuts of one section's clip: from its valid pin, else from a prompted Whisper run refined on
 * the audio, in the language named or detected. Null (the take renders uncut, with a warning) when the host cannot do it.
 */
export function resolveFillerCuts(
  ctx: FillerContext,
  section: FillerSection,
  file: string,
  duration: number,
  params: FillerParams
): Promise<FillerResolution | null> {
  return ctx.serial(async () => {
    const named = namedLanguage(section, params);
    const service = await ctx.service();

    if (!service?.pcm || !isCovered(named)) {
      ctx.logger.warn(unavailable(section.name, named));

      return null;
    }

    const digest = await service.digest(file);
    const pinned = ctx.pins[section.name];

    if (pinned && isCurrent(pinned, digest, paramsKey(named ?? null, params))) {
      ctx.logger.info(summary(section.name, pinned, true));

      return { cuts: pinned, reused: true, record: pinned };
    }

    if (pinned) ctx.logger.warn(stale(section.name));

    const record = await look(
      ctx,
      { ...service, pcm: service.pcm },
      { section, file, duration, params, named, digest }
    );

    if (!record) return null;

    ctx.pins[section.name] = record;
    ctx.fresh[section.name] = record;
    ctx.logger.info(summary(section.name, record, false));

    return { cuts: record, reused: false, record };
  });
}
