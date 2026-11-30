// The files an FFmpeg command reads, and their digests: `-i` sources and the files named inside filter
// arguments (drawtext `fontfile=`/`textfile=`, `lut3d=file=`, `movie=filename=`). Shared by the section
// cache key and the plan hash. Node only.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseCommand } from '../platform/ffmpeg/parse-command';
import { rememberBounded } from '../utils/bounded-cache';

// Engine paths never hold whitespace, quotes, colons or commas (core/arg-guard.ts), so a value ends at the
// first of them whether it is quoted or not.
const FILE_OPTION = /(?:fontfile|textfile|filename|file)='?([^':,\s\]]+)/g;

export function isFile(candidate: string): boolean {
  try {
    return fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

/** Files named by filter options inside one argument (e.g. drawtext `fontfile='…'`). */
export function filterFiles(arg: string): string[] {
  return [...arg.matchAll(FILE_OPTION)].map((match) => match[1]).filter(isFile);
}

/** Every existing file the command reads (never its output, the last argument), absolute and sorted. */
export function commandInputFiles(command: string): string[] {
  const args = parseCommand(command);
  const found = new Set<string>();

  for (const [index, arg] of args.slice(0, -1).entries()) {
    if (args.at(index - 1) === '-i' && isFile(arg)) found.add(path.resolve(arg));

    for (const file of filterFiles(arg)) found.add(path.resolve(file));
  }

  return [...found].sort();
}

// Digests keyed by path + inode + size + mtime + ctime: a render digests the same fonts and clips many times. Bounded: every render
// rewrites its staged inputs (new mtime, new key), so a long-lived host would otherwise keep one entry per input of
// every render it ever ran.
const digests = new Map<string, Promise<string>>();
// Far above one template's working set (every font, clip and cube across its sections): a slot is a short string.
const DIGEST_SLOTS = 4096;

function streamDigest(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file)
      .on('data', (chunk) => {
        hash.update(chunk);
      })
      .on('error', reject)
      .on('end', () => {
        resolve(hash.digest('hex'));
      });
  });
}

/** SHA-256 of a file's bytes (hex), memoized while the file is unchanged. */
export function fileDigest(file: string): Promise<string> {
  const stat = fs.statSync(file);
  const key = `${file}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
  const cached = digests.get(key);

  // A hit is stored again, so the entries a render keeps asking for are the last to be evicted.
  if (cached) return rememberBounded(digests, key, cached, DIGEST_SLOTS);

  const pending = rememberBounded(digests, key, streamDigest(file), DIGEST_SLOTS);
  pending.catch(() => {
    if (digests.get(key) === pending) digests.delete(key);
  });

  return pending;
}
