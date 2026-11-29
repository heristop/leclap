import path from 'node:path';
import { describe, it, expect } from 'vitest';
import type { TemplateDescriptor } from 'ffmpeg-video-composer';
import {
  parseKeyValues,
  buildProjectConfig,
  bindMedia,
  withAspect,
  withOrientation,
  withResolution,
  collectRepeated,
  fontDirsFor,
} from '../src/render-args';

describe('withResolution', () => {
  const template = {
    global: { orientation: 'portrait', resolution: '720p' },
    sections: [{ name: 'intro', type: 'video' }],
  } as Parameters<typeof withResolution>[0];

  it('accepts 4k', () => {
    expect(withResolution(template, '4k').global?.resolution).toBe('4k');
  });

  it('returns the template untouched when no resolution flag was passed', () => {
    expect(withResolution(template, undefined)).toBe(template);
  });

  it('overrides descriptor.global.resolution without mutating the loaded template', () => {
    const out = withResolution(template, '1080p');

    expect(out.global?.resolution).toBe('1080p');
    expect(out.global?.orientation).toBe('portrait');
    expect(template.global?.resolution).toBe('720p');
  });

  it('rejects a value the engine schema would refuse', () => {
    expect(() => withResolution(template, '8k')).toThrow(/--resolution/);
  });
});

describe('withOrientation', () => {
  const template = {
    global: { orientation: 'portrait', musicEnabled: true },
    sections: [{ name: 'intro', type: 'video' }],
  } as Parameters<typeof withOrientation>[0];

  it('returns the template untouched when no orientation flag was passed', () => {
    expect(withOrientation(template, undefined)).toBe(template);
  });

  // The engine reads orientation from descriptor.global.orientation (TemplateDirector), never from
  // ProjectConfig — so the flag must override the descriptor to have any effect.
  it('overrides descriptor.global.orientation without mutating the loaded template', () => {
    const out = withOrientation(template, 'landscape');

    expect(out.global?.orientation).toBe('landscape');
    expect(out.global?.musicEnabled).toBe(true);
    expect(out.sections).toBe(template.sections);
    expect(template.global?.orientation).toBe('portrait');
  });

  it('rejects a value the engine schema would refuse', () => {
    expect(() => withOrientation(template, 'diagonal')).toThrow(/--orientation/);
  });
});

describe('withAspect and the new formats', () => {
  const template = { global: { orientation: 'portrait' }, sections: [] } as unknown as Parameters<typeof withAspect>[0];

  it('leaves the template alone without the flag', () => {
    expect(withAspect(template, undefined)).toBe(template);
  });

  it('sets a reduced custom ratio on global.aspect', () => {
    expect(withAspect(template, '10:8').global).toMatchObject({ aspect: '5:4', orientation: 'portrait' });
  });

  it.each([
    ['five by four', /aspect_invalid/],
    ['1:5', /aspect_out_of_range/],
    ['0:4', /aspect_invalid/],
  ])('refuses %s with the engine code', (value, message) => {
    expect(() => withAspect(template, value)).toThrow(message);
  });

  it('accepts every new format through --orientation (as its ratio) and --format', () => {
    const ratios = { feed: '4:5', classic: '4:3', cinema: '21:9', tall: '2:3' };

    for (const [name, aspect] of Object.entries(ratios)) {
      const out = withOrientation({ global: { orientation: 'landscape', aspect: '5:4' }, sections: [] } as never, name);

      // The template's own orientation stays: it is the frame its pixels are written for.
      expect(out.global).toEqual({ orientation: 'landscape', aspect });
      expect(buildProjectConfig('/work', { format: name }).format).toBe(name);
    }
  });

  it('sets a base orientation as the orientation, dropping a template aspect', () => {
    expect(withOrientation({ global: { aspect: '5:4' }, sections: [] } as never, 'square').global).toEqual({
      orientation: 'square',
    });
  });

  it('refuses --format together with --aspect', () => {
    expect(() => buildProjectConfig('/work', { format: 'feed', aspect: '5:4' })).toThrow(/use one of them/);
  });
});

