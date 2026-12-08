import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { attachGitlabReport, attachGithubScript } from '../src/commands/attach';
import { subCommands } from '../src/commands/sub-commands';
import { KNOWN_COMMANDS } from '../src/args';

const TOKEN = 'glpat-secret-value';
const ENV = { CI_API_V4_URL: 'https://gl.test/api/v4', CI_PROJECT_ID: '7', GITLAB_TOKEN: TOKEN };

async function evidenceFile(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'attach-command-'));
  const file = path.join(dir, 'evidence.mp4');

  await writeFile(file, 'video-bytes');

  return file;
}

const okFetch = () =>
  vi.fn(
    async () =>
      new Response(JSON.stringify({ url: '/uploads/a/e.mp4', markdown: '![e](/uploads/a/e.mp4)' }), { status: 201 })
  );

describe('leclap attach gitlab', () => {
  it('fails naming every missing variable', async () => {
    const report = await attachGitlabReport({ file: await evidenceFile() }, {});

    expect(report.ok).toBe(false);
    expect(report.stderr.join('\n')).toContain('CI_API_V4_URL');
    expect(report.stderr.join('\n')).toContain('CI_PROJECT_ID');
    expect(report.stderr.join('\n')).toContain('GITLAB_TOKEN');
  });

  it('prints the Markdown', async () => {
    const report = await attachGitlabReport({ file: await evidenceFile() }, ENV, okFetch());

    expect(report).toEqual({ ok: true, stdout: '![e](/uploads/a/e.mp4)\n', stderr: [] });
  });

  it('prints the URL with --url', async () => {
    const report = await attachGitlabReport({ file: await evidenceFile(), url: true }, ENV, okFetch());

    expect(report.stdout).toBe('/uploads/a/e.mp4\n');
  });

  it('prefers --api and --project over the environment', async () => {
    const fetch = okFetch();

    await attachGitlabReport({ file: await evidenceFile(), api: 'https://other/api/v4', project: 'g/p' }, ENV, fetch);

    expect((fetch.mock.calls[0] as unknown as [string])[0]).toBe('https://other/api/v4/projects/g%2Fp/uploads');
  });

  it('never leaks the token, on success or failure', async () => {
    const file = await evidenceFile();
    const refused = vi.fn(async () => new Response('{}', { status: 401 }));
    const reports = [
      await attachGitlabReport({ file }, ENV, okFetch()),
      await attachGitlabReport({ file }, ENV, refused),
      await attachGitlabReport({ file: `${file}.missing` }, ENV, okFetch()),
    ];

    expect(reports[1].ok).toBe(false);
    expect(reports[1].stderr.join('\n')).toContain('401');
    expect(reports[2].ok).toBe(false);

    for (const report of reports) expect(JSON.stringify(report)).not.toContain(TOKEN);
  });
});

it('redacts the token from a rejected fetch error', async () => {
  const boom = vi.fn(async () => {
    throw new Error(`socket hang up for ${TOKEN}`);
  });
  const report = await attachGitlabReport({ file: await evidenceFile() }, ENV, boom);

  expect(report.ok).toBe(false);
  expect(report.stderr.join('\n')).toContain('socket hang up');
  expect(JSON.stringify(report)).not.toContain(TOKEN);
});

it('rejects a GitLab response whose url is not a string', async () => {
  const odd = vi.fn(async () => new Response(JSON.stringify({ markdown: 'x' }), { status: 201 }));
  const report = await attachGitlabReport({ file: await evidenceFile() }, ENV, odd);

  expect(report.ok).toBe(false);
  expect(report.stderr.join('\n')).toContain('url');
});

describe('leclap attach github', () => {
  it('--script prints the shipped script', async () => {
    const asset = readFileSync(fileURLToPath(new URL('../assets/attach-github.js', import.meta.url)), 'utf8');

    expect(await attachGithubScript()).toBe(asset);
  });
});

describe('subcommand registry', () => {
  it('matches KNOWN_COMMANDS', () => {
    expect(new Set(Object.keys(subCommands))).toEqual(new Set(KNOWN_COMMANDS));
  });
});
