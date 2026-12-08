import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'served-app');
const SERVE = `node ${JSON.stringify(path.join(FIXTURES, 'server.mjs'))}`;

interface Outcome {
  lines: Record<string, unknown>[];
  code: number | null;
  signal: NodeJS.Signals | null;
}

interface Pids {
  server: number;
  grandchild: number;
}

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

async function freePort(): Promise<number> {
  const probe = net.createServer();

  await new Promise<void>((resolve) => probe.listen(0, 'localhost', resolve));

  const { port } = probe.address() as net.AddressInfo;

  await new Promise((resolve) => probe.close(resolve));

  return port;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
}

async function until(check: () => boolean | Promise<boolean>, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;

    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  throw new Error(`timed out waiting for ${what}`);
}

// The runner is the process under test: it is signalled, the vitest worker never is.
function startRunner(scenario: Record<string, unknown>) {
  const child = spawn(process.execPath, [path.join(FIXTURES, 'runner.mjs'), JSON.stringify(scenario)], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const lines: Record<string, unknown>[] = [];
  let buffer = '';

  cleanups.push(() => child.kill('SIGKILL'));
  child.stdout.on('data', (chunk) => {
    buffer += chunk;

    const parts = buffer.split('\n');

    buffer = parts.pop() ?? '';
    lines.push(...parts.filter(Boolean).map((part) => JSON.parse(part)));
  });

  const finished = new Promise<Outcome>((resolve) => {
    child.on('close', (code, signal) => resolve({ lines, code, signal }));
  });

  return { child, lines, finished };
}

async function scenario(extra: Record<string, unknown> = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'served-app-'));
  const port = await freePort();

  return { dir, port, pidFile: path.join(dir, 'pids.json'), base: { dir, port, serve: SERVE, ...extra } };
}

async function pidsOf(file: string): Promise<Pids> {
  await until(async () => (await readFile(file, 'utf8').catch(() => '')) !== '', 'the server to write its pids');

  return JSON.parse(await readFile(file, 'utf8'));
}

async function expectGone(pids: Pids): Promise<void> {
  await until(() => !alive(pids.server) && !alive(pids.grandchild), 'the server group to stop');
}

describe('withServedApp', () => {
  it('refuses a port that already answers', async () => {
    const busy = http.createServer((_request, response) => response.end('stale'));

    await new Promise<void>((resolve) => busy.listen(0, 'localhost', resolve));
    cleanups.push(() => busy.close());

    const port = (busy.address() as net.AddressInfo).port;
    const { lines } = await startRunner({ dir: os.tmpdir(), port, serve: SERVE }).finished;

    expect(lines[0]).toMatchObject({ error: 'capture_port_busy' });
    expect(String(lines[0].message)).toContain(`http://localhost:${port} already answers`);
  });

  it('reports a serve command that exits at once', async () => {
    const { base } = await scenario({ serve: 'exit 3' });
    const { lines } = await startRunner(base).finished;

    expect(lines[0]).toMatchObject({ error: 'capture_server_exited' });
  });

  it('names the signal that killed the build', async () => {
    const { base } = await scenario({ build: 'kill -TERM $$' });
    const { lines } = await startRunner(base).finished;

    expect(lines[0]).toMatchObject({ error: 'capture_build_failed' });
    expect(String(lines[0].message)).toContain('signal SIGTERM');
  });

  it('times out on a serve that never answers', async () => {
    const { base } = await scenario({ serve: 'sleep 30', timeoutMs: 1000 });
    const { lines } = await startRunner(base).finished;

    expect(lines[0]).toMatchObject({ error: 'capture_server_timeout' });
    expect(String(lines[0].message)).toContain('did not answer within 1 s');
  });

  it('hands run the url, then stops the server and its child', async () => {
    const { base, pidFile, port } = await scenario();
    const { lines, code } = await startRunner({ ...base, env: { PIDS_FILE: pidFile } }).finished;

    expect(lines).toEqual([{ url: `http://localhost:${port}` }, { done: true }]);
    expect(code).toBe(0);
    await expectGone(await pidsOf(pidFile));
  });

  it('stops the group when run rejects', async () => {
    const { base, pidFile } = await scenario({ mode: 'reject' });
    const { lines, code } = await startRunner({ ...base, env: { PIDS_FILE: pidFile } }).finished;

    expect(lines.at(-1)).toMatchObject({ error: 'other', message: 'run failed' });
    expect(code).toBe(1);
    await expectGone(await pidsOf(pidFile));
  });

  it('stops the server group on SIGINT', async () => {
    const { base, pidFile, port } = await scenario({ mode: 'hang' });
    const runner = startRunner({ ...base, env: { PIDS_FILE: pidFile } });

    await until(() => runner.lines.some((line) => line.ready === true), 'run to start');

    const pids = await pidsOf(pidFile);

    runner.child.kill('SIGINT');

    const { signal } = await runner.finished;

    expect(signal).toBe('SIGINT');
    await expectGone(pids);
    await expect(fetch(`http://localhost:${port}`)).rejects.toThrow();
  });
});
