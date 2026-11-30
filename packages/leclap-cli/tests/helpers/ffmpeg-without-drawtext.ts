import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const CLI = path.resolve(here, '../../dist/index.js');

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** The first `ffmpeg` on PATH that lists drawtext, else null. */
export function drawtextFfmpeg(): string | null {
  try {
    const found = execFileSync('which', ['-a', 'ffmpeg'], { encoding: 'utf8' }).split('\n').filter(Boolean);

    return (
      found.find((binary) => {
        try {
          return /\sdrawtext\s/.test(execFileSync(binary, ['-hide_banner', '-filters'], { encoding: 'utf8' }));
        } catch {
          return false;
        }
      }) ?? null
    );
  } catch {
    return null;
  }
}

/**
 * A directory holding an `ffmpeg` that behaves like a build without libfreetype: it forwards to `real`, hides
 * drawtext from `-filters` and `-buildconf`, and fails any command that uses it the way a real build does.
 */
export function fakeFfmpegDir(real: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-fake-ffmpeg-'));
  const script = `#!/bin/bash
REAL='${real}'
for arg in "$@"; do
  case "$arg" in
    *drawtext*) echo "No such filter: 'drawtext'" >&2; exit 1 ;;
  esac
done
case " $* " in
  *" -filters "*) "$REAL" "$@" | grep -v ' drawtext '; exit 0 ;;
  *" -buildconf "*) "$REAL" "$@" | sed 's/--enable-libfreetype//; s/libfreetype//'; exit 0 ;;
esac
exec "$REAL" "$@"
`;
  fs.writeFileSync(path.join(dir, 'ffmpeg'), script, { mode: 0o755 });

  return dir;
}

export function runCli(args: string[], options: { cwd: string; pathPrefix?: string }): Promise<CliResult> {
  const env = { ...process.env, ...(options.pathPrefix && { PATH: `${options.pathPrefix}:${process.env.PATH}` }) };

  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [CLI, ...args],
      { cwd: options.cwd, env, timeout: 120_000, maxBuffer: 10 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const failed = typeof error?.code === 'number' ? error.code : 1;
        resolve({ code: error === null ? 0 : failed, stdout, stderr });
      }
    );
  });
}
