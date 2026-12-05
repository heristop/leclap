import fs from 'node:fs/promises';
import path from 'node:path';
import { looksLikeAudio, readHead } from './bound-media.js';
import { projectRoots, realInside } from './cursor-tracks.js';

// The music bed of an evidence video (`music.src` in the content file, `evidence.music.src` in leclap.config.json) is
// an audio file of the project. The engine plays a track it is given by path, so the CLI reads the bed the way it reads a
// capture (R19): from inside the project only (a missing file and an outside one get the same message), a regular file,
// an audio file by its first bytes, bounded in size, and hands the engine the real path that passed, trusted by exact
// path, in place of the string written.

export interface MusicBedRefusal {
  path: string;
  code: 'music_bed_unreadable';
  message: string;
}

/** A bed is a track, not a library: past this a file is not one a render should read. */
export const MUSIC_BED_BYTES = 64 * 1024 * 1024;
const URL_SCHEME = /^[a-z][a-z0-9+.-]+:/i;

export interface MusicBed {
  /** Where it is written: `music.src` in the content, `evidence.music.src` in the project file. */
  at: 'music.src' | 'evidence.music.src';
  /** The string as written. */
  value: string;
  /** The checked real path. */
  real: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function srcOf(holder: unknown): string | undefined {
  const music = isRecord(holder) ? holder.music : undefined;
  const src = isRecord(music) ? music.src : undefined;

  return typeof src === 'string' && src !== '' ? src : undefined;
}

// The bed the content names (read against its folder), else the project file's (read against the project root).
function named(fields: unknown, base: string, root: string, project: unknown) {
  const own = srcOf(fields);

  if (own !== undefined) return { at: 'music.src' as const, value: own, file: path.resolve(base, own) };

  const house = srcOf(isRecord(project) ? project.evidence : undefined);

  return house === undefined
    ? null
    : { at: 'evidence.music.src' as const, value: house, file: path.resolve(root, house) };
}

function refused(at: MusicBed['at'], message: string): { bed: null; refusals: MusicBedRefusal[] } {
  return { bed: null, refusals: [{ path: at, code: 'music_bed_unreadable', message }] };
}

/** The bed the content or the project file names, checked; and why it was refused. */
export async function loadMusicBed(
  fields: unknown,
  root: string,
  base: string,
  project?: unknown
): Promise<{ bed: MusicBed | null; refusals: MusicBedRefusal[] }> {
  const entry = named(fields, base, root, project);

  if (entry === null) return { bed: null, refusals: [] };

  if (URL_SCHEME.test(entry.value)) {
    return refused(entry.at, `${entry.value}: a music bed is a file inside the project, not a URL`);
  }

  const found = await realInside(entry.file, await projectRoots(root));

  if ('problem' in found) return refused(entry.at, found.problem);

  const stats = await fs.stat(found.real);

  if (!stats.isFile()) return refused(entry.at, `${entry.file} is not a regular file`);

  if (stats.size > MUSIC_BED_BYTES) {
    return refused(entry.at, `${entry.file} is too large to be a music bed (${stats.size} bytes)`);
  }

  if (!looksLikeAudio(await readHead(found.real), stats.size)) {
    return refused(entry.at, `${entry.file} is not an audio file`);
  }

  return { bed: { at: entry.at, value: entry.value, real: found.real }, refusals: [] };
}

/** Why the bed cannot be read: what `leclap validate` reports. */
export async function musicBedRefusals(
  fields: unknown,
  root: string,
  base: string,
  project?: unknown
): Promise<MusicBedRefusal[]> {
  return (await loadMusicBed(fields, root, base, project)).refusals;
}

/** The values with the bed's string replaced by its checked real path, where it was written. */
export function withBedPath<T extends { fields?: unknown; project?: unknown }>(config: T, bed: MusicBed): T {
  if (bed.at === 'music.src') {
    const fields = isRecord(config.fields) ? config.fields : {};
    const music = isRecord(fields.music) ? fields.music : {};

    return { ...config, fields: { ...fields, music: { ...music, src: bed.real } } };
  }

  const project = isRecord(config.project) ? config.project : {};
  const evidence = isRecord(project.evidence) ? project.evidence : {};
  const music = isRecord(evidence.music) ? evidence.music : {};

  return { ...config, project: { ...project, evidence: { ...evidence, music: { ...music, src: bed.real } } } };
}
