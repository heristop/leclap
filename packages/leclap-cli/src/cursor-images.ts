import { createHash } from 'node:crypto';
import { constants, rmSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { drawsHouseSkin, projectRoots, realInside } from './cursor-tracks.js';

// A project's own cursor image (`cursor.skin: { image, hotspot }`, in the content file or in the project file's
// `evidence` block). The engine never opens a path the template names: the CLI reads the image the way it reads a
// pointer track, from inside the project only (a missing file and an outside one get the same message). It opens the
// file once (never following a last link, never waiting on a FIFO), checks on that handle that it is a regular file of
// at most CURSOR_IMAGE_BYTES, reads it, and runs every check on those bytes: a PNG or a still WebP (never an SVG, which
// is not parsed; never an APNG or an animated WebP), its size from the very chunk FFmpeg decodes, 1 to
// CURSOR_IMAGE_SIDE px a side. It then writes those bytes to a plain-named copy (`cursor-<sha8>.png|webp`, no `%` for
// FFmpeg's image2 patterns) in a private temp folder, and hands the engine that copy's path, size and type under the
// very string that was written (ProjectConfig.cursorImages). The copy joins `trustedFiles`; the engine reads it by its
// type alone (decoder pinned, frames capped), so what FFmpeg decodes is what was checked.

export interface CursorImageRefusal {
  path: string;
  code: 'cursor_skin_unreadable';
  message: string;
}

export type CursorImageType = 'png' | 'webp';

export interface LoadedCursorImage {
  path: string;
  width: number;
  height: number;
  type: CursorImageType;
}

/** A cursor image is a few kilobytes: a megabyte is already far past one. */
export const CURSOR_IMAGE_BYTES = 1024 * 1024;
/** The engine's own cap (CURSOR_IMAGE_MAX_SIDE): the hotspot is in these pixels. */
export const CURSOR_IMAGE_SIDE = 512;
const URL_SCHEME = /^[a-z][a-z0-9+.-]+:/i;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// VP8X flags: an animated WebP is not drawn (FFmpeg decodes its first frame only, or fails).
const ANIMATED = 0x02;
const VP8_START = Buffer.from([0x9d, 0x01, 0x2a]);
// Never follow a last link swapped in after the check; never block on a FIFO swapped in (fstat refuses it next).
const OPEN_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function latin1(bytes: Buffer, from: number, to: number): string {
  return bytes.subarray(from, to).toString('latin1');
}

type Size = { width: number; height: number; type: CursorImageType };

// A PNG: its IHDR size; null for an APNG (an acTL chunk before the image data makes FFmpeg pick the apng demuxer).
function pngSize(bytes: Buffer): Size | null {
  if (bytes.length < 24 || latin1(bytes, 12, 16) !== 'IHDR') return null;

  for (let at = 8; at + 8 <= bytes.length; at += 12 + bytes.readUInt32BE(at)) {
    const type = latin1(bytes, at + 4, at + 8);

    if (type === 'acTL') return null;

    if (type === 'IDAT') return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), type: 'png' };
  }

  return null;
}

// The size a VP8L or VP8 chunk's bitstream gives (what FFmpeg decodes at), from its body at `at`; null otherwise.
function bitstreamSize(bytes: Buffer, fourcc: string, at: number): { width: number; height: number } | null {
  if (fourcc === 'VP8L' && at + 5 <= bytes.length && bytes[at] === 0x2f) {
    const bits = bytes.readUInt32LE(at + 1);

    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }

  if (fourcc === 'VP8 ' && at + 10 <= bytes.length && bytes.subarray(at + 3, at + 6).equals(VP8_START)) {
    return { width: bytes.readUInt16LE(at + 6) & 0x3fff, height: bytes.readUInt16LE(at + 8) & 0x3fff };
  }

  return null;
}

interface WebpChunk {
  fourcc: string;
  /** Where its body starts. */
  at: number;
}

