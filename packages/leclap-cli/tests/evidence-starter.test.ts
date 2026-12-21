import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { prBlock } from '../src/pr-block';
import {
  evidenceSkill,
  PLAYWRIGHT_CORE_VERSION,
  repositoryTraits,
  writeEvidenceStarter,
} from '../src/evidence-starter';

const here = path.dirname(fileURLToPath(import.meta.url));
const SKILL = '.agents/skills/leclap-evidence/SKILL.md';
// Any version: the starter pins whatever version it is given; the CLI passes its own.
const VERSION = '1.2.3';
const CLI = `npx -y @leclap/cli@${VERSION}`;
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

  it('walks the six steps with the pinned CLI and the repository host', () => {
    const skill = evidenceSkill({ version: VERSION, playwright: true, host: 'gitlab' });

    expect(skill).toMatch(/^---\nname: leclap-evidence\ndescription: .+\n---\n/);
    for (const step of ['Record', 'Write the content', 'Validate', 'Check the hold', 'Render', 'Attach']) {
      expect(skill).toContain(`## ${step}`);
    }
    expect(skill).toContain(
      `${CLI} render evidence --content pr/content.json --poster --qc --pr-block gitlab -o pr/out/evidence.mp4`
    );
    expect(skill).toContain('an FFmpeg with `libwebp`, for the poster and preview, must be on PATH');
    expect(skill).not.toContain('drawtext');
    expect(skill).not.toContain('attach-github.js');
    expect(skill).not.toMatch(/build\.py|wrap\.py|python/i);
    expect(skill.split('\n').length).toBeLessThanOrEqual(130);
  });

  it('leaves the structure to the author: an optional synthesis and sections, never always', () => {
    const skill = evidenceSkill({ version: VERSION, playwright: true, host: 'github' });

    expect(skill).toContain('`synthesis`');
    expect(skill).toContain('`sections`');
    expect(skill).toMatch(/only when a recap helps/);
    expect(skill).not.toMatch(/\balways\b/i);
  });

  it('records both sides with leclap capture and a flow file, for every host', () => {
    for (const host of ['github', 'gitlab', 'both'] as const) {
      const skill = evidenceSkill({ version: VERSION, playwright: true, host });

      expect(skill).toContain(`${CLI} capture before`);
      expect(skill).toContain(`${CLI} capture after`);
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
      const skill = evidenceSkill({ version: VERSION, playwright: true, host });
      const captures = skill.split('\n').filter((line) => line.startsWith(`${CLI} capture`));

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
    const skill = (host: 'github' | 'gitlab' | 'both') => evidenceSkill({ version: VERSION, playwright: true, host });

    expect(skill('github')).toContain(`${CLI} attach github --script`);
    expect(skill('both')).toContain(`${CLI} attach github --script`);
    expect(skill('github')).not.toContain('attach gitlab');
    expect(skill('gitlab')).toContain(`${CLI} attach gitlab`);
    expect(skill('both')).toContain(`${CLI} attach gitlab`);
    expect(skill('gitlab')).not.toContain('attach github');
  });

  it('runs the CLI zero-install, pinned to its own version, and never adds it to the project', () => {
    const skill = evidenceSkill({ version: VERSION, playwright: true, host: 'github' });

    expect(skill).toContain(`${CLI} render evidence`);
    expect(skill).toContain(`${CLI} validate evidence`);
    expect(skill).not.toMatch(/add -D|i -D|npm install|devDependenc/);
    expect(skill).not.toMatch(/(pnpm exec|yarn|bunx|npx) leclap /);
    expect(skill).toContain(`https://unpkg.com/@leclap/cli@${VERSION}/schemas/evidence.content.schema.json`);
    expect(skill).not.toContain('node_modules/@leclap/cli');
  });

  it("captures with the project's own Playwright when it has one, else brings playwright-core along", () => {
    const own = evidenceSkill({ version: VERSION, playwright: true, host: 'github' });
    const none = evidenceSkill({ version: VERSION, playwright: false, host: 'github' });

    expect(own).toContain('npx playwright install chromium');
    expect(own).toContain(`${CLI} capture before`);
    expect(none).toContain('npx -y playwright-core install chromium');
    expect(none).toContain(`npx -y -p @leclap/cli@${VERSION} -p playwright-core leclap capture before`);
    expect(none.indexOf('install chromium')).toBeLessThan(none.indexOf('capture before'));
  });

  it('falls back to the latest CLI when its version is unknown', () => {
    expect(evidenceSkill({ playwright: true, host: 'github' })).toContain('npx -y @leclap/cli@latest render evidence');
  });

  it('names what the GitLab upload reads, locally and in CI, and asks for the bare URL', () => {
    const skill = evidenceSkill({ version: VERSION, playwright: true, host: 'gitlab' });

    for (const name of ['CI_API_V4_URL', 'CI_PROJECT_ID', 'GITLAB_TOKEN']) expect(skill).toContain(name);
    expect(skill).toContain(`${CLI} attach gitlab --url pr/out/evidence.mp4`);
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
    await fs.writeFile(path.join(bin, 'npx'), `#!/bin/sh\nshift 2\nexec node ${cli} "$@"\n`, { mode: 0o755 });
    await fs.mkdir(path.join(tmp, 'pr/out'), { recursive: true });
    await fs.writeFile(path.join(tmp, 'pr/out/evidence.mp4'), 'video');
    await fs.writeFile(path.join(tmp, 'pr/out/evidence.preview.webp'), 'preview');
    await fs.writeFile(
      path.join(tmp, 'pr/out/evidence.pr.md'),
      prBlock({ host: 'gitlab', ticket: 'SHOP-1', viewports: ['desktop'], preview: true })
    );
    const skill = evidenceSkill({ version: VERSION, playwright: true, host: 'gitlab' });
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
    const skill = evidenceSkill({ version: VERSION, playwright: true, host: 'github' });

    expect(skill).toMatch(/inline video is mandatory/i);
    expect(skill).toContain('--preview');
    expect(skill).toContain('--max-size');
    expect(skill).not.toMatch(/\.gif/i);
    expect(skill).not.toContain('attach-gitlab.mjs');
  });

  it('reads the host from the CI files and Playwright from package.json', async () => {
    await fs.writeFile(path.join(tmp, '.gitlab-ci.yml'), '');
    await fs.writeFile(
      path.join(tmp, 'package.json'),
      JSON.stringify({ devDependencies: { '@playwright/test': '^1' } })
    );

    expect(await repositoryTraits(tmp, VERSION)).toEqual({ version: VERSION, playwright: true, host: 'gitlab' });
    expect(await repositoryTraits(emptyTmp, VERSION)).toEqual({ version: VERSION, playwright: false, host: 'both' });
  });

  it('counts playwright and playwright-core, in dependencies too, and survives a broken package.json', async () => {
    await fs.mkdir(path.join(tmp, '.github'));

    for (const deps of [{ dependencies: { playwright: '^1' } }, { devDependencies: { 'playwright-core': '^1' } }]) {
      await fs.writeFile(path.join(tmp, 'package.json'), JSON.stringify(deps));
      expect(await repositoryTraits(tmp)).toEqual({ version: undefined, playwright: true, host: 'github' });
    }

    await fs.writeFile(path.join(tmp, 'package.json'), '{ not json');
    expect(await repositoryTraits(tmp)).toEqual({ version: undefined, playwright: false, host: 'github' });
  });

  it('writes a skill with the version it is given', async () => {
    await writeEvidenceStarter(tmp, VERSION);

    expect(await fs.readFile(path.join(tmp, SKILL), 'utf8')).toContain(`${CLI} render`);
  });

  it('never overwrites the skill', async () => {
    const file = path.join(tmp, SKILL);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, 'mine');

    expect((await writeEvidenceStarter(tmp)).skipped).toEqual([SKILL]);
    expect(await fs.readFile(file, 'utf8')).toBe('mine');
  });
});

