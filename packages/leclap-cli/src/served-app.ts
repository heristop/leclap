import { spawn, type ChildProcess } from 'node:child_process';

// `leclap capture --serve`: build an app, serve it, run a capture against it, then stop it, replacing the
// the old capture.sh recipe. The server runs in a process group of its own, so the whole tree (a `vite preview` behind
// `npx`) stops with it, on success, on failure and on SIGINT / SIGTERM / SIGHUP, never an orphan holding the port.
//
// POSIX process groups only. On Windows the direct child is stopped and a note says its children may remain: that
// path is best effort and untested (there is no Windows CI).

export type ServeErrorCode =
  | 'capture_port_busy'
  | 'capture_server_exited'
  | 'capture_server_timeout'
  | 'capture_build_failed';

export class ServeError extends Error {
  readonly code: ServeErrorCode;

  constructor(code: ServeErrorCode, message: string) {
    super(message);
    this.name = 'ServeError';
    this.code = code;
  }
}

export interface ServedAppOptions {
  /** Where `build` and `serve` run. */
  dir: string;
  build?: string;
  /** Must stay in the foreground and listen on the PORT it is given. */
  serve: string;
  port: number;
  /** How long the server has to answer. Default 60000. */
  timeoutMs?: number;
}

const POLL_MS = 500;
const GRACE_MS = 5000;
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
const POSIX = process.platform !== 'win32';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Any HTTP answer counts, like `curl -s`: a 404 still means something listens.
async function answers(url: string): Promise<boolean> {
  try {
    await fetch(url, { signal: AbortSignal.timeout(2000) });

    return true;
  } catch {
    return false;
  }
}

// What went wrong with a finished command: empty when it exited 0.
function endedWith(code: number | null, signal: NodeJS.Signals | null): string {
  if (signal) return `signal ${signal}`;

  return code === 0 ? '' : `exit ${code}`;
}

async function runBuild(command: string, dir: string): Promise<void> {
  const child = spawn(command, { cwd: dir, shell: true, stdio: ['ignore', 2, 2] });
  const ended = await new Promise<string>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code, signal) => {
      resolve(endedWith(code, signal));
    });
  });

  if (ended) throw new ServeError('capture_build_failed', `the build command failed (${command}, ${ended})`);
}

function sendToGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  try {
    if (!POSIX || child.pid === undefined) {
      child.kill(signal);

      return;
    }

    process.kill(-child.pid, signal);
  } catch {
    // The group is already gone.
  }
}

function groupAlive(child: ChildProcess): boolean {
  if (child.pid === undefined) return false;

  try {
    process.kill(POSIX ? -child.pid : child.pid, 0);

    return true;
  } catch {
    return false;
  }
}

// Polls until `done` holds or the deadline passes; true when it held.
async function pollUntil(done: () => boolean | Promise<boolean>, deadline: number, everyMs: number): Promise<boolean> {
  if (await done()) return true;

  if (Date.now() >= deadline) return false;

  await sleep(everyMs);

  return pollUntil(done, deadline, everyMs);
}

async function stopGroup(child: ChildProcess): Promise<void> {
  if (!POSIX) console.error('leclap: stopping the server on Windows; processes it started may remain');

  sendToGroup(child, 'SIGTERM');

  if (await pollUntil(() => !groupAlive(child), Date.now() + GRACE_MS, 50)) return;

  sendToGroup(child, 'SIGKILL');
}

// SIGTERM to the group, SIGKILL when it is still there after the grace period. Safe to call more than once.
function groupStopper(child: ChildProcess): () => Promise<void> {
  let stopping: Promise<void> | null = null;

  return () => {
    stopping ??= stopGroup(child);

    return stopping;
  };
}

function startServer(options: ServedAppOptions): ChildProcess {
  return spawn(options.serve, {
    cwd: options.dir,
    shell: true,
    detached: POSIX,
    env: { ...process.env, PORT: String(options.port) },
    stdio: ['ignore', 2, 2],
  });
}

async function waitForAnswer(url: string, child: ChildProcess, timeoutMs: number): Promise<void> {
  const state = { exited: false, answered: false };

  function markExited(): void {
    state.exited = true;
  }

  // A server that cannot even start (no such directory) ends the wait like one that exits.
  child.on('exit', markExited);
  child.on('error', markExited);

  // Answered, or gone: either ends the wait.
  async function settled(): Promise<boolean> {
    state.answered = await answers(url);

    return state.answered || state.exited;
  }

  const done = await pollUntil(settled, Date.now() + timeoutMs, POLL_MS);

  if (state.answered) return;

  if (!done) throw new ServeError('capture_server_timeout', `${url} did not answer within ${timeoutMs / 1000} s`);

  throw new ServeError('capture_server_exited', `the server exited before answering on ${url}`);
}

// The stop follows every way the process can end: a signal (then re-raised, so the exit status is the signal's),
// and a last synchronous kill from `exit`, which is all that is left when something else calls process.exit().
function guardGroup(child: ChildProcess, stop: () => Promise<void>): () => void {
  let signalled: NodeJS.Signals | null = null;

  function onSignal(signal: NodeJS.Signals): void {
    signalled = signal;
    stop().then(reraise, reraise);
  }

  function reraise(): void {
    release();

    if (signalled) process.kill(process.pid, signalled);
  }

  function onExit(): void {
    sendToGroup(child, 'SIGKILL');
  }

  function release(): void {
    for (const signal of SIGNALS) process.removeListener(signal, onSignal);

    process.removeListener('exit', onExit);
  }

  for (const signal of SIGNALS) process.on(signal, onSignal);

  process.on('exit', onExit);

  return release;
}

export async function withServedApp<T>(options: ServedAppOptions, run: (url: string) => Promise<T>): Promise<T> {
  const url = `http://localhost:${options.port}`;

  if (await answers(url)) {
    throw new ServeError(
      'capture_port_busy',
      `${url} already answers: stop that server first, or a stale app would be recorded`
    );
  }

  if (options.build) await runBuild(options.build, options.dir);

  const child = startServer(options);
  const stop = groupStopper(child);
  const release = guardGroup(child, stop);

  try {
    await waitForAnswer(url, child, options.timeoutMs ?? 60_000);

    return await run(url);
  } finally {
    await stop();
    release();
  }
}
