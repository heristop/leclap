import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Ajv2020 from 'ajv/dist/2020.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evidenceExampleFiles } from '../src/evidence-example';
import { validate } from '../src/commands/validate';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCHEMAS = path.resolve(here, '../../leclap-creative-kit/src/templates/evidence');
const VERSION = '1.2.3';

// The captures here are header-only stubs, as in validate-evidence.test.ts.
vi.mock('../src/capture-probe', () => ({
  engineCaptureProbe: async (file: string) =>
    file.includes('mobile') ? { width: 390, height: 844 } : { width: 1280, height: 800 },
}));

async function schema(name: 'config' | 'content'): Promise<object> {
  return JSON.parse(await fs.readFile(path.join(SCHEMAS, `evidence.${name}.schema.json`), 'utf8')) as object;
}

function parse(files: Record<string, string>, name: string): Record<string, unknown> {
  return JSON.parse(files[name]) as Record<string, unknown>;
}

describe('evidence example files', () => {
  const files = evidenceExampleFiles(VERSION);

  it('holds the config, the content skeleton and the flow', () => {
    expect(Object.keys(files).sort()).toEqual([
      'evidence/content.example.json',
      'evidence/flow.mjs',
      'leclap.config.json',
    ]);
  });

  it('pins both $schema URLs to the CLI version, and to latest when it is unknown', () => {
    expect(parse(files, 'leclap.config.json').$schema).toBe(
      `https://unpkg.com/@leclap/cli@${VERSION}/schemas/evidence.config.schema.json`
    );
    expect(parse(files, 'evidence/content.example.json').$schema).toBe(
      `https://unpkg.com/@leclap/cli@${VERSION}/schemas/evidence.content.schema.json`
    );
    expect(parse(evidenceExampleFiles(), 'leclap.config.json').$schema).toContain('@leclap/cli@latest/');
  });

  it('configures desktop and mobile viewports and the side badges, with nothing to supply', () => {
    const config = parse(files, 'leclap.config.json');

    expect(config.viewports).toEqual([
      { name: 'desktop', width: 1280, height: 800 },
      { name: 'mobile', width: 390, height: 844 },
    ]);
    expect(config.evidence).toMatchObject({ sides: { before: { badge: 'BEFORE' }, after: { badge: 'AFTER' } } });
    expect(files['leclap.config.json']).not.toMatch(/fonts|brand|logo|icon|\.png|\.ttf/);
  });

  it('has one item per viewport, two sides each, with a title and a description and no highlight', () => {
    const content = parse(files, 'evidence/content.example.json') as {
      viewports: { name: string; sides: { capture: string; pane: { title: string; desc: string } }[] }[];
    };

    expect(content).toMatchObject({ ticket: expect.any(String), summary: expect.any(String) });
    expect(content).toHaveProperty('intro');
    expect(content).toHaveProperty('outro');
    expect(content.viewports.map((viewport) => viewport.name)).toEqual(['desktop', 'mobile']);
    for (const viewport of content.viewports) {
      expect(viewport.sides.map((side) => side.capture)).toEqual([
        `raw/${viewport.name}-before.webm`,
        `raw/${viewport.name}-after.webm`,
      ]);
      for (const side of viewport.sides) expect(side.pane.title && side.pane.desc).toBeTruthy();
    }
    expect(files['evidence/content.example.json']).not.toContain('highlight');
  });

  it('has a commented Playwright flow with a default export', () => {
    expect(files['evidence/flow.mjs']).toMatch(/^\/\//);
    expect(files['evidence/flow.mjs']).toContain('export default async function flow({ page, cursor })');
  });

  it.each(['config', 'content'] as const)('passes the published %s JSON Schema', async (name) => {
    const ajv = new Ajv2020({ strict: false });
    const file = name === 'config' ? 'leclap.config.json' : 'evidence/content.example.json';
    const check = ajv.compile(await schema(name));

    check(parse(files, file));

    expect(check.errors ?? []).toEqual([]);
  });

  describe('leclap validate evidence', () => {
    let tmp: string;
    let out: string[];
    let previousCwd: string;
    let previousExitCode: typeof process.exitCode;

    beforeEach(async () => {
      tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'evidence-example-'));
      previousCwd = process.cwd();
      previousExitCode = process.exitCode;
      process.exitCode = undefined;
      out = [];
      vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
        out.push(String(chunk));

        return true;
      });
    });

    afterEach(async () => {
      vi.restoreAllMocks();
      process.chdir(previousCwd);
      process.exitCode = previousExitCode;
      await fs.rm(tmp, { recursive: true, force: true });
    });

    it('accepts the example once copied to pr/content.json beside its captures', async () => {
      await fs.mkdir(path.join(tmp, 'pr/raw'), { recursive: true });
      for (const [name, contents] of Object.entries(files)) {
        await fs.mkdir(path.dirname(path.join(tmp, name)), { recursive: true });
        await fs.writeFile(path.join(tmp, name), contents);
      }
      await fs.copyFile(path.join(tmp, 'evidence/content.example.json'), path.join(tmp, 'pr/content.json'));
      // A webm header: the CLI checks that a capture is a video by its first bytes before binding it.
      const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
      for (const viewport of ['desktop', 'mobile']) {
        for (const side of ['before', 'after']) {
          await fs.writeFile(path.join(tmp, `pr/raw/${viewport}-${side}.webm`), webm);
        }
      }
      process.chdir(tmp);

      await validate.run?.({
        args: { template: 'evidence', json: true, content: 'pr/content.json' },
        rawArgs: [],
      } as never);
      const result = JSON.parse(out.join('')) as {
        success: boolean;
        errors?: unknown[];
        warnings?: unknown[];
        motionWarnings?: unknown[];
      };

      expect(result.errors ?? []).toEqual([]);
      expect([...(result.warnings ?? []), ...(result.motionWarnings ?? [])]).toEqual([]);
      expect(result.success).toBe(true);
    });
  });
});

describe('evidence example files when @leclap/cli is a project dependency', () => {
  const files = evidenceExampleFiles(VERSION, true);

  it('points $schema at the install, relative to each file, with no version', () => {
    expect(parse(files, 'leclap.config.json').$schema).toBe(
      './node_modules/@leclap/cli/schemas/evidence.config.schema.json'
    );
    expect(parse(files, 'evidence/content.example.json').$schema).toBe(
      '../node_modules/@leclap/cli/schemas/evidence.content.schema.json'
    );
    expect(Object.values(files).join('\n')).not.toMatch(/unpkg|1\.2\.3/);
  });

  it('resolves, from each file, to the schemas folder of the installed package', () => {
    for (const [file, name] of [
      ['leclap.config.json', 'evidence.config.schema.json'],
      ['evidence/content.example.json', 'evidence.content.schema.json'],
    ]) {
      const ref = parse(files, file).$schema as string;

      expect(path.resolve('/project', path.dirname(file), ref)).toBe(
        path.join('/project/node_modules/@leclap/cli/schemas', name)
      );
    }
  });
});
