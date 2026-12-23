// Node-only footage analysis (core/footage/analyzer.ts): `silencedetect` over a clip's audio, run once
// per file content + parameters, and the build's filter list (`ffmpeg -filters`), probed once per binary.
// Never imported by the browser or React Native entries.

import { MAX_ANALYSIS_SECONDS } from '@/core/footage/analysis-limits';
import type { FootageAnalyzer } from '@/core/footage/analyzer';
import { parseSilencedetect, silencedetectFilter, type SilenceSpan } from '@/core/footage/keep-ranges';
import type { PictureSteps } from '@/core/footage/soft-joins';
import { runMeasurement } from '../platform/ffmpeg/analyze-node';
import { assertSteady, steadyInput, tooLong } from '../platform/ffmpeg/decode-pcm-node';
import { streamOutput } from '../platform/ffmpeg/stream-output-node';
import { fileDigest } from './command-inputs-node';
import { measurePictureSteps } from './picture-steps-node';
import { rememberBounded } from '../utils/bounded-cache';

const silenceCache = new Map<string, Promise<SilenceSpan[]>>();
const stepsCache = new Map<string, Promise<PictureSteps>>();
// Far above one template's trimSilence clips; an entry is a short list.
const SLOTS = 4096;
const filterLists = new Map<string, Promise<Set<string>>>();

/** Filter names from `ffmpeg -filters` output (` T.C name  A->A  …` to FFmpeg 7, ` TS name  A->A  …` from 8). */
export function parseFilterList(stdout: string): Set<string> {
  const names = new Set<string>();

  for (const line of stdout.split('\n')) {
    const match = /^\s[.A-Z|]{2,3}\s+(\w+)\s+\S+->\S+/.exec(line);

    if (match) names.add(match[1]);
  }

  return names;
}

function filterList(ffmpeg: string): Promise<Set<string>> {
  const cached = filterLists.get(ffmpeg);

  if (cached) return cached;

  const pending = runMeasurement(ffmpeg, ['-hide_banner', '-filters'])
    .then(({ stdout }) => parseFilterList(stdout))
    .catch(() => new Set<string>());
  filterLists.set(ffmpeg, pending);

  return pending;
}

// silencedetect writes to the log. The sound itself comes out too, small, to tell a pass that is stuck from one that works.
const HEARD_RATE = 8000;
const LOG_LENGTH = 64 * 1024 * 1024;

async function detectSilences(ffmpeg: string, file: string, filter: string): Promise<SilenceSpan[]> {
  const input = steadyInput(file, { log: 'info', filters: `,${filter},aresample=${HEARD_RATE}` });
  const heard = ['-nostats', '-ac', '1', '-c:a', 'pcm_u8', '-f', 'u8', '-'];
  const limit = {
    ffmpeg,
    maxBytes: MAX_ANALYSIS_SECONDS * HEARD_RATE,
    tooMuch: tooLong(MAX_ANALYSIS_SECONDS),
    logLength: LOG_LENGTH,
  };

  try {
    const log = await streamOutput([...input, ...heard], limit, () => {});

    assertSteady(log);

    return parseSilencedetect(log);
  } catch (error) {
    throw new Error(`could not find the silences of ${file}: ${(error as Error).message}`, { cause: error });
  }
}

// The measurement of `key`, made once: a failed one is forgotten, so the next caller tries again.
function measuredOnce<T>(cache: Map<string, Promise<T>>, key: string, measure: () => Promise<T>): Promise<T> {
  const cached = cache.get(key);

  if (cached) return rememberBounded(cache, key, cached, SLOTS);

  const pending = rememberBounded(cache, key, measure(), SLOTS);
  pending.catch(() => {
    if (cache.get(key) === pending) cache.delete(key);
  });

  return pending;
}

export function createFootageAnalyzer(ffmpeg: string): FootageAnalyzer {
  return {
    async silences(file, params) {
      const filter = silencedetectFilter(params);
      const key = `${ffmpeg}\n${await fileDigest(file)}\n${filter}`;

      return measuredOnce(silenceCache, key, () => detectSilences(ffmpeg, file, filter));
    },
    async pictureSteps(file, legs, fps) {
      const key = `${ffmpeg}\n${await fileDigest(file)}\n${fps}\n${JSON.stringify(legs)}`;

      return measuredOnce(stepsCache, key, () => measurePictureSteps(file, { legs, fps, ffmpeg }));
    },
    async hasFilters(names) {
      const available = await filterList(ffmpeg);

      return names.every((name) => available.has(name));
    },
  };
}
