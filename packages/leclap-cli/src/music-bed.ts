import { createHash, randomUUID } from 'node:crypto';
import { constants, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { looksLikeAudio } from './bound-media.js';
import { copyDir } from './cursor-images.js';
import { projectRoots, realInside } from './cursor-tracks.js';

// The music bed of an evidence video (`music.src` in the content file, `evidence.music.src` in leclap.config.json) is
// an audio file of the project. The engine plays a track it is given by path, so the CLI reads the bed the way it reads a
// capture (R19): from inside the project only (a missing file and an outside one get the same message), a regular file,
// an audio file by its first bytes, bounded in size. The file is opened once (never following a last link, never waiting
// on a FIFO swapped in) and every check runs on that handle; its bytes are copied from it to a plain-named file
// (`music-<sha8>.<ext>`: no space, no `%` for FFmpeg's image2 patterns) in the private folder the cursor images use, and
// the engine is handed that copy, trusted by exact path, in place of the string written.

export interface MusicBedRefusal {
  path: string;
  code: 'music_bed_unreadable';
  message: string;
}

// Never follow a last link swapped in after the check; never block on a FIFO swapped in (fstat refuses it next).
const OPEN_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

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

// The extension of the copy, from the bytes (FFmpeg probes by content; the name only has to be plain).
function extensionOf(head: Buffer): string {
  const first = head.subarray(0, 4).toString('latin1');

  if (head.subarray(4, 8).toString('latin1') === 'ftyp') return 'm4a';

  if (first === 'RIFF') return 'wav';

  if (first === 'OggS') return 'ogg';

  if (first === 'fLaC') return 'flac';

  return head[0] === 0x1a ? 'webm' : 'mp3';
}

type Opened = { problem: string } | { head: Buffer; copy: string | null };

// Opens the file once and checks it on the handle; with `keep`, streams its bytes into the plain-named copy.
async function readOnce(real: string, file: string, keep: boolean): Promise<Opened> {
  const handle = await fs.open(real, OPEN_FLAGS).catch(() => null);

  if (!handle) return { problem: `${file} is not a regular file` };

  try {
    const stats = await handle.stat();

    if (!stats.isFile()) return { problem: `${file} is not a regular file` };

    if (stats.size > MUSIC_BED_BYTES) {
      return { problem: `${file} is too large to be a music bed (${stats.size} bytes)` };
    }

    const head = Buffer.alloc(12);
    const { bytesRead } = await handle.read(head, 0, 12, 0);

    if (!looksLikeAudio(head.subarray(0, bytesRead), stats.size)) return { problem: `${file} is not an audio file` };

    return { head: head.subarray(0, bytesRead), copy: keep ? await copyFrom(handle, head) : null };
  } finally {
    await handle.close();
  }
}

// Streams the handle into `<dir>/music-<sha8>.<ext>`, refusing what grows past the cap while it is read.
async function copyFrom(handle: fs.FileHandle, head: Buffer): Promise<string> {
  const dir = await copyDir();
  const temp = path.join(dir, `music-${process.pid}-${randomUUID()}.part`);
  const hash = createHash('sha256');
  let total = 0;
  const measure = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      total += chunk.length;
      hash.update(chunk);
      done(total > MUSIC_BED_BYTES ? new Error('a music bed grew past its size cap while it was read') : null, chunk);
    },
  });

  try {
    await pipeline(
      handle.createReadStream({ start: 0, autoClose: false }),
      measure,
      createWriteStream(temp, { flags: 'wx', mode: 0o600 })
    );
  } catch (error) {
    await fs.rm(temp, { force: true });

    throw error;
  }

  const copy = path.join(dir, `music-${hash.digest('hex').slice(0, 8)}.${extensionOf(head)}`);

  await fs.rename(temp, copy);

  return copy;
}

async function load(
  fields: unknown,
  root: string,
  base: string,
  project: unknown,
  keep: boolean
): Promise<{ bed: MusicBed | null; refusals: MusicBedRefusal[] }> {
  const entry = named(fields, base, root, project);

  if (entry === null) return { bed: null, refusals: [] };

  if (URL_SCHEME.test(entry.value)) {
    return refused(entry.at, `${entry.value}: a music bed is a file inside the project, not a URL`);
  }

  const found = await realInside(entry.file, await projectRoots(root));

  if ('problem' in found) return refused(entry.at, found.problem);

  const read = await readOnce(found.real, entry.file, keep).catch((error: Error) => ({ problem: error.message }));

  if ('problem' in read) return refused(entry.at, read.problem);

  return { bed: { at: entry.at, value: entry.value, real: read.copy ?? found.real }, refusals: [] };
}

/** The bed the content or the project file names, checked and copied; and why it was refused. */
export function loadMusicBed(
  fields: unknown,
  root: string,
  base: string,
  project?: unknown
): Promise<{ bed: MusicBed | null; refusals: MusicBedRefusal[] }> {
  return load(fields, root, base, project, true);
}

/** Why the bed cannot be read: what `leclap validate` reports. */
export async function musicBedRefusals(
  fields: unknown,
  root: string,
  base: string,
  project?: unknown
): Promise<MusicBedRefusal[]> {
  return (await load(fields, root, base, project, false)).refusals;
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

function logoBeatMedia(holder: unknown): boolean {
  const cards = isRecord(holder) ? holder.cards : undefined;
  const beat = isRecord(cards) ? cards.logoBeat : undefined;

  return isRecord(beat) && typeof beat.media === 'string' && beat.media !== '';
}

/**
 * The advisory a bed gets when a logo beat takes the music slot: the beat plays its own sound (or none), and the bed
 * is left out of the video, with no other word.
 */
export function musicBedAdvisories(
  fields: unknown,
  project?: unknown
): Array<{ path: string; code: string; message: string; severity: 'warn'; approx: false }> {
  const named = srcOf(fields) ?? srcOf(isRecord(project) ? project.evidence : undefined);
  const beat = logoBeatMedia(fields) || logoBeatMedia(isRecord(project) ? project.evidence : undefined);

  if (named === undefined || !beat) return [];

  return [
    {
      path: srcOf(fields) === undefined ? 'evidence.music.src' : 'music.src',
      code: 'music_bed_ignored',
      message:
        'a logo beat (cards.logoBeat.media) takes the music slot: the bed is not played, the beat plays its own sound or none',
      severity: 'warn',
      approx: false,
    },
  ];
}
