import 'reflect-metadata';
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
vi.mock('@/director/TemplateDirector', () => ({
  default: class {
    config = directorConfig;
    construct = async () => '/device/out.mp4';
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

  // The device encoders are not capability-checked for 1080p yet: it renders at 720p, with a warning.
  it('renders a 1080p template at 720p and says so', async () => {
    const engine = { run: vi.fn(), probe: vi.fn(), cancel: vi.fn() };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const descriptor = { global: { resolution: '1080p' as const }, sections: [] };

    await compileReactNative({}, descriptor, engine);

    const [, sent] = directorConfig.mock.calls[0] as unknown as [unknown, { global: { resolution: string } }];

    expect(sent.global.resolution).toBe('720p');
    expect(descriptor.global.resolution).toBe('1080p');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('resolution_downgraded'));
    warn.mockRestore();
  });
});

describe('React Native entry and the Node WOFF2 decoder', () => {
  it('does not reference wawoff2 from the built React Native entry', () => {
    const built = fs.readFileSync(fileURLToPath(new URL('../dist/reactnative.js', import.meta.url)), 'utf8');

    expect(built).not.toContain('wawoff2');
  });
});
