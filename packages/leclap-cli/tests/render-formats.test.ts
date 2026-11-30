import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import {
  formatOutputPath,
  multiFormatRun,
  parseFormatFlag,
  parseFormatsFlag,
  renderEachFormat,
  runFormats,
} from '../src/render-formats';
import { buildProjectConfig } from '../src/render-args';
import type { ProjectConfig } from 'ffmpeg-video-composer';

const template = {
  global: { orientation: 'landscape' },
  sections: [{ name: 'hook', type: 'color_background', options: { duration: 2 } }],
  formats: { portrait: { global: { platform: 'shorts' } } },
};

describe('--formats', () => {
  it('expands all to every declared format, in canonical order', () => {
    expect(parseFormatsFlag('all', template)).toEqual(['landscape', 'portrait']);
    expect(parseFormatsFlag('all', { global: { platform: 'tiktok' } })).toEqual(['portrait']);
  });

  it('accepts a comma-separated list, deduplicated and ordered', () => {
    expect(parseFormatsFlag('square, portrait,square', template)).toEqual(['portrait', 'square']);
  });

  it('rejects an unknown or empty list', () => {
    expect(() => parseFormatsFlag('portrait,vertical', template)).toThrow(/--formats expects/);
    expect(() => parseFormatsFlag(',', template)).toThrow(/--formats expects/);
  });
});

describe('--format', () => {
  it('validates the value and lands in ProjectConfig.format', () => {
    expect(parseFormatFlag('square')).toBe('square');
    expect(() => parseFormatFlag('vertical')).toThrow(/--format expects/);
    expect(buildProjectConfig('/work', { format: 'portrait' }).format).toBe('portrait');
    expect(buildProjectConfig('/work', {})).not.toHaveProperty('format');
  });
});

describe('multi-format output naming', () => {
  it('suffixes the output with the format, keeping its extension', () => {
    expect(formatOutputPath('/out/film.mp4', 't.json', 'portrait', '/work')).toBe('/out/film-portrait.mp4');
    expect(formatOutputPath('/out/film.mov', 't.json', 'square', '/work')).toBe('/out/film-square.mov');
    expect(formatOutputPath('/out/film', 't.json', 'square', '/work')).toBe('/out/film-square.mp4');
  });

  it('names outputs after the template without --output', () => {
    expect(formatOutputPath(undefined, 'examples/story.json', 'landscape', '/work')).toBe(
      path.resolve('/work', 'story-landscape.mp4')
    );
  });

  it('renders each format in turn to its own output, with projectConfig.format set', async () => {
    const calls: { format?: string; output?: string }[] = [];
    const opts = {
      templatePath: 'story.json',
      outputAbs: '/out/film.mp4',
      json: true,
      quiet: true,
      projectConfig: { buildDir: '/build' } as ProjectConfig,
      loadTemplate: async () => ({}),
    };
    const run = multiFormatRun(opts, async (single) => {
      calls.push({ format: single.projectConfig.format, output: single.outputAbs });

      return single.outputAbs as string;
    });
    const rendered = await renderEachFormat(
      ['landscape', 'portrait', 'square'],
      (format) => formatOutputPath(run.outputAbs, run.templatePath, format, '/work'),
      run.compile
    );

    expect(calls).toEqual([
      { format: 'landscape', output: '/out/film-landscape.mp4' },
      { format: 'portrait', output: '/out/film-portrait.mp4' },
      { format: 'square', output: '/out/film-square.mp4' },
    ]);
    expect(rendered.map((entry) => entry.output)).toEqual(calls.map((call) => call.output));
    expect(opts.projectConfig).toEqual({ buildDir: '/build' });
  });
});

describe('--formats with a custom aspect', () => {
  const custom = {
    global: { aspect: '5:4' },
    sections: [{ name: 'a', type: 'color_background', options: { duration: 1 } }],
  };

  it('includes the template own frame instead of its nearest base format', () => {
    expect(parseFormatsFlag('all', custom)).toEqual(['5x4']);
    expect(parseFormatsFlag('all', { ...custom, formats: { portrait: { global: { fps: 25 } } } })).toEqual([
      'portrait',
      '5x4',
    ]);
    // a ratio that is a named format is that format
    expect(parseFormatsFlag('all', { global: { aspect: '4:5' }, sections: [] })).toEqual(['feed']);
  });

  it('renders the own frame without projectConfig.format', async () => {
    const seen: Array<string | undefined> = [];
    const run = multiFormatRun(
      {
        templatePath: 's.json',
        outputAbs: '/o/f.mp4',
        json: true,
        quiet: true,
        projectConfig: { buildDir: '/b' } as ProjectConfig,
        loadTemplate: async () => ({}),
      },
      async (single) => {
        seen.push(single.projectConfig.format);

        return single.outputAbs as string;
      }
    );

    await renderEachFormat(
      ['5x4', 'portrait'],
      (format) => formatOutputPath(run.outputAbs, run.templatePath, format, '/w'),
      run.compile
    );

    expect(seen).toEqual([undefined, 'portrait']);
  });

  it('refuses --formats together with --aspect', () => {
    expect(() => buildProjectConfig('/work', { formats: 'all', aspect: '5:4' })).toThrow(/--formats and --aspect/);
  });
});

describe('--formats with dropped filters', () => {
  const degradedRun = (json: boolean) =>
    multiFormatRun(
      {
        templatePath: 's.json',
        outputAbs: '/o/f.mp4',
        json,
        quiet: true,
        projectConfig: { buildDir: '/b' } as ProjectConfig,
        loadTemplate: async () => ({ global: { orientation: 'landscape' }, sections: [] }),
        degraded: undefined as string[] | undefined,
      },
      async (single) => {
        single.degraded = ['drawtext'];

        return single.outputAbs as string;
      }
    );

  it('reports the degraded summary in the --json report', async () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

    await runFormats('landscape,portrait', degradedRun(true));
    const report = JSON.parse(String(write.mock.calls.at(-1)?.[0]));
    write.mockRestore();

    expect(report.ok).toBe(true);
    expect(report.degraded).toBe('drawtext dropped');
  });

  it('names the dropped filters on each format line', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    await runFormats('landscape', degradedRun(false));
    const lines = log.mock.calls.map((call) => String(call[0]));
    log.mockRestore();

    expect(lines.join('\n')).toContain('Rendered (degraded: drawtext dropped)');
  });
});
