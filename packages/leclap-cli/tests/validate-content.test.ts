import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from '../src/commands/validate';

// Real engine, no mocks: a `repeat` over a list that only the --content file supplies.
const template = {
  global: {
    fields: {
      viewports: {
        type: 'list',
        items: { type: 'object', properties: { name: { type: 'text' } } },
      },
    },
  },
  sections: [{ name: 'cmp', type: 'color_background', repeat: { over: 'viewports' }, options: { duration: 2 } }],
};

describe('validate --content with a repeat', () => {
  let tmp: string;
  let out: string[];
  let previousExitCode: typeof process.exitCode;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'validate-content-'));
    // Run from the temporary folder: a leclap.config.json above the package (the repository's own) must not apply.
    vi.spyOn(process, 'cwd').mockReturnValue(tmp);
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
    process.exitCode = previousExitCode;
    await fs.rm(tmp, { recursive: true, force: true });
  });

  async function run(content: unknown): Promise<{ success: boolean; errors?: { code?: string }[] }> {
    const templateFile = path.join(tmp, 'template.json');
    const contentFile = path.join(tmp, 'content.json');
    await fs.writeFile(templateFile, JSON.stringify(template));
    await fs.writeFile(contentFile, JSON.stringify(content));
    await validate.run?.({ args: { template: templateFile, json: true, content: contentFile }, rawArgs: [] } as never);

    return JSON.parse(out.join(''));
  }

  it('expands the repeat over a list supplied only by the content file', async () => {
    const result = await run({ viewports: [{ name: 'desktop' }, { name: 'mobile' }] });

    expect(result.success).toBe(true);
    expect(process.exitCode).toBe(0);
  });

  it('stays lenient about a repeat when no --content is given', async () => {
    const templateFile = path.join(tmp, 'template.json');
    await fs.writeFile(templateFile, JSON.stringify(template));
    await validate.run?.({ args: { template: templateFile, json: true }, rawArgs: [] } as never);

    expect(JSON.parse(out.join('')).success).toBe(true);
    expect(process.exitCode).toBe(0);
  });

  it('stays lenient about a repeat when a leclap.config.json is present and no --content is given', async () => {
    const templateFile = path.join(tmp, 'template.json');
    const configFile = path.join(tmp, 'leclap.config.json');
    await fs.writeFile(templateFile, JSON.stringify(template));
    await fs.writeFile(
      configFile,
      JSON.stringify({ project: { name: 'x' }, viewports: [{ name: 'a', width: 1, height: 1 }] })
    );
    await validate.run?.({ args: { template: templateFile, json: true, config: configFile }, rawArgs: [] } as never);

    expect(JSON.parse(out.join('')).success).toBe(true);
    expect(process.exitCode).toBe(0);
  });

  it('refuses an empty list with repeat_empty', async () => {
    const result = await run({ viewports: [] });

    expect(result.success).toBe(false);
    expect(result.errors?.map((e) => e.code)).toContain('repeat_empty');
  });

  it('opens a declared font in the assets directory leclap.config.json names, as render does', async () => {
    const font = fileURLToPath(new URL('../../leclap-creative-kit/src/library/fonts/Anton.ttf', import.meta.url));
    await fs.mkdir(path.join(tmp, 'media'));
    await fs.copyFile(font, path.join(tmp, 'media', 'Brand.ttf'));
    await fs.writeFile(path.join(tmp, 'leclap.config.json'), JSON.stringify({ assets: 'media' }));
    const templateFile = path.join(tmp, 'fonts.json');
    await fs.writeFile(
      templateFile,
      JSON.stringify({
        global: { fonts: [{ family: 'Brand', src: 'Brand.ttf' }] },
        sections: [{ name: 'card', type: 'color_background', options: { duration: 2 } }],
      })
    );
    await validate.run?.({ args: { template: templateFile, json: true }, rawArgs: [] } as never);
    const result = JSON.parse(out.join('')) as { success: boolean; errors?: { code?: string }[] };

    expect(result.errors?.map((e) => e.code) ?? []).not.toContain('font_not_found');
    expect(result.success).toBe(true);
  });
});