// Every RIFF chunk of a WebP, in order (each body padded to an even length), up to the end of the bytes.
function webpChunks(bytes: Buffer): WebpChunk[] {
  const chunks: WebpChunk[] = [];

  for (let at = 12; at + 8 <= bytes.length; at += 8 + bytes.readUInt32LE(at + 4) + (bytes.readUInt32LE(at + 4) % 2)) {
    chunks.push({ fourcc: latin1(bytes, at, at + 4), at: at + 8 });
  }

  return chunks;
}

// A WebP: a lone VP8L/VP8 chunk's size; or, behind a VP8X canvas, the first bitstream chunk's size, which must be the
// canvas (FFmpeg decodes the bitstream size whatever the canvas says). An animated one (its flag, an ANIM or ANMF chunk)
// is refused.
function webpSize(bytes: Buffer): Size | null {
  const chunks = webpChunks(bytes);

  if (chunks.length === 0) return null;

  const [first] = chunks;

  if (first.fourcc === 'VP8X') return extendedSize(bytes, chunks);

  const size = bitstreamSize(bytes, first.fourcc, first.at);

  return size && { ...size, type: 'webp' };
}

// Behind a VP8X canvas (the first chunk): the first bitstream chunk's size, when it is the canvas and nothing animates.
function extendedSize(bytes: Buffer, chunks: WebpChunk[]): Size | null {
  const [first] = chunks;

  if (first.at + 10 > bytes.length || (bytes[first.at] & ANIMATED) !== 0) return null;

  if (chunks.some((chunk) => chunk.fourcc === 'ANIM' || chunk.fourcc === 'ANMF')) return null;

  const canvas = { width: bytes.readUIntLE(first.at + 4, 3) + 1, height: bytes.readUIntLE(first.at + 7, 3) + 1 };
  const stream = chunks.find((chunk) => chunk.fourcc === 'VP8L' || chunk.fourcc === 'VP8 ');
  const size = stream ? bitstreamSize(bytes, stream.fourcc, stream.at) : null;

  if (!size || size.width !== canvas.width || size.height !== canvas.height) return null;

  return { ...size, type: 'webp' };
}

/**
 * The pixel size and type of a PNG or a still WebP, from its whole bytes; null for anything else (an SVG, a GIF, an
 * APNG, an animated WebP, a WebP whose canvas and bitstream disagree, truncated bytes).
 */
export function imageSize(bytes: Buffer): Size | null {
  if (bytes.subarray(0, 8).equals(PNG)) return pngSize(bytes);

  return latin1(bytes, 0, 4) === 'RIFF' && latin1(bytes, 8, 12) === 'WEBP' ? webpSize(bytes) : null;
}

type Bytes = { bytes: Buffer } | { problem: string };

// Fills `buffer` from `from` until the end of the file or of the buffer (one byte past the cap): how many bytes it read.
async function readAll(handle: fs.FileHandle, buffer: Buffer, from: number): Promise<number> {
  if (from >= buffer.length) return from;

  const { bytesRead } = await handle.read(buffer, from, buffer.length - from, from);

  return bytesRead === 0 ? from : readAll(handle, buffer, from + bytesRead);
}

// The file's bytes, read through one handle: a regular file (by fstat on that handle) of at most CURSOR_IMAGE_BYTES.
async function readOnce(real: string, file: string): Promise<Bytes> {
  const handle = await fs.open(real, OPEN_FLAGS).catch(() => null);

  if (!handle) return { problem: `${file} is not a regular file` };

  try {
    const stats = await handle.stat();

    if (!stats.isFile()) return { problem: `${file} is not a regular file` };

    const buffer = Buffer.alloc(CURSOR_IMAGE_BYTES + 1);
    const read = await readAll(handle, buffer, 0);

    if (read > CURSOR_IMAGE_BYTES) {
      return {
        problem: `${file} is too large for a cursor image (${Math.max(stats.size, read)} bytes, at most ${CURSOR_IMAGE_BYTES})`,
      };
    }

    return { bytes: buffer.subarray(0, read) };
  } finally {
    await handle.close();
  }
}

let copies: Promise<string> | undefined;

// The private folder the checked copies go to, made once a process and removed when it exits.
export function copyDir(): Promise<string> {
  copies ??= fs.mkdtemp(path.join(os.tmpdir(), 'leclap-cursor-')).then((dir) => {
    process.once('exit', () => {
      rmSync(dir, { recursive: true, force: true });
    });

    return dir;
  });

  return copies;
}

