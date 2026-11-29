import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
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
    expect(skill).toContain('attach-gitlab.mjs');
    expect(skill).not.toContain('attach-github.js');
    expect(skill).not.toMatch(/build\.py|wrap\.py|python/i);
    expect(skill.split('\n').length).toBeLessThanOrEqual(120);
  });

  it('writes both attach paths and the github block for both hosts', () => {
    const skill = evidenceSkill({ runner: 'npx leclap', host: 'both' });

    expect(skill).toContain('--pr-block github');
    expect(skill).toContain('attach-github.js');
    expect(skill).toContain('attach-gitlab.mjs');
    expect(skill).toContain('`gitlab`');
  });

  it('copies every recipe file the skill later runs, per host', () => {
    const files = (host: 'github' | 'gitlab' | 'both') => evidenceSkill({ runner: 'npx leclap', host });
    const gitlabOnly = ['attach-gitlab.mjs', 'attach-gitlab.d.mts'];

    for (const file of [
      'capture.spec.ts',
      'capture.sh',
      'capture-rects.mjs',
      'capture-rects.d.mts',
      'playwright.config.ts',
    ]) {
      expect(files('github')).toContain(`\`${file}\``);
    }
    for (const file of gitlabOnly) {
      expect(files('github')).not.toContain(file);
      expect(files('gitlab')).toContain(`\`${file}\``);
      expect(files('both')).toContain(`\`${file}\``);
    }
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