describe('evidence starter: template, skills folder and example', () => {
  const traits = { version: VERSION, playwright: true, host: 'github' } as const;

  it.each(['evidence', 'evidence-dark', 'evidence-house'] as const)(
    'names %s in every render, validate and snapshot command',
    (template) => {
      const skill = evidenceSkill({ ...traits, template });

      expect(skill).toContain(`${CLI} render ${template} --content pr/content.json`);
      expect(skill).toContain(`${CLI} validate ${template} --content pr/content.json`);
      expect(skill).toContain(`${CLI} snapshot ${template} --content pr/content.json --per-section`);
      for (const other of ['evidence', 'evidence-dark', 'evidence-house'].filter((name) => name !== template)) {
        expect(skill).not.toMatch(new RegExp(`(render|validate|snapshot) ${other} `));
      }
    }
  );

  it('defaults to the evidence template', () => {
    expect(evidenceSkill(traits)).toContain(`${CLI} render evidence --content`);
  });

  it('says to copy the content example only when the example is written', () => {
    const without = evidenceSkill(traits);
    const withExample = evidenceSkill({ ...traits, example: true });

    expect(without).not.toContain('content.example.json');
    expect(withExample).toContain('cp evidence/content.example.json pr/content.json');
    expect(withExample).toContain('evidence/flow.mjs');
    expect(withExample.split('\n').length).toBeLessThanOrEqual(130);
  });

  it('writes the skill into the chosen skills folder', async () => {
    const result = await writeEvidenceStarter(tmp, VERSION, { skillsDir: '.claude/skills' });

    expect(result.written).toEqual(['.claude/skills/leclap-evidence/SKILL.md']);
    expect(await fs.readdir(path.join(tmp, '.claude/skills/leclap-evidence'))).toEqual(['SKILL.md']);
    expect(await fs.readdir(tmp)).toEqual(['.claude']);
  });

  it('writes the skill with the chosen template', async () => {
    await writeEvidenceStarter(tmp, VERSION, { template: 'evidence-dark' });

    expect(await fs.readFile(path.join(tmp, SKILL), 'utf8')).toContain(`${CLI} render evidence-dark --content`);
  });

  it('writes the example files next to the skill folder, at the repository root', async () => {
    const result = await writeEvidenceStarter(tmp, VERSION, { example: true });

    expect(result.written.sort()).toEqual(
      [SKILL, 'evidence/content.example.json', 'evidence/flow.mjs', 'leclap.config.json'].sort()
    );
    expect(await fs.readFile(path.join(tmp, SKILL), 'utf8')).toContain('cp evidence/content.example.json');
  });

  it('keeps every example file that exists and lists it as skipped', async () => {
    await fs.mkdir(path.join(tmp, 'evidence'));
    await fs.writeFile(path.join(tmp, 'leclap.config.json'), '{"mine":true}');
    await fs.writeFile(path.join(tmp, 'evidence/flow.mjs'), 'mine');

    const result = await writeEvidenceStarter(tmp, VERSION, { example: true });

    expect(result.skipped.sort()).toEqual(['evidence/flow.mjs', 'leclap.config.json']);
    expect(result.written.sort()).toEqual([SKILL, 'evidence/content.example.json'].sort());
    expect(await fs.readFile(path.join(tmp, 'leclap.config.json'), 'utf8')).toBe('{"mine":true}');
    expect(await fs.readFile(path.join(tmp, 'evidence/flow.mjs'), 'utf8')).toBe('mine');
  });
});