// Writes the checked bytes to `cursor-<sha8>.<type>`: a name FFmpeg can never read as a pattern.
async function writeCopy(bytes: Buffer, type: CursorImageType): Promise<string> {
  const name = `cursor-${createHash('sha256').update(bytes).digest('hex').slice(0, 8)}.${type}`;
  const copy = path.join(await copyDir(), name);

  await fs.writeFile(copy, bytes, { mode: 0o600 });

  return copy;
}

interface Named {
  /** Where the image string sits, for the refusal. */
  at: string;
  value: string;
  file: string;
}

function imageOfSkin(cursor: unknown): string | null {
  const skin = isRecord(cursor) ? cursor.skin : undefined;
  const image = isRecord(skin) ? skin.image : undefined;

  return typeof image === 'string' && image !== '' ? image : null;
}

// The image the drawn cursor uses: the content's own skin (read against its folder) wins over the project file's
// (read against the project root), as the content wins over the house look; a built-in skin in the content leaves no
// image to read.
function namedImage(fields: Record<string, unknown>, root: string, base: string, project?: unknown): Named | null {
  if (isRecord(fields.cursor) && fields.cursor.skin !== undefined) {
    const own = imageOfSkin(fields.cursor);

    return own === null ? null : { at: 'cursor.skin.image', value: own, file: path.resolve(base, own) };
  }

  const evidence = isRecord(project) && isRecord(project.evidence) ? project.evidence : undefined;
  const house = imageOfSkin(evidence?.cursor);

  return house === null ? null : { at: 'evidence.cursor.skin.image', value: house, file: path.resolve(root, house) };
}

type Read = { image: LoadedCursorImage } | { problem: string };

async function readImage(named: Named, root: string): Promise<Read> {
  const { value, file } = named;

  if (URL_SCHEME.test(value) && !path.isAbsolute(value)) {
    return { problem: `${value}: a cursor image is a file inside the project, not a URL` };
  }

  const found = await realInside(file, await projectRoots(root));

  if ('problem' in found) return found;

  const read = await readOnce(found.real, file);

  if ('problem' in read) return read;

  const size = imageSize(read.bytes);

  if (!size) return { problem: `${file} is not a PNG or a still WebP` };

  if (size.width < 1 || size.height < 1) {
    return { problem: `${file} is ${size.width}x${size.height}: an image needs at least 1 px a side` };
  }

  if (Math.max(size.width, size.height) > CURSOR_IMAGE_SIDE) {
    return { problem: `${file} is ${size.width}x${size.height}, more than ${CURSOR_IMAGE_SIDE} px a side` };
  }

  return { image: { path: await writeCopy(read.bytes, size.type), ...size } };
}

/**
 * The cursor image the content or the project file names, read, keyed by the string written; and why it was refused.
 * Nothing is read when no shown viewport draws the named skin: no side names a pointer track, or every viewport that
 * does sets a built-in skin of its own. `root` is the project root, `base` the content file's folder, `project` the
 * project file's values.
 */
export async function loadCursorImages(
  fields: unknown,
  root: string,
  base: string,
  project?: unknown
): Promise<{ images: Record<string, LoadedCursorImage>; refusals: CursorImageRefusal[] }> {
  const named =
    isRecord(fields) && drawsHouseSkin(fields, base, project) ? namedImage(fields, root, base, project) : null;

  if (!named) return { images: {}, refusals: [] };

  const read = await readImage(named, root);

  if ('problem' in read) {
    return { images: {}, refusals: [{ path: named.at, code: 'cursor_skin_unreadable', message: read.problem }] };
  }

  return { images: { [named.value]: read.image }, refusals: [] };
}

/** Why the cursor image cannot be read: what `leclap validate` reports. */
export async function cursorImageRefusals(
  fields: unknown,
  root: string,
  base: string,
  project?: unknown
): Promise<CursorImageRefusal[]> {
  return (await loadCursorImages(fields, root, base, project)).refusals;
}
