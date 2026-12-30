import 'reflect-metadata';
import { container } from 'tsyringe';
import type AbstractEventManager from '@/platform/AbstractEventManager';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, vi } from 'vitest';

const initialized = vi.hoisted(() => vi.fn());
vi.mock('@/platform/filesystem/FilesystemExpoAdapter', () => ({
  default: class {
    constructor() {
      initialized('filesystem');
    }
  },
}));
const directorConfig = vi.hoisted(() => vi.fn());
const constructResult = vi.hoisted(() => ({ run: async (): Promise<string | null> => '/device/out.mp4' }));
vi.mock('@/director/TemplateDirector', () => ({
  default: class {
    events = container.resolve<AbstractEventManager>('eventManager').connect();
    config = directorConfig;
    construct = () => constructResult.run();
  },
}));
vi.mock('@/platform/ffmpeg/FFmpegDeviceAdapter', () => ({
  default: class {
    constructor() {
      initialized('ffmpeg');
    }
  },
}));

import { compileReactNative } from '@/reactnative';

describe('React Native unresolved effect guard', () => {
  it('rejects before initializing native adapters or calling the engine', async () => {
    const engine = { run: vi.fn(), probe: vi.fn(), cancel: vi.fn() };
    const effect = {
      type: 'effect',
      name: 'intro',
      effect: { id: 'leclap.title-reveal', version: '1.0.0', props: {}, assets: {} },
      options: { duration: 2 },
    };
    await expect(compileReactNative({}, { sections: [effect] }, engine)).rejects.toThrow(
      /effect_backend_unavailable.*intro/
    );
    expect(initialized).not.toHaveBeenCalled();
    expect(engine.run).not.toHaveBeenCalled();
    expect(engine.probe).not.toHaveBeenCalled();
  });

  // Device encoders render 1080p (square templates already render 1080x1080 on device by default), so a 1080p
  // template keeps its frame. 4K is not capability-checked there yet: it falls back to 1080p, with a warning.
  it('renders a 1080p template at 1080p, without a warning', async () => {
    directorConfig.mockClear();
    const engine = { run: vi.fn(), probe: vi.fn(), cancel: vi.fn() };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const descriptor = { global: { resolution: '1080p' as const }, sections: [] };

    await compileReactNative({}, descriptor, engine);

    const [, sent] = directorConfig.mock.calls[0] as unknown as [unknown, { global: { resolution: string } }];

    expect(sent.global.resolution).toBe('1080p');
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('resolution_downgraded'));
    warn.mockRestore();
  });

  it('renders a 4k template at 1080p and says so', async () => {
    directorConfig.mockClear();
    const engine = { run: vi.fn(), probe: vi.fn(), cancel: vi.fn() };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const descriptor = { global: { resolution: '4k' as const }, sections: [] };

    await compileReactNative({}, descriptor, engine);

    const [, sent] = directorConfig.mock.calls[0] as unknown as [unknown, { global: { resolution: string } }];

    expect(sent.global.resolution).toBe('1080p');
    expect(descriptor.global.resolution).toBe('4k');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('rendering at 1080p'));
    warn.mockRestore();
  });
});

