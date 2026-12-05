import fs from 'node:fs/promises';
import path from 'node:path';
import { namesCursorTracks, projectRoots, realInside } from './cursor-tracks.js';

// A project's own cursor image (`cursor.skin: { image, hotspot }`, in the content file or in the project file's
// `evidence` block). The engine never opens a path the template names: the CLI reads the image the way it reads a
// pointer track, from inside the project only (a missing file and an outside one get the same message), a regular file,
// at most CURSOR_IMAGE_BYTES, a PNG or a still WebP by its header (never an SVG, which is not parsed), at most
// CURSOR_IMAGE_SIDE px a side, and hands the engine its real path and pixel size under the very string that was written
// (ProjectConfig.cursorImages). The real path joins `trustedFiles`, so the engine reads that very file.

export interface CursorImageRefusal {
  path: string;
  code: 'cursor_skin_unreadable';
  message: string;
}

export interface LoadedCursorImage {
  path: string;
  width: number;
  height: number;
}

/** A cursor image is a few kilobytes: a megabyte is already far past one. */
export const CURSOR_IMAGE_BYTES = 1024 * 1024;
/** The engine's own cap (CURSOR_IMAGE_MAX_SIDE): the hotspot is in these pixels. */
export const CURSOR_IMAGE_SIDE = 512;
// The header bytes that hold the size: a PNG's IHDR, or a WebP's first chunk.
const HEAD = 32;
const URL_SCHEME = /^[a-z][a-z0-9+.-]+:/i;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// VP8X flags: an animated WebP is not drawn (FFmpeg decodes its first frame only, or fails).
const ANIMATED = 0x02;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function latin1(head: Buffer, from: number, to: number): string {
  return head.subarray(from, to).toString('latin1');
}

type Size = { width: number; height: number };

function pngSize(head: Buffer): Size | null {
  if (head.length < 24 || latin1(head, 12, 16) !== 'IHDR') return null;

  return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
}

function webpSize(head: Buffer): Size | null {
  const chunk = latin1(head, 12, 16);

  if (chunk === 'VP8X' && head.length >= 30) {
    if ((head[20] & ANIMATED) !== 0) return null;

    return { width: head.readUIntLE(24, 3) + 1, height: head.readUIntLE(27, 3) + 1 };
  }

  if (chunk === 'VP8L' && head.length >= 25 && head[20] === 0x2f) {
    const bits = head.readUInt32LE(21);

    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }

  if (chunk === 'VP8 ' && head.length >= 30 && head.subarray(23, 26).equals(Buffer.from([0x9d, 0x01, 0x2a]))) {
    return { width: head.readUInt16LE(26) & 0x3fff, height: head.readUInt16LE(28) & 0x3fff };
  }

  return null;
}

/** The pixel size a PNG or a still WebP header gives, or null for anything else (an SVG, a GIF, an animated WebP). */
export function imageSize(head: Buffer): Size | null {
  if (head.subarray(0, 8).equals(PNG)) return pngSize(head);

  return latin1(head, 0, 4) === 'RIFF' && latin1(head, 8, 12) === 'WEBP' ? webpSize(head) : null;
}

async function readHead(file: string): Promise<Buffer> {
  const handle = await fs.open(file, 'r');

  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(HEAD), 0, HEAD, 0);

    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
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

  const stats = await fs.stat(found.real);

  if (!stats.isFile()) return { problem: `${file} is not a regular file` };

  if (stats.size > CURSOR_IMAGE_BYTES) {
    return { problem: `${file} is too large for a cursor image (${stats.size} bytes, at most ${CURSOR_IMAGE_BYTES})` };
  }

  const size = imageSize(await readHead(found.real));

  if (!size) return { problem: `${file} is not a PNG or a still WebP` };

  if (size.width < 1 || size.height < 1 || Math.max(size.width, size.height) > CURSOR_IMAGE_SIDE) {
    return { problem: `${file} is ${size.width}x${size.height}, more than ${CURSOR_IMAGE_SIDE} px a side` };
  }

  return { image: { path: found.real, ...size } };
}

/**
 * The cursor image the content or the project file names, read, keyed by the string written; and why it was refused.
 * Nothing is read when no shown side names a pointer track (no cursor is drawn). `root` is the project root, `base`
 * the content file's folder, `project` the project file's values.
 */
export async function loadCursorImages(
  fields: unknown,
  root: string,
  base: string,
  project?: unknown
): Promise<{ images: Record<string, LoadedCursorImage>; refusals: CursorImageRefusal[] }> {
  const named =
    isRecord(fields) && namesCursorTracks(fields, base, project) ? namedImage(fields, root, base, project) : null;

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
