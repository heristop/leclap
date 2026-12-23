// Node-only footage analysis (core/footage/analyzer.ts): `silencedetect` over a clip's audio, run once
// per file content + parameters, and the build's filter list (`ffmpeg -filters`), probed once per binary.
// Never imported by the browser or React Native entries.

import { STEADY_CLOCK } from '@/core/audio/steady-clock';
import type { FootageAnalyzer } from '@/core/footage/analyzer';
import { parseSilencedetect, silencedetectFilter, type SilenceSpan } from '@/core/footage/keep-ranges';
import type { PictureSteps } from '@/core/footage/soft-joins';
import { runMeasurement } from '../platform/ffmpeg/analyze-node';
import { FILE_CLOCK } from '../platform/ffmpeg/file-clock-node';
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

async function detectSilences(ffmpeg: string, file: string, filter: string): Promise<SilenceSpan[]> {
  const { stderr } = await runMeasurement(ffmpeg, [
    '-hide_banner',
    '-nostats',
    '-i',
    file,
    ...FILE_CLOCK,
    '-map',
    '0:a:0',
    '-af',
    `${STEADY_CLOCK},${filter}`,
    '-f',
    'null',
    '-',
  ]);

  return parseSilencedetect(stderr);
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
