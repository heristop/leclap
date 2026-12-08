import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { prBlock } from '../src/pr-block';
import { evidenceSkill, repositoryTraits, writeEvidenceStarter } from '../src/evidence-starter';

const SKILL = '.agents/skills/leclap-evidence/SKILL.md';
let tmp: string;
let emptyTmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'evidence-starter-'));
  emptyTmp = await fs.mkdtemp(path.join(os.tmpdir(), 'evidence-starter-empty-'));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
  await fs.rm(emptyTmp, { recursive: true, force: true });
});

describe('evidence starter', () => {
  it('writes the evidence skill and nothing else', async () => {
    expect((await writeEvidenceStarter(tmp)).written).toEqual([SKILL]);
    expect(await fs.readdir(tmp)).toEqual(['.agents']);
  });

  it('walks the six steps with the repository runner and host', () => {
    const skill = evidenceSkill({ runner: 'pnpm exec leclap', host: 'gitlab' });

    expect(skill).toMatch(/^---\nname: leclap-evidence\ndescription: .+\n---\n/);
    for (const step of ['Record', 'Write the content', 'Validate', 'Check the hold', 'Render', 'Attach']) {
      expect(skill).toContain(`## ${step}`);
    }
    expect(skill).toContain(
      'pnpm exec leclap render evidence --content pr/content.json --poster --qc --pr-block gitlab -o pr/out/evidence.mp4'
    );
    expect(skill).toContain('an FFmpeg with `libwebp`, for the poster and preview, must be on PATH');
    expect(skill).not.toContain('drawtext');
    expect(skill).not.toContain('attach-github.js');
    expect(skill).not.toMatch(/build\.py|wrap\.py|python/i);
    expect(skill.split('\n').length).toBeLessThanOrEqual(130);
  });

  it('records both sides with leclap capture and a flow file, for every host', () => {
    for (const host of ['github', 'gitlab', 'both'] as const) {
      const skill = evidenceSkill({ runner: 'npx leclap', host });

      expect(skill).toContain('leclap capture before');
      expect(skill).toContain('leclap capture after');
      expect(skill).toContain('--app ../base');
      expect(skill).toContain('--highlight');
      expect(skill).toContain('export default async');
      expect(skill).not.toContain('examples/evidence-ci');
      expect(skill).not.toContain('capture.sh');
      expect(skill).not.toContain('attach-gitlab.mjs');
    }
  });

  it('records commands that run: single-quoted --serve reading $PORT, --build, and a content skeleton', () => {
    for (const host of ['github', 'gitlab', 'both'] as const) {
      const skill = evidenceSkill({ runner: 'npx leclap', host });
      const captures = skill.split('\n').filter((line) => line.startsWith('npx leclap capture'));

      expect(captures).toHaveLength(2);
      for (const line of captures) {
        expect(line).toMatch(/--serve '[^']*\$PORT[^']*'/);
        expect(line).toContain('--build');
      }
      expect(skill).not.toMatch(/--serve "/);
      expect(skill).toContain('"sides": [{}, {}]');
      expect(skill).toContain('raw/<viewport>-<side>.webm');
      expect(skill).not.toContain('`--serve` builds');
    }
  });

  it('attaches with leclap attach, per host', () => {
    const skill = (host: 'github' | 'gitlab' | 'both') => evidenceSkill({ runner: 'npx leclap', host });

    expect(skill('github')).toContain('leclap attach github --script');
    expect(skill('both')).toContain('leclap attach github --script');
    expect(skill('github')).not.toContain('leclap attach gitlab');
    expect(skill('gitlab')).toContain('leclap attach gitlab');
    expect(skill('both')).toContain('leclap attach gitlab');
    expect(skill('gitlab')).not.toContain('leclap attach github');
  });

  it('installs @leclap/cli with the runner of the repository before running it', () => {
    const installs: [string, string][] = [
      ['pnpm exec leclap', 'pnpm add -D @leclap/cli @playwright/test && pnpm exec playwright install chromium'],
      ['yarn leclap', 'yarn add -D @leclap/cli @playwright/test && yarn playwright install chromium'],
      ['bunx leclap', 'bun add -D @leclap/cli @playwright/test && bunx playwright install chromium'],
      ['npx leclap', 'npm i -D @leclap/cli @playwright/test && npx playwright install chromium'],
    ];

    for (const [runner, install] of installs) {
      const skill = evidenceSkill({ runner, host: 'github' });

      expect(skill).toContain(install);
      expect(skill.indexOf(install)).toBeLessThan(skill.indexOf(`${runner} render`));
    }
  });

  it('names what the GitLab upload reads, locally and in CI, and asks for the bare URL', () => {
    const skill = evidenceSkill({ runner: 'npx leclap', host: 'gitlab' });

    for (const name of ['CI_API_V4_URL', 'CI_PROJECT_ID', 'GITLAB_TOKEN']) expect(skill).toContain(name);
    expect(skill).toContain('npx leclap attach gitlab --url pr/out/evidence.mp4');
    expect(skill).toContain('{{PREVIEW_URL}}');
    expect(skill).toContain('evidence.preview.webp');
  });

  it('fills the GitLab block with the uploaded paths when its attach commands run as written', async () => {
    const uploads: string[] = [];
    const server = http.createServer((request, response) => {
      const name = request.headers['private-token'] === 'secret' ? `f${uploads.length}` : '';
      uploads.push(`${request.method} ${request.url} ${name}`);
      request.resume();
      request.on('end', () => {
        const url = `/uploads/${name}/file`;
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ url, markdown: `![file](${url})` }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    const cli = fileURLToPath(new URL('../dist/index.js', import.meta.url));
    const bin = path.join(tmp, 'bin');
    await fs.mkdir(bin);
    await fs.writeFile(path.join(bin, 'npx'), `#!/bin/sh\nshift\nexec node ${cli} "$@"\n`, { mode: 0o755 });
    await fs.mkdir(path.join(tmp, 'pr/out'), { recursive: true });
    await fs.writeFile(path.join(tmp, 'pr/out/evidence.mp4'), 'video');
    await fs.writeFile(path.join(tmp, 'pr/out/evidence.preview.webp'), 'preview');
    await fs.writeFile(
      path.join(tmp, 'pr/out/evidence.pr.md'),
      prBlock({ host: 'gitlab', ticket: 'SHOP-1', viewports: ['desktop'], preview: true })
    );
    const skill = evidenceSkill({ runner: 'npx leclap', host: 'gitlab' });
    const attach = skill.slice(skill.indexOf('## Attach'));
    const script = /```bash\n([\s\S]*?)```/.exec(attach)?.[1] ?? '';
    const env = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      CI_API_V4_URL: `http://127.0.0.1:${port}/api/v4`,
      CI_PROJECT_ID: 'group/app',
      GITLAB_TOKEN: 'secret',
    };

    try {
      await promisify(execFile)('bash', ['-euc', script], { cwd: tmp, env });
    } finally {
      server.close();
    }
    const block = await fs.readFile(path.join(tmp, 'pr/out/evidence.pr.md'), 'utf8');

    expect(uploads).toEqual([
      'POST /api/v4/projects/group%2Fapp/uploads f0',
      'POST /api/v4/projects/group%2Fapp/uploads f1',
    ]);
    expect(block).toContain('![Evidence video: SHOP-1](/uploads/f0/file)');
    expect(block).toContain('![Before and after, looping](/uploads/f1/file)');
    expect(block).not.toMatch(/\{\{|\]\(!\[/);
  }, 30_000);

  it('keeps the inline video mandatory and never suggests a gif', () => {
    const skill = evidenceSkill({ runner: 'npx leclap', host: 'github' });

    expect(skill).toMatch(/inline video is mandatory/i);
    expect(skill).toContain('--preview');
    expect(skill).toContain('--max-size');
    expect(skill).not.toMatch(/\.gif/i);
    expect(skill).not.toContain('attach-gitlab.mjs');
  });

  it('picks the runner from the lockfile and the host from the CI files', async () => {
    await fs.writeFile(path.join(tmp, 'pnpm-lock.yaml'), '');
    await fs.writeFile(path.join(tmp, '.gitlab-ci.yml'), '');

    expect(await repositoryTraits(tmp)).toEqual({ runner: 'pnpm exec leclap', host: 'gitlab' });
    expect(await repositoryTraits(emptyTmp)).toEqual({ runner: 'npx leclap', host: 'both' });
  });

  it('maps the other lockfiles and a github folder', async () => {
    await fs.writeFile(path.join(tmp, 'yarn.lock'), '');
    await fs.mkdir(path.join(tmp, '.github'));

    expect(await repositoryTraits(tmp)).toEqual({ runner: 'yarn leclap', host: 'github' });

    await fs.rm(path.join(tmp, 'yarn.lock'));
    await fs.writeFile(path.join(tmp, 'bun.lockb'), '');
    await fs.writeFile(path.join(tmp, '.gitlab-ci.yml'), '');

    expect(await repositoryTraits(tmp)).toEqual({ runner: 'bunx leclap', host: 'both' });
  });

  it('never overwrites the skill', async () => {
    const file = path.join(tmp, SKILL);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, 'mine');

    expect((await writeEvidenceStarter(tmp)).skipped).toEqual([SKILL]);
    expect(await fs.readFile(file, 'utf8')).toBe('mine');
  });
});
