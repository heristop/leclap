import fs from 'node:fs/promises';
import path from 'node:path';
import type { TemplateDescriptor } from 'ffmpeg-video-composer';

// The files a content file names in the template's `media` fields. The CLI binds them so the engine probes them
// and reads them by exact path wherever they sit (ProjectConfig.trustedFiles). The content file is trusted like a
// command-line argument, within the project: before binding, each file must be a regular file, inside the
// project root, and an image or a video by its first bytes (R19). The house-style files a content file names (the logo
// beat's, the corner mark) are checked the same way, a sound for the beat's audio, so a wrong one fails validation
// instead of the render, and are trusted by real path too, so the engine reads them where they sit (R43).

interface FieldDeclaration {
  type?: string;
  items?: FieldDeclaration;
  properties?: Record<string, FieldDeclaration>;
}

/** A file a `media` field holds, with the path of the value in the content (`viewports[0].sides[1].capture`). */
export interface MediaEntry {
  path: string;
  file: string;
}

// The entry with the value as the content wrote it, the key its checked real path replaces.
interface WrittenEntry extends MediaEntry {
  value: string;
}

export interface MediaRefusal {
  path: string;
  code: 'media_missing' | 'media_not_a_file' | 'media_outside_project' | 'media_not_media';
  message: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// `global.fields` by name, whether it is written as a record or as a list of named fields.
function declaredFields(template: TemplateDescriptor): Record<string, FieldDeclaration> {
  const fields: unknown = template.global?.fields;

  if (Array.isArray(fields)) {
    return Object.fromEntries(
      (fields as Array<FieldDeclaration & { name: string }>).map((field) => [field.name, field])
    );
  }

  return isRecord(fields) ? (fields as Record<string, FieldDeclaration>) : {};
}

// A file a section of the content names (a `section` field, any template section): every absolute string inside
// it, which the content loader made of each relative path naming a file next to the content file. It may be an
// image, a video or a sound; a relative string or a url is the engine's to resolve, under the assets directory.
function sectionEntries(value: unknown, at: string): CheckedFile[] {
  if (typeof value === 'string') return fileEntry(value, at).map((entry) => ({ ...entry, anyMedia: true }));

  if (Array.isArray(value)) return value.flatMap((item, index) => sectionEntries(item, `${at}[${index}]`));

  return isRecord(value) ? Object.entries(value).flatMap(([key, item]) => sectionEntries(item, `${at}.${key}`)) : [];
}

// Lists and objects walked. A relative path is resolved against `base`, the content file's folder: the content
// loader already made absolute every path that names a file there, so one still relative is a miss to report
// (media_missing, with its key), never a file the engine would look up under the assets directory. Without a
// base, a relative path is skipped.
function entriesOf(field: FieldDeclaration | undefined, value: unknown, at: string, base?: string): CheckedFile[] {
  if (field?.type === 'media') return fileEntry(value, at, base);

  if (field?.type === 'section') return sectionEntries(value, at);

  if (field?.type === 'list') return listEntries(field, value, at, base);

  return field?.type === 'object' ? objectEntries(field, value, at, base) : [];
}

const URL_SCHEME = /^[a-z][a-z0-9+.-]+:/i;

function fileEntry(value: unknown, at: string, base?: string): WrittenEntry[] {
  if (typeof value !== 'string' || value === '') return [];

  if (path.isAbsolute(value)) return [{ path: at, file: value, value }];

  return base === undefined || URL_SCHEME.test(value) ? [] : [{ path: at, file: path.resolve(base, value), value }];
}

function listEntries(field: FieldDeclaration, value: unknown, at: string, base?: string): CheckedFile[] {
  return Array.isArray(value)
    ? value.flatMap((item, index) => entriesOf(field.items, item, `${at}[${index}]`, base))
    : [];
}

function objectEntries(field: FieldDeclaration, value: unknown, at: string, base?: string): CheckedFile[] {
  if (!isRecord(value)) return [];

  return Object.entries(field.properties ?? {}).flatMap(([key, property]) =>
    entriesOf(property, value[key], `${at}.${key}`, base)
  );
}

/** The house-style key of the picture behind the sections. */
const BACKDROP_KEY = 'theme.backdrop';

type HouseKind = Pick<CheckedFile, 'audio' | 'picture'>;

// The house-style keys of a content file holding a file, and what it has to be: an image or a video, a sound, or a
// still picture.
const HOUSE_FILES: ReadonlyArray<[at: string, kind: HouseKind]> = [
  ['cards.logoBeat.media', { audio: false }],
  ['cards.logoBeat.audio', { audio: true }],
  ['cards.logoBeat.text.image', { audio: false }],
  ['cards.logoBeat.mark.image', { audio: false }],
  ['cornerMark.url', { audio: false }],
  [BACKDROP_KEY, { audio: false, picture: true }],
];

interface CheckedFile extends WrittenEntry {
  audio?: boolean;
  /** A still picture, never a video. */
  picture?: boolean;
  /** A file a content section names: an image, a video or a sound. */
  anyMedia?: boolean;
}

function valueAt(values: unknown, at: string): unknown {
  return at.split('.').reduce<unknown>((value, key) => (isRecord(value) ? value[key] : undefined), values);
}

// A relative path or a url is the engine's to resolve, under the assets directory.
function houseFiles(fields: unknown): CheckedFile[] {
  return HOUSE_FILES.flatMap(([at, kind]) =>
    fileEntry(valueAt(fields, at), at).map((entry) => ({ ...entry, ...kind }))
  );
}

/** Every house-style file these content values name by an absolute path (`cards.logoBeat.audio`, `cornerMark.url`). */
export function houseEntries(fields: unknown): MediaEntry[] {
  return houseFiles(fields).map(({ path: at, file }) => ({ path: at, file }));
}

// The values with the house file at `keys` replaced by its checked real path; other values are left as they are.
function withHouseRealPath(value: unknown, keys: string[], reals: RealPaths): unknown {
  if (keys.length === 0) return typeof value === 'string' ? (reals.get(value) ?? value) : value;

  if (!isRecord(value) || !Object.hasOwn(value, keys[0])) return value;

  return { ...value, [keys[0]]: withHouseRealPath(value[keys[0]], keys.slice(1), reals) };
}

function writtenEntries(template: TemplateDescriptor, fields: unknown, base?: string): CheckedFile[] {
  const values = isRecord(fields) ? fields : {};

  return Object.entries(declaredFields(template)).flatMap(([name, field]) =>
    entriesOf(field, values[name], name, base)
  );
}

/** Every file the template's `media` fields hold in these values by an absolute path. */
export function mediaEntries(template: TemplateDescriptor, fields: unknown): MediaEntry[] {
  return writtenEntries(template, fields);
}

// The media kinds the evidence template takes, by their first bytes: png, jpeg, gif, webp, mp4/mov, webm/mkv.
function asciiAt(head: Buffer, from: number, to: number): string {
  return head.subarray(from, to).toString('latin1');
}

const LEGACY_ATOMS = ['moov', 'mdat', 'free', 'skip', 'wide', 'pnot', 'uuid'];

// mp4/mov: an `ftyp` box with a brand (bytes 8-12), or a legacy QuickTime file opening on another atom whose
// size (bytes 0-4, big-endian) fits the file. A text that happens to spell "free" at byte 4 has no such size.
function isIsoMedia(head: Buffer, size: number): boolean {
  if (head.length < 12) return false;

  if (asciiAt(head, 4, 8) === 'ftyp') return /^[\x20-\x7e]{4}$/.test(asciiAt(head, 8, 12));

  const atom = head.readUInt32BE(0);

  return LEGACY_ATOMS.includes(asciiAt(head, 4, 8)) && atom >= 8 && atom <= size;
}

function isPictureHead(head: Buffer): boolean {
  return (
    head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ||
    head.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ||
    (asciiAt(head, 0, 4) === 'RIFF' && asciiAt(head, 8, 12) === 'WEBP')
  );
}

function isMediaHead(head: Buffer, size: number): boolean {
  return (
    isPictureHead(head) ||
    asciiAt(head, 0, 4) === 'GIF8' ||
    isIsoMedia(head, size) ||
    head.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
  );
}

// The sounds a logo beat plays, by their first bytes: mp3 (ID3 tag or frame sync), aac (ADTS), m4a, wav, ogg, flac,
// webm/mka.
function isAudioHead(head: Buffer, size: number): boolean {
  return (
    asciiAt(head, 0, 3) === 'ID3' ||
    (head.length > 1 && head[0] === 0xff && (head[1] & 0xe0) === 0xe0) ||
    isIsoMedia(head, size) ||
    (asciiAt(head, 0, 4) === 'RIFF' && asciiAt(head, 8, 12) === 'WAVE') ||
    ['OggS', 'fLaC'].includes(asciiAt(head, 0, 4)) ||
    head.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
  );
}

/** Whether the first bytes (and size) of a file are those of a sound a bed or a logo beat plays. */
export function looksLikeAudio(head: Buffer, size: number): boolean {
  return isAudioHead(head, size);
}

export async function readHead(file: string): Promise<Buffer> {
  const handle = await fs.open(file, 'r');

  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(12), 0, 12, 0);

    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

function inside(root: string, file: string): boolean {
  const relative = path.relative(root, file);

  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

type Checked = { refusal: MediaRefusal } | { real: string };

// What a file must be by its first bytes, and what to call it when it is not.
function kindOf(entry: CheckedFile): { fits: (head: Buffer, size: number) => boolean; what: string; noun: string } {
  if (entry.anyMedia) {
    return {
      fits: (head, size) => isMediaHead(head, size) || isAudioHead(head, size),
      what: 'an image, a video or a sound',
      noun: 'file',
    };
  }

  if (entry.picture) return { fits: isPictureHead, what: 'a still picture (PNG, JPEG or WebP)', noun: 'file' };

  if (entry.audio) return { fits: isAudioHead, what: 'an audio file', noun: 'file' };

  return { fits: isMediaHead, what: 'an image or a video', noun: entry.audio === undefined ? 'capture' : 'file' };
}

async function checkedEntry(entry: CheckedFile, root: string, place = 'the project'): Promise<Checked> {
  function refuse(code: MediaRefusal['code'], message: string): Checked {
    return { refusal: { path: entry.path, code, message } };
  }

  const kind = kindOf(entry);
  const real = await fs.realpath(entry.file).catch(() => null);

  if (real === null) return refuse('media_missing', `${entry.file} does not exist`);

  const stats = await fs.stat(real);

  if (!stats.isFile()) return refuse('media_not_a_file', `${entry.file} is not a regular file`);

  if (!inside(root, real)) {
    return refuse(
      'media_outside_project',
      `${entry.file} is outside ${place} (${root}): move the ${kind.noun} into ${place === 'the project' ? 'the project folder' : place}`
    );
  }

  const head = await readHead(real);

  return kind.fits(head, stats.size) ? { real } : refuse('media_not_media', `${entry.file} is not ${kind.what}`);
}

async function checkedEntries(template: TemplateDescriptor, fields: unknown, root: string, base: string) {
  const entries: CheckedFile[] = [...writtenEntries(template, fields, base), ...houseFiles(fields)];
  const realRoot = entries.length === 0 ? root : await fs.realpath(root).catch(() => path.resolve(root));

  return Promise.all(entries.map(async (entry) => ({ entry, checked: await checkedEntry(entry, realRoot) })));
}

/**
 * Why each file the content names may not be bound: missing, not a regular file, outside `root`, not media. A
 * relative capture path is read against `base`, the content file's folder (the working directory by default).
 */
export async function mediaRefusals(
  template: TemplateDescriptor,
  fields: unknown,
  root: string,
  base = process.cwd()
): Promise<MediaRefusal[]> {
  return refusalsOf(await checkedEntries(template, fields, root, base));
}

function refusalsOf(checked: Array<{ checked: Checked }>): MediaRefusal[] {
  return checked.flatMap(({ checked: outcome }) => ('refusal' in outcome ? [outcome.refusal] : []));
}

type RealPaths = ReadonlyMap<string, string>;

type Rebind = (field: FieldDeclaration, value: unknown, reals: RealPaths) => unknown;

// The value with each file a `media` field holds replaced by its checked real path; the same walk as entriesOf.
const REBIND: Record<string, Rebind> = {
  media: (_field, value, reals) => (typeof value === 'string' ? (reals.get(value) ?? value) : value),
  section: (_field, value, reals) => sectionWithRealPaths(value, reals),
  list: (field, value, reals) =>
    Array.isArray(value) ? value.map((item) => withRealPaths(field.items, item, reals)) : value,
  object: (field, value, reals) =>
    isRecord(value) ? objectWithRealPaths(field.properties ?? {}, value, reals) : value,
};

// A content section with each file it names replaced by its checked real path.
function sectionWithRealPaths(value: unknown, reals: RealPaths): unknown {
  if (typeof value === 'string') return reals.get(value) ?? value;

  if (Array.isArray(value)) return value.map((item) => sectionWithRealPaths(item, reals));

  return isRecord(value)
    ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, sectionWithRealPaths(item, reals)]))
    : value;
}

