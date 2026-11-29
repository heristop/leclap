import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { realpathSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { TemplateDescriptor } from 'ffmpeg-video-composer';
import {
  applyProjectFile,
  findProjectFile,
  loadProjectFile,
  withProjectFile,
  withProjectTheme,
} from '../src/project-file';
import { buildProjectConfig, withBrandTheme } from '../src/render-args';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'project-file-')));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

async function write(name: string, body: string): Promise<string> {
  const file = path.join(tmp, name);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, body);

  return file;
}

describe('findProjectFile', () => {
  it('finds the file in a parent directory', async () => {
    const file = await write('leclap.config.json', '{}');
    await fs.mkdir(path.join(tmp, 'a/b'), { recursive: true });

    expect(findProjectFile(path.join(tmp, 'a/b'))).toBe(file);
  });

  it('returns null when no parent has one', async () => {
    // The temp dir sits under a root with no leclap.config.json.
    expect(findProjectFile(tmp)).toBeNull();
  });

  it('takes an explicit path, resolved against the cwd', async () => {
    const file = await write('conf/custom.json', '{}');

    expect(findProjectFile(tmp, 'conf/custom.json')).toBe(file);
  });

  it('fails on a missing --config path', () => {
    expect(() => findProjectFile(tmp, 'nope.json')).toThrow(/--config: .* not found/);
  });
});

describe('loadProjectFile', () => {
  it('names the unknown key', async () => {
    const file = await write('leclap.config.json', JSON.stringify({ fontz: 'x' }));

    await expect(loadProjectFile(file)).rejects.toThrow(/fontz/);
  });

  it('names the key of a bad value', async () => {
    const file = await write('leclap.config.json', JSON.stringify({ viewports: [{ name: 'A', width: 1, height: 1 }] }));

    await expect(loadProjectFile(file)).rejects.toThrow(/viewports\.0\.name/);
  });

  it('rejects text that is not JSON', async () => {
    const file = await write('leclap.config.json', '{ nope');

    await expect(loadProjectFile(file)).rejects.toThrow(/not valid JSON/);
  });

  it('reads the brand theme object, from brand.theme.json or --json output', async () => {
    await write('b/a.json', JSON.stringify({ global: { theme: { colors: { brand: '#111' } } } }));
    await write('b/b.json', JSON.stringify({ theme: { colors: { brand: '#222' } } }));

    const a = await write('a.config.json', JSON.stringify({ brand: { theme: 'b/a.json' } }));
    const b = await write('b.config.json', JSON.stringify({ brand: { theme: 'b/b.json' } }));

    expect((await loadProjectFile(a)).theme).toEqual({ colors: { brand: '#111' } });
    expect((await loadProjectFile(b)).theme).toEqual({ colors: { brand: '#222' } });
  });
});

describe('applyProjectFile', () => {
  it('returns the flags untouched without a file', () => {
    const flags = { locale: 'fr' };

    expect(applyProjectFile(flags, null)).toBe(flags);
  });

  it('keeps an explicit flag over the file', () => {
    expect(
      applyProjectFile({ locale: 'fr', build: undefined }, { dir: '/r', file: { locale: 'en', build: 'out' } })
    ).toMatchObject({ locale: 'fr', build: '/r/out' });
  });

  it('treats an empty repeatable flag as not passed', () => {
    const out = applyProjectFile({ fonts: [] }, { dir: '/r', file: { fonts: ['f1', 'f2'] } });

    expect(out.fonts).toEqual(['/r/f1', '/r/f2']);
  });

  it('keeps --fonts over the file', () => {
    expect(applyProjectFile({ fonts: ['mine'] }, { dir: '/r', file: { fonts: 'f1' } }).fonts).toEqual(['mine']);
  });

  it('resolves assets against the config directory', () => {
    expect(applyProjectFile({}, { dir: '/r', file: { assets: 'media' } }).assets).toBe('/r/media');
  });

  it('resolves fonts.package from node_modules without the network', async () => {
    await write('node_modules/@fontsource/ubuntu/package.json', '{"name":"@fontsource/ubuntu"}');
    const dir = path.join(tmp, 'proj');
    await fs.mkdir(dir, { recursive: true });
    await fs.symlink(path.join(tmp, 'node_modules'), path.join(dir, 'node_modules'));

    const out = applyProjectFile({}, { dir, file: { fonts: { package: '@fontsource/ubuntu' } } });

    expect(out.fonts).toEqual([path.join(dir, 'node_modules/@fontsource/ubuntu')].map((p) => realpathSync(p)));
  });

  it('reports a package that is not installed', () => {
    expect(() => applyProjectFile({}, { dir: tmp, file: { fonts: { package: '@fontsource/ubuntu' } } })).toThrow(
      /@fontsource\/ubuntu is not installed/
    );
  });

  it('builds project values from the free values, brand, viewports and locale', () => {
    const out = applyProjectFile(
      {},
      {
        dir: '/r',
        file: {
          project: { name: 'acme-monitoring' },
          brand: { logo: 'brand/logo.png' },
          viewports: [{ name: 'desktop', width: 1280, height: 720 }],
          locale: 'fr',
        },
      }
    );

    expect(out.project).toEqual({
      name: 'acme-monitoring',
      brand: { logo: '/r/brand/logo.png' },
      viewports: [{ name: 'desktop', width: 1280, height: 720 }],
      locale: 'fr',
    });
  });

  it('gives the project values no keys the file does not set', () => {
    expect(applyProjectFile({}, { dir: '/r', file: { build: 'out' } }).project).toBeUndefined();
  });

  it('passes the ffmpeg path, resolving a relative one against the config directory', () => {
    expect(applyProjectFile({}, { dir: '/r', file: { ffmpeg: 'bin/ffmpeg' } }).ffmpegPath).toBe('/r/bin/ffmpeg');
    expect(applyProjectFile({}, { dir: '/r', file: { ffmpeg: '/opt/ffmpeg' } }).ffmpegPath).toBe('/opt/ffmpeg');
  });
});