describe('React Native entry and the Node WOFF2 decoder', () => {
  it('does not reference wawoff2 from the built React Native entry', () => {
    const built = fs.readFileSync(fileURLToPath(new URL('../dist/reactnative.js', import.meta.url)), 'utf8');

    expect(built).not.toContain('wawoff2');
  });

  it('lowers a declared 4k to 1080p, with the warning, when libopenh264 cannot open the frame (cinema 21:9, 4:1)', async () => {
    const engine = { run: vi.fn(), probe: vi.fn(), cancel: vi.fn() };
    const config = {
      supportedResolutions: ['720p', '1080p', '4k'],
      codecConfig: { videoCodec: 'libopenh264' },
    } as never;

    for (const global of [{ orientation: 'cinema' }, { aspect: '4:1' }]) {
      directorConfig.mockClear();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      await compileReactNative(config, { global: { resolution: '4k' as const, ...global }, sections: [] }, engine);

      const [, sent] = directorConfig.mock.calls[0] as unknown as [unknown, { global: { resolution: string } }];

      expect(sent.global.resolution).toBe('1080p');
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/resolution_downgraded.*(5040x2160|8640x2160).*1080p/));
      warn.mockRestore();
    }
  });

  it('says 4k is not enabled (not that the encoder cannot open it) when 4k was not declared, even for a wide frame', async () => {
    directorConfig.mockClear();
    const engine = { run: vi.fn(), probe: vi.fn(), cancel: vi.fn() };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await compileReactNative(
      { codecConfig: { videoCodec: 'libopenh264' } },
      { global: { resolution: '4k' as const, orientation: 'cinema' }, sections: [] },
      engine
    );

    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/not available on device yet; rendering at 1080p/));
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('encoder opens'));
    warn.mockRestore();
  });

  it('lowers a declared 4k for a custom 4:1 aspect, read as the frame renders (effectiveOrientation)', async () => {
    directorConfig.mockClear();
    const engine = { run: vi.fn(), probe: vi.fn(), cancel: vi.fn() };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await compileReactNative(
      { supportedResolutions: ['720p', '1080p', '4k'], codecConfig: { videoCodec: 'libopenh264' } },
      { global: { resolution: '4k' as const, aspect: '4:1' }, sections: [] },
      engine
    );

    const [, sent] = directorConfig.mock.calls[0] as unknown as [unknown, { global: { resolution: string } }];

    expect(sent.global.resolution).toBe('1080p');
    warn.mockRestore();
  });

  it('keeps a declared 4k for a frame libopenh264 opens, and for another encoder', async () => {
    const engine = { run: vi.fn(), probe: vi.fn(), cancel: vi.fn() };

    for (const codec of ['libopenh264', 'h264_videotoolbox']) {
      directorConfig.mockClear();
      const global = { resolution: '4k' as const, orientation: codec === 'libopenh264' ? 'feed' : 'cinema' };

      await compileReactNative(
        { supportedResolutions: ['720p', '1080p', '4k'], codecConfig: { videoCodec: codec } } as never,
        { global, sections: [] },
        engine
      );

      const [, sent] = directorConfig.mock.calls[0] as unknown as [unknown, { global: { resolution: string } }];

      expect(sent.global.resolution).toBe('4k');
    }
  });

  it('keeps two overlapping compiles with different lists apart', async () => {
    directorConfig.mockClear();
    const engine = { run: vi.fn(), probe: vi.fn(), cancel: vi.fn() };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const asked = { global: { resolution: '4k' as const }, sections: [] };
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    // A (declares 4k) is held inside its render while B (declares nothing) compiles and ends.
    constructResult.run = async () => {
      await gate;

      return '/device/a.mp4';
    };
    const a = compileReactNative({ supportedResolutions: ['720p', '1080p', '4k'] }, asked, engine);

    constructResult.run = async () => '/device/b.mp4';
    await compileReactNative({}, asked, engine);
    release();
    await a;
    constructResult.run = async () => '/device/out.mp4';

    const sent = directorConfig.mock.calls.map(
      ([, forDirector]) => (forDirector as { global: { resolution: string } }).global.resolution
    );

    expect(sent).toEqual(['4k', '1080p']);
    warn.mockRestore();
  });

  it('reports the stopped render and detaches its progress callback before the next compile', async () => {
    const engine = { run: vi.fn(), probe: vi.fn(), cancel: vi.fn() };
    const progress = vi.fn();
    const render = vi.spyOn(constructResult, 'run');
    const events = () => container.resolve<AbstractEventManager>('eventManager').connect();

    try {
      render.mockImplementationOnce(async () => {
        events().emit('compilation-progress', 0.25);
        events().emit('task-stopped', new Error('encoder stopped'));

        return null;
      });
      await expect(compileReactNative({}, { sections: [] }, engine, progress)).rejects.toMatchObject({
        kind: 'engine',
        message: 'encoder stopped',
      });
      render.mockImplementationOnce(async () => {
        events().emit('compilation-progress', 1);

        return '/device/out.mp4';
      });
      await compileReactNative({}, { sections: [] }, engine);
      expect(progress.mock.calls).toEqual([[0.25]]);
    } finally {
      render.mockRestore();
    }
  });

  it('types its failures: a render error is an engine error, a refused template a validation one', async () => {
    const engine = { run: vi.fn(), probe: vi.fn(), cancel: vi.fn() };

    constructResult.run = async () => {
      throw new Error('[OpenH264] Error:WelsInitEncoderExt() failed: encoder not found, missing params');
    };
    await expect(compileReactNative({}, { sections: [] }, engine)).rejects.toMatchObject({
      kind: 'engine',
      message: expect.stringContaining('WelsInitEncoderExt'),
    });
    constructResult.run = async () => '/device/out.mp4';

    await expect(compileReactNative({}, { sections: 'nope' } as never, engine)).rejects.toMatchObject({
      kind: 'validation',
      message: expect.stringContaining('Template validation failed'),
    });
  });

  it('renders a 4k template at 4k when the host declares it for that compile only', async () => {
    directorConfig.mockClear();
    const engine = { run: vi.fn(), probe: vi.fn(), cancel: vi.fn() };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const descriptor = { global: { resolution: '4k' as const }, sections: [] };

    await compileReactNative({ supportedResolutions: ['720p', '1080p', '4k'] }, descriptor, engine);
    await compileReactNative({}, descriptor, engine);

    const sent = directorConfig.mock.calls.map(
      ([, forDirector]) => (forDirector as { global: { resolution: string } }).global.resolution
    );

    expect(sent).toEqual(['4k', '1080p']);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