function withRealPaths(field: FieldDeclaration | undefined, value: unknown, reals: RealPaths): unknown {
  const type = field?.type ?? '';

  return field && Object.hasOwn(REBIND, type) ? REBIND[type](field, value, reals) : value;
}

function objectWithRealPaths(
  properties: Record<string, FieldDeclaration>,
  value: Record<string, unknown>,
  reals: RealPaths
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      Object.hasOwn(properties, key) ? withRealPaths(properties[key], item, reals) : item,
    ])
  );
}

/**
 * The values with every file the content names replaced by the real path that was checked, so the engine
 * binds and reads that very file (R19). Throws one error listing every refusal; the render, snapshot and
 * compare commands call it before binding.
 */
export async function assertBindableMedia(
  template: TemplateDescriptor,
  fields: unknown,
  root: string,
  base = process.cwd()
): Promise<unknown> {
  const checked = await checkedEntries(template, fields, root, base);
  const refusals = refusalsOf(checked);

  if (refusals.length > 0) throw new Error(refusals.map((refusal) => `${refusal.path}: ${refusal.message}`).join('\n'));

  if (checked.length === 0 || !isRecord(fields)) return fields;

  const reals = new Map(
    checked.flatMap(({ entry, checked: outcome }) => ('real' in outcome ? [[entry.value, outcome.real] as const] : []))
  );

  return HOUSE_FILES.reduce<unknown>(
    (values, [at]) => withHouseRealPath(values, at.split('.'), reals),
    objectWithRealPaths(declaredFields(template), fields, reals)
  );
}