describe('parseKeyValues', () => {
  it('parses key=value pairs into a record', () => {
    expect(parseKeyValues(['title=Hello', 'subtitle=World'], 'field')).toEqual({
      title: 'Hello',
      subtitle: 'World',
    });
  });

  it('keeps `=` in the value (splits on the first only) and trims the key', () => {
    expect(parseKeyValues([' url = https://x/y?a=b '], 'field')).toEqual({ url: 'https://x/y?a=b' });
  });

  it('lets a later pair override an earlier one for the same key', () => {
    expect(parseKeyValues(['k=1', 'k=2'], 'field')).toEqual({ k: '2' });
  });

  it('returns an empty record for no pairs', () => {
    expect(parseKeyValues([], 'field')).toEqual({});
    expect(parseKeyValues(undefined, 'field')).toEqual({});
  });

  it('throws a clear error when a pair has no `=`', () => {
    expect(() => parseKeyValues(['title'], 'field')).toThrow(/--field.*key=value.*"title"/);
  });

  it('throws when the key is empty', () => {
    expect(() => parseKeyValues(['=value'], 'video')).toThrow(/--video/);
  });
});

describe('buildProjectConfig', () => {
  const cwd = '/work/proj';

  it('defaults build + assets to cwd-relative dirs with empty fields', () => {
    const cfg = buildProjectConfig(cwd, {});
    expect(cfg.buildDir).toBe(path.resolve(cwd, 'build'));
    expect(cfg.assetsDir).toBe(path.resolve(cwd, 'assets'));
    expect(cfg.fields).toEqual({});
  });

  it('merges fields, resolves userVideoPaths vs cwd, and sets locale', () => {
    const cfg = buildProjectConfig(cwd, {
      field: ['title=Hi'],
      video: ['intro=clips/intro.mp4'],
      locale: 'fr',
      orientation: 'portrait',
    });
    expect(cfg.fields).toEqual({ title: 'Hi' });
    expect(cfg.userVideoPaths).toEqual({ intro: path.resolve(cwd, 'clips/intro.mp4') });
    expect(cfg.currentLocale).toBe('fr');
    // Regression guard: --orientation used to be forwarded as videoConfig.orientation, a field no
    // engine code reads — and the bare block also clobbered the engine's videoConfig defaults. The
    // flag now overrides the descriptor instead (see withOrientation).
    expect(cfg.videoConfig).toBeUndefined();
  });

  it('merges --set values over --field values', () => {
    const cfg = buildProjectConfig(cwd, { field: ['title=Hi', 'hold=2'], set: ['hold=5', 'accent=#ff5a36'] });
    expect(cfg.fields).toEqual({ title: 'Hi', hold: '5', accent: '#ff5a36' });
  });

  it('rejects a --set without a key', () => {
    expect(() => buildProjectConfig(cwd, { set: ['=x'] })).toThrow(/--set expects key=value/);
  });

  it('honors --assets and --build overrides (resolved vs cwd)', () => {
    const cfg = buildProjectConfig(cwd, { assets: 'media', build: '/tmp/out' });
    expect(cfg.assetsDir).toBe(path.resolve(cwd, 'media'));
    expect(cfg.buildDir).toBe('/tmp/out');
  });

  it('leaves userVideoPaths / videoConfig / currentLocale unset when no flags given', () => {
    const cfg = buildProjectConfig(cwd, {});
    expect(cfg.userVideoPaths).toBeUndefined();
    expect(cfg.videoConfig).toBeUndefined();
    expect(cfg.currentLocale).toBeUndefined();
    expect(cfg.deterministic).toBeUndefined();
  });

  it('forwards --deterministic / --no-deterministic to the engine', () => {
    expect(buildProjectConfig(cwd, { deterministic: true }).deterministic).toBe(true);
    expect(buildProjectConfig(cwd, { deterministic: false }).deterministic).toBe(false);
  });
});

// citty parses a repeated string flag as last-wins, so `--field a=1 --field b=2` used to reach the
// engine as only `b=2` (and a two-clip template could only map one --video). Collect from raw argv.
describe('collectRepeated', () => {
  it('keeps every occurrence of a repeated flag, in order', () => {
    const argv = ['t.json', '--field', 'project=Acme', '--field', 'change=Cart', '--video', 'before=a.mp4'];

    expect(collectRepeated(argv, 'field')).toEqual(['project=Acme', 'change=Cart']);
    expect(collectRepeated(argv, 'video')).toEqual(['before=a.mp4']);
  });

  it('accepts the --flag=value form and values containing spaces or `=`', () => {
    const argv = ['--field=title=Hello world', '--field', 'url=https://x/y?a=b', '--video=after=b.mp4'];

    expect(collectRepeated(argv, 'field')).toEqual(['title=Hello world', 'url=https://x/y?a=b']);
    expect(collectRepeated(argv, 'video')).toEqual(['after=b.mp4']);
  });

  it('ignores flags with a longer name and a trailing flag with no value', () => {
    expect(collectRepeated(['--fields', 'x=1', '--field'], 'field')).toEqual([]);
  });
});

