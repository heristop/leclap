import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { attachGitlabReport } from '../src/commands/attach';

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
