import fs from 'node:fs/promises';
import path from 'node:path';
import type { FieldInput } from 'ffmpeg-video-composer';

// `--content <file>`: a JSON document of field values. Keys starting with `_` are notes for the human
// who reads the file and never reach the engine, nor does `$schema`; a relative string naming a file that sits next to the
// content file becomes an absolute path, so a capture can be referenced as `"raw/before.webm"`.

async function isFile(candidate: string): Promise<boolean> {
  try {
    return (await fs.stat(candidate)).isFile();
  } catch {
    return false;
  }
}

/** A value with every relative string that names a file under `dir` made absolute, and `_` keys left out. */
export async function prepare(value: unknown, dir: string): Promise<unknown> {
  if (typeof value === 'string') {
    if (path.isAbsolute(value)) return value;

    const candidate = path.resolve(dir, value);

    return (await isFile(candidate)) ? candidate : value;
  }

  if (Array.isArray(value)) return Promise.all(value.map((item) => prepare(item, dir)));

  if (typeof value !== 'object' || value === null) return value;

  const entries = await Promise.all(
    Object.entries(value)
      .filter(([key]) => !key.startsWith('_'))
      .map(async ([key, item]) => [key, await prepare(item, dir)] as const)
  );

  return Object.fromEntries(entries);
}

async function readText(file: string, resolved: string): Promise<string> {
  try {
    return await fs.readFile(resolved, 'utf8');
  } catch {
    throw new Error(`--content: ${file} not found`);
  }
}

function parseJson(file: string, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    throw new Error(`--content: ${file} is not valid JSON (${reason})`);
  }
}

export async function loadContentFile(file: string, cwd: string): Promise<Record<string, FieldInput>> {
  const resolved = path.resolve(cwd, file);
  const parsed = parseJson(file, await readText(file, resolved));

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('--content: expected a JSON object');
  }

  // `$schema` is for the editor, never a value.
  const { $schema: _schema, ...content } = parsed as Record<string, unknown>;

  return (await prepare(content, path.dirname(resolved))) as Record<string, FieldInput>;
}

/** The folder a relative capture path is read against: the content file's, else the working directory. */
export function contentBase(file: string | undefined, cwd: string): string {
  return file === undefined ? cwd : path.dirname(path.resolve(cwd, file));
}

/** The values of `--content`, or none when the flag was not passed. */
export async function contentFromArg(file: string | undefined, cwd: string): Promise<Record<string, FieldInput>> {
  return file === undefined ? {} : loadContentFile(file, cwd);
}