/** Where a backdrop may sit: under the assets directory, or one of the files assertBindableMedia already accepted. */
export interface BackdropPlace {
  assetsDir: string;
  accepted: readonly string[];
}

/** The absolute backdrop the content names, once mediaRefusals or assertBindableMedia accepted it; none otherwise. */
export function acceptedBackdrop(fields: unknown): string[] {
  return houseEntries(fields).flatMap((entry) => (entry.path === BACKDROP_KEY ? [entry.file] : []));
}

/**
 * The real path of a backdrop, whichever file names it, or why it is refused: the same check as a capture's, with the
 * real assets directory as its root and a still picture as its only kind. The engine reads relative paths from there.
 */
export async function checkedBackdrop(value: string, { assetsDir, accepted }: BackdropPlace): Promise<Checked> {
  const file = path.resolve(assetsDir, value);
  const entry: CheckedFile = { path: `evidence.${BACKDROP_KEY}`, file, value, picture: true };
  const real = await fs.realpath(file).catch(() => null);
  const trusted = await Promise.all(accepted.map((item) => fs.realpath(item).catch(() => null)));
  const root = await fs.realpath(assetsDir).catch(() => path.resolve(assetsDir));
  const within = real !== null && trusted.includes(real) ? path.dirname(real) : root;

  return checkedEntry(entry, within, 'the assets directory');
}

/** The config with the backdrop replaced by its checked real path, in the file that names it. */
export function withBackdropPath<T extends { fields?: unknown; project?: unknown }>(config: T, real: string): T {
  if (typeof valueAt(config.fields, BACKDROP_KEY) === 'string') {
    return { ...config, fields: withValue(config.fields, BACKDROP_KEY.split('.'), real) };
  }

  return { ...config, project: withValue(config.project, ['evidence', ...BACKDROP_KEY.split('.')], real) };
}

function withValue(value: unknown, keys: string[], leaf: string): unknown {
  if (keys.length === 0) return leaf;

  const holder = isRecord(value) ? value : {};

  return { ...holder, [keys[0]]: withValue(holder[keys[0]], keys.slice(1), leaf) };
}
