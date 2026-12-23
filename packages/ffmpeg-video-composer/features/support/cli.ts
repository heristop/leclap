import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The built CLI: `pnpm test:integration` builds it before the scenarios run.
const CLI = fileURLToPath(new URL('../../../leclap-cli/dist/index.js', import.meta.url));
// A full evidence render: two comparisons, two HTML cards, the poster and the manifest.
export const RENDER_TIMEOUT = 900_000;

function exitCode(error: { code?: unknown } | null): number {
  if (error === null) return 0;

  return typeof error.code === 'number' ? error.code : 1;
}

// The exit code and the whole output of the built CLI run in `cwd`; it resolves on a failure too. The CLI is
// plain JavaScript: the runner's `--import tsx/esm` is not passed on (it would not resolve from `cwd`). The
// project sits in the OS temp dir, which the engine always reads from: the CLI gets its own temp dir inside
// the project, so the captures in `raw/` are readable only because the CLI binds them by exact path.
export async function runCli(
  args: string[],
  cwd: string,
  env: Record<string, string> = {}
): Promise<{ code: number; output: string }> {
  const { NODE_OPTIONS: _runnerOptions, ...inherited } = process.env;
  const tmp = path.join(cwd, 'tmp');
  const childEnv = { ...inherited, ...env, TMPDIR: tmp, TMP: tmp, TEMP: tmp };

  await mkdir(tmp, { recursive: true });

  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [CLI, ...args],
      { cwd, env: childEnv, timeout: RENDER_TIMEOUT, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        resolve({ code: exitCode(error), output: `${stdout}${stderr}` });
      }
    );
  });
}