describe('buildProjectConfig with a project file', () => {
  it('carries project values and the ffmpeg path into the ProjectConfig', () => {
    const config = buildProjectConfig('/cwd', { project: { name: 'x' }, ffmpegPath: '/opt/ffmpeg' });

    expect(config.project).toEqual({ name: 'x' });
    expect(config.ffmpegPath).toBe('/opt/ffmpeg');
  });

  it('leaves both unset without a project file', () => {
    const config = buildProjectConfig('/cwd', {});

    expect(config).not.toHaveProperty('project');
    expect(config).not.toHaveProperty('ffmpegPath');
  });
});

describe('withBrandTheme', () => {
  const template = { global: { theme: { colors: { brand: '#000', text: '#fff' }, mode: 'dark' } }, sections: [] };

  it('merges the brand theme over the template theme without mutating it', () => {
    const out = withBrandTheme(template as never, { colors: { brand: '#abc' } });

    expect(out.global?.theme).toEqual({ colors: { brand: '#abc', text: '#fff' }, mode: 'dark' });
    expect(template.global.theme.colors.brand).toBe('#000');
  });

  it('returns the template as is without a brand theme', () => {
    expect(withBrandTheme(template as never, undefined)).toBe(template);
  });
});

describe('withProjectFile ffmpeg', () => {
  const saved = process.env.LECLAP_FFMPEG_PATH;

  afterEach(() => {
    if (saved === undefined) delete process.env.LECLAP_FFMPEG_PATH;
    if (saved !== undefined) process.env.LECLAP_FFMPEG_PATH = saved;
  });

  it('exports the configured ffmpeg for the engine to spawn', async () => {
    const file = await write('leclap.config.json', JSON.stringify({ ffmpeg: 'bin/ffmpeg' }));
    delete process.env.LECLAP_FFMPEG_PATH;

    await withProjectFile({}, tmp, file);

    expect(process.env.LECLAP_FFMPEG_PATH).toBe(path.join(tmp, 'bin/ffmpeg'));
  });

  it.each([
    ['a relative path', 'bin/ffmpeg'],
    ['a bare command', 'ffmpeg'],
    ['an absolute path inside the project', path.join('<tmp>', 'tools/ffmpeg')],
    ['an absolute path outside the project', '/opt/ffmpeg/bin/ffmpeg'],
  ])('ignores %s from a discovered config and warns once', async (_label, value) => {
    const named = value.replace('<tmp>', tmp);
    await write('leclap.config.json', JSON.stringify({ ffmpeg: named }));
    delete process.env.LECLAP_FFMPEG_PATH;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const flags = await withProjectFile({}, tmp);

    expect(process.env.LECLAP_FFMPEG_PATH).toBeUndefined();
    expect(flags.ffmpegPath).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    const message = String(warn.mock.calls[0][0]);

    expect(message).toContain(path.join(tmp, 'leclap.config.json'));
    expect(message).toContain(named);
    expect(message).toMatch(/--config.*LECLAP_FFMPEG_PATH/);
    warn.mockRestore();
  });

  it('honours an inside-project path when the config is passed with --config', async () => {
    const file = await write('leclap.config.json', JSON.stringify({ ffmpeg: 'tools/ffmpeg' }));
    delete process.env.LECLAP_FFMPEG_PATH;

    await withProjectFile({}, tmp, file);

    expect(process.env.LECLAP_FFMPEG_PATH).toBe(path.join(tmp, 'tools/ffmpeg'));
  });

  it('never applies the config ffmpeg for validate, even with --config', async () => {
    const file = await write('leclap.config.json', JSON.stringify({ ffmpeg: '/opt/ffmpeg/bin/ffmpeg' }));
    delete process.env.LECLAP_FFMPEG_PATH;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const flags = await withProjectFile({}, tmp, file, { ffmpeg: false });

    expect(process.env.LECLAP_FFMPEG_PATH).toBeUndefined();
    expect(flags.ffmpegPath).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('leaves the environment alone without an ffmpeg key', async () => {
    const file = await write('leclap.config.json', '{}');
    delete process.env.LECLAP_FFMPEG_PATH;

    await withProjectFile({}, tmp, file);

    expect(process.env.LECLAP_FFMPEG_PATH).toBeUndefined();
  });
});

describe('withProjectTheme', () => {
  it('merges the project brand theme over a template, as render does', async () => {
    await write('brand.json', JSON.stringify({ theme: { colors: { brand: '#abc' } } }));
    const file = await write('leclap.config.json', JSON.stringify({ brand: { theme: 'brand.json' } }));
    const template = { global: { theme: { colors: { brand: '#000', fg: '#fff' } } }, sections: [] };

    const out = await withProjectTheme(template as unknown as TemplateDescriptor, tmp, file);

    expect(out.global?.theme).toEqual({ colors: { brand: '#abc', fg: '#fff' } });
  });

  it('returns the template as is without a brand theme', async () => {
    const file = await write('leclap.config.json', '{}');
    const template = { sections: [] } as unknown as TemplateDescriptor;

    expect(await withProjectTheme(template, tmp, file)).toBe(template);
  });
});

describe('the evidence block', () => {
  it('exposes it as project.evidence, a path that names a file next to the config made absolute', async () => {
    const logo = await write('brand/mark.png', 'png');
    const file = await write(
      'leclap.config.json',
      JSON.stringify({
        $schema: './evidence.config.schema.json',
        evidence: { fps: 25, watermark: { url: 'brand/mark.png' }, header: { icon: 'not-here.png', product: 'Shop' } },
      })
    );
    const { project } = applyProjectFile({}, await loadProjectFile(file));

    expect(project).toEqual({
      evidence: { fps: 25, watermark: { url: logo }, header: { icon: 'not-here.png', product: 'Shop' } },
    });
  });

  it('refuses an unknown key and a value out of range, naming the path', async () => {
    const unknown = await write('a/leclap.config.json', JSON.stringify({ evidence: { highlight: { thicknes: 4 } } }));
    const range = await write('b/leclap.config.json', JSON.stringify({ evidence: { motion: { hold: 99 } } }));

    await expect(loadProjectFile(unknown)).rejects.toThrow(/evidence\.highlight: .*thicknes/);
    await expect(loadProjectFile(range)).rejects.toThrow(/evidence\.motion\.hold: /);
  });
});

describe('font dirs of a packaged template', () => {
  it('puts the project fonts first, then --fonts, instead of replacing them', async () => {
    const loaded = await loadProjectFile(await write('leclap.config.json', JSON.stringify({ fonts: 'brand-fonts' })));
    const fromFile = path.join(tmp, 'brand-fonts');

    expect(applyProjectFile({ fonts: ['extra'] }, loaded).fonts).toEqual(['extra']);
    expect(applyProjectFile({ fonts: ['extra'] }, loaded, { appendFonts: true }).fonts).toEqual([fromFile, 'extra']);
    expect(applyProjectFile({}, loaded, { appendFonts: true }).fonts).toEqual([fromFile]);
    expect(
      buildProjectConfig(tmp, applyProjectFile({ fonts: ['extra'] }, loaded, { appendFonts: true })).fontDirs
    ).toEqual([fromFile, path.join(tmp, 'extra')]);
  });
});