describe('evidence starter with @leclap/cli as a project dependency', () => {
  const manifest = (extra: Record<string, unknown> = {}) =>
    `${JSON.stringify({ name: 'app', scripts: { build: 'x' }, ...extra }, null, 4)}\n`;
  const read = (file: string) => fs.readFile(path.join(tmp, file), 'utf8');

  it('names no version and no unpkg URL anywhere in the skill', () => {
    const skill = evidenceSkill({ version: VERSION, playwright: false, host: 'github', saved: true, example: true });

    expect(skill).not.toMatch(/@leclap\/cli@(?!latest)|unpkg|npx -y|-p playwright-core|1\.2\.3/);
    expect(skill).toContain('npx --no leclap capture before');
    expect(skill).toContain('npx --no leclap render evidence --content');
    expect(skill).toContain('npx --no leclap attach github --script');
    expect(skill).toContain('"$schema": "../node_modules/@leclap/cli/schemas/evidence.content.schema.json"');
    expect(skill).toContain('`playwright-core` is a devDependency too');
    expect(skill).toContain('`npx --no playwright-core install chromium`');
    expect(skill).toMatch(/version lives in `package\.json`, where a dependency bot bumps it/);
    expect(skill).toContain('`--no` runs only what the project installed and never downloads a package of that name');
    expect(skill).not.toMatch(/npx (?!--no |vite )/);
  });

  it.each([
    ['pnpm', 'pnpm add -D -E @leclap/cli@latest'],
    ['npm', 'npm install -D -E @leclap/cli@latest'],
    ['yarn', 'yarn add -D -E @leclap/cli@latest'],
    ['bun', 'bun add -d --exact @leclap/cli@latest'],
  ] as const)('opens with an update step for %s that keeps an exact version', (packageManager, command) => {
    const skill = evidenceSkill({ version: VERSION, playwright: false, host: 'github', saved: true, packageManager });

    expect(skill).toContain(`## Update LeClap\n\nTake the latest LeClap CLI before recording.`);
    expect(skill).toContain(`\`\`\`bash\n${command}\n\`\`\``);
    expect(skill.indexOf('## Update LeClap')).toBeLessThan(skill.indexOf('## Record'));
  });

  it('updates with pnpm when the package manager is unknown', () => {
    expect(evidenceSkill({ version: VERSION, playwright: true, host: 'github', saved: true })).toContain(
      'pnpm add -D -E @leclap/cli@latest'
    );
  });

  it('tells the zero-install skill to read the latest version and keep the commands pinned', () => {
    const skill = evidenceSkill({ version: VERSION, playwright: false, host: 'github' });

    expect(skill.indexOf('## Update LeClap')).toBeLessThan(skill.indexOf('## Record'));
    expect(skill).toContain('npm view @leclap/cli version');
    expect(skill).toContain(
      `When it differs from \`${VERSION}\`, use it in place of \`${VERSION}\` in every command below.`
    );
    expect(skill).toContain('Keep the number in the\ncommands, never `@latest`');
    expect(skill).not.toContain('pnpm add');
  });

  it('says the project Playwright is used when it has one', () => {
    const skill = evidenceSkill({ version: VERSION, playwright: true, host: 'github', saved: true });

    expect(skill).toContain('Capture uses the Playwright of the project.');
    expect(skill).toContain('`npx --no playwright install chromium`');
    expect(skill).not.toContain('is a devDependency too');
  });

  it("keeps today's pinned zero-install commands when not saved", () => {
    const skill = evidenceSkill({ version: VERSION, playwright: false, host: 'github' });

    expect(skill).toContain(`${CLI} render evidence`);
    expect(skill).toContain(`npx -y -p @leclap/cli@${VERSION} -p playwright-core leclap capture`);
    expect(skill).toContain(`unpkg.com/@leclap/cli@${VERSION}/schemas/evidence.content.schema.json`);
  });

  it('adds the CLI at the exact version and playwright-core, keeping the file format', async () => {
    await fs.writeFile(path.join(tmp, 'package.json'), manifest());

    const result = await writeEvidenceStarter(tmp, VERSION, { saveDev: true, example: true });

    expect(result.dependencies).toEqual({ added: ['@leclap/cli', 'playwright-core'], kept: [] });
    expect(await read('package.json')).toBe(
      manifest({ devDependencies: { '@leclap/cli': VERSION, 'playwright-core': PLAYWRIGHT_CORE_VERSION } })
    );
    expect(await read(SKILL)).toContain('npx --no leclap render');
    expect(JSON.parse(await read('leclap.config.json')).$schema).toMatch(/^\.\/node_modules\//);
  });

  it('does not add playwright-core when the project has Playwright, and keeps an existing entry', async () => {
    const text = manifest({ devDependencies: { '@leclap/cli': '^0.9.0', '@playwright/test': '1.50.0' } });

    await fs.writeFile(path.join(tmp, 'package.json'), text);

    const result = await writeEvidenceStarter(tmp, VERSION, { saveDev: true });

    expect(result.dependencies).toEqual({ added: [], kept: ['@leclap/cli'] });
    expect(await read('package.json')).toBe(text);
    expect(await read(SKILL)).toContain('npx --no leclap render');
  });

  it('keeps a playwright-core entry the project already has', async () => {
    await fs.writeFile(path.join(tmp, 'package.json'), manifest({ dependencies: { 'playwright-core': '1.60.0' } }));

    const result = await writeEvidenceStarter(tmp, VERSION, { saveDev: true });

    expect(result.dependencies).toEqual({ added: ['@leclap/cli'], kept: [] });
    expect(JSON.parse(await read('package.json')).devDependencies).toEqual({ '@leclap/cli': VERSION });
  });

  it('writes no dependency and pins the commands without saveDev', async () => {
    const text = manifest();

    await fs.writeFile(path.join(tmp, 'package.json'), text);

    const result = await writeEvidenceStarter(tmp, VERSION, { saveDev: false, example: true });

    expect(result.dependencies).toBeUndefined();
    expect(await read('package.json')).toBe(text);
    expect(await read(SKILL)).toContain(`${CLI} render`);
    expect(JSON.parse(await read('leclap.config.json')).$schema).toContain('unpkg.com');
  });

  it('writes nothing when the package.json cannot be parsed', async () => {
    await fs.writeFile(path.join(tmp, 'package.json'), '{ nope');

    await expect(writeEvidenceStarter(tmp, VERSION, { saveDev: true })).rejects.toThrow(/package\.json/);
    expect(await fs.readdir(tmp)).toEqual(['package.json']);
  });

  it('keeps the zero-install commands when the CLI version is unknown', async () => {
    await fs.writeFile(path.join(tmp, 'package.json'), manifest());

    const result = await writeEvidenceStarter(tmp, undefined, { saveDev: true });

    expect(result.dependencies).toBeUndefined();
    expect(await read(SKILL)).toContain('npx -y @leclap/cli@latest');
  });

  it('pins the playwright-core version of the engine that runs capture, inside its peer range', async () => {
    const engine = JSON.parse(
      await fs.readFile(path.resolve(here, '../../ffmpeg-video-composer/package.json'), 'utf8')
    ) as { devDependencies: Record<string, string>; peerDependencies: Record<string, string> };

    expect(PLAYWRIGHT_CORE_VERSION).toBe(engine.devDependencies['playwright-core']);
    expect(Number(PLAYWRIGHT_CORE_VERSION.split('.')[1])).toBeGreaterThanOrEqual(49);
    expect(engine.peerDependencies['playwright-core']).toBe('>=1.49');
  });
});