describe('template font dirs', () => {
  it('resolves global.fonts against the template directory first, then each --fonts dir', () => {
    expect(fontDirsFor('/work', 'templates/promo.json', ['brand/fonts', '/opt/fonts'])).toEqual([
      path.resolve('/work/templates'),
      path.resolve('/work/brand/fonts'),
      path.resolve('/opt/fonts'),
    ]);
  });

  it('lists a dir once', () => {
    expect(fontDirsFor('/work', 'promo.json', ['.'])).toEqual([path.resolve('/work')]);
  });

  it('hands them to the render as ProjectConfig.fontDirs', () => {
    const config = buildProjectConfig('/work', { fonts: ['fonts'] }, 'tpl/a.json');

    expect(config.fontDirs).toEqual([path.resolve('/work/tpl'), path.resolve('/work/fonts')]);
    expect(buildProjectConfig('/work', {}).fontDirs).toBeUndefined();
  });
});

describe('--allow-raw-filters', () => {
  const cwd = path.resolve('/tmp/project');

  it('keeps the authored-filter allow-list by default', () => {
    expect(buildProjectConfig(cwd, {}).allowRawFilters).toBeUndefined();
  });

  it('trusts the template raw filters when passed', () => {
    expect(buildProjectConfig(cwd, { allowRawFilters: true }).allowRawFilters).toBe(true);
  });
});

describe('--content', () => {
  it('lets --set and --field override content values', () => {
    const config = buildProjectConfig('/w', {
      content: { ticket: 'A', summary: 'S', keep: 'K' },
      field: ['ticket=B'],
      set: ['summary=T'],
    });

    expect(config.fields).toEqual({ ticket: 'B', summary: 'T', keep: 'K' });
  });

  it('passes structured content values through', () => {
    const config = buildProjectConfig('/w', { content: { viewports: [{ name: 'desktop' }] } });

    expect(config.fields).toEqual({ viewports: [{ name: 'desktop' }] });
  });
});

describe('bindMedia', () => {
  const template = {
    global: {
      fields: {
        logo: { type: 'media' },
        note: { type: 'text' },
        viewports: {
          type: 'list',
          items: {
            type: 'object',
            properties: {
              name: { type: 'text' },
              sides: { type: 'list', items: { type: 'object', properties: { capture: { type: 'media' } } } },
            },
          },
        },
      },
    },
    sections: [],
  } as unknown as TemplateDescriptor;
  const fields = {
    logo: '/work/brand/logo.png',
    note: '/work/not-media.txt',
    viewports: [
      { name: 'desktop', sides: [{ capture: '/work/raw/before.webm' }, { capture: '/work/raw/after.webm' }] },
      { name: 'mobile', sides: [{ capture: 'relative/never-resolved.webm' }] },
    ],
  };

  it('binds every file a media field holds under its own path, so the engine probes it like a --video input', () => {
    const config = bindMedia<{ fields: unknown; userVideoPaths?: Record<string, string> }>({ fields }, template);

    expect(config.userVideoPaths).toEqual({
      '/work/brand/logo.png': '/work/brand/logo.png',
      '/work/raw/before.webm': '/work/raw/before.webm',
      '/work/raw/after.webm': '/work/raw/after.webm',
    });
  });

  it('hands the engine exactly those files as readable, wherever they sit, and nothing else', () => {
    const config = bindMedia<{ fields: unknown; trustedFiles?: string[] }>({ fields }, template);

    expect(config.trustedFiles).toEqual(['/work/brand/logo.png', '/work/raw/before.webm', '/work/raw/after.webm']);
  });

  it('keeps the --video bindings and returns the config as is when no media field holds a file', () => {
    const bound = bindMedia({ fields, userVideoPaths: { intro: '/work/intro.mp4' } }, template);
    const plain = { fields: { note: 'x' } };

    expect(bound.userVideoPaths).toMatchObject({
      intro: '/work/intro.mp4',
      '/work/raw/before.webm': '/work/raw/before.webm',
    });
    expect(bindMedia(plain, template)).toBe(plain);
    expect(bindMedia({ fields }, { sections: [] } as unknown as TemplateDescriptor)).toEqual({ fields });
  });
});
