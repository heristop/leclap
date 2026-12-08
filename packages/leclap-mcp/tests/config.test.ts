import 'reflect-metadata';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig, startupWarnings } from '../src/config.js';

const ENV_KEYS = [
  'LECLAP_MCP_OUTPUT_DIR',
  'LECLAP_MCP_MEDIA_DIR',
  'LECLAP_MCP_RENDER_TIMEOUT_MS',
  'LECLAP_MCP_ALLOW_REMOTION',
  'LECLAP_MCP_REMOTION_ENTRY',
  'LECLAP_MCP_REMOTION_BROWSER',
  'LECLAP_MCP_EFFECT_CATALOG',
  'LECLAP_MCP_EFFECT_CACHE_MAX_BYTES',
  'LECLAP_MCP_ALLOW_NETWORK',
  'LECLAP_MCP_ALLOW_CAPTURE',
  'LECLAP_MCP_CAPTURE_HOSTS',
] as const;

describe('loadConfig', () => {
  let saved: Record<string, string | undefined>;

  beforeEach(() => {
    saved = {};
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      const value = saved[key];
      if (value === undefined) {
        delete process.env[key];
        continue;
      }
      process.env[key] = value;
    }
  });

  it('falls back to defaults when nothing is provided', () => {
    const config = loadConfig([]);

    expect(config.outputDir).toBe(path.join(os.homedir(), '.leclap', 'renders'));
    expect(config.mediaDir).toBe(path.join(os.homedir(), '.leclap', 'media'));
    expect(config.renderTimeoutMs).toBe(600_000);
  });

  it('trusts raw filters only when explicitly opted in', () => {
    expect(loadConfig([]).allowRawFilters).toBe(false);
    expect(loadConfig(['--allow-raw-filters']).allowRawFilters).toBe(true);
    expect(loadConfig(['--allow-raw-filters=false']).allowRawFilters).toBe(false);

    process.env.LECLAP_MCP_ALLOW_RAW_FILTERS = '1';
    expect(loadConfig([]).allowRawFilters).toBe(true);
    delete process.env.LECLAP_MCP_ALLOW_RAW_FILTERS;
  });

  it('warns on stderr at startup when raw filters are trusted', () => {
    expect(startupWarnings(loadConfig([]))).toEqual([]);

    const [warning] = startupWarnings(loadConfig(['--allow-raw-filters']));

    expect(warning).toMatch(/allow-raw-filters/);
    expect(warning).toMatch(/trusted/);
  });

  it('keeps the network off unless the operator opts in', () => {
    expect(loadConfig([]).allowNetwork).toBe(false);
    expect(loadConfig(['--allow-network']).allowNetwork).toBe(true);
    expect(loadConfig(['--allow-network=false']).allowNetwork).toBe(false);

    process.env.LECLAP_MCP_ALLOW_NETWORK = '1';
    expect(loadConfig([]).allowNetwork).toBe(true);
  });

  it('keeps capture off unless the operator opts in', () => {
    expect(loadConfig([]).allowCapture).toBe(false);
    expect(loadConfig(['--allow-capture']).allowCapture).toBe(true);
    expect(loadConfig(['--allow-capture=false']).allowCapture).toBe(false);

    process.env.LECLAP_MCP_ALLOW_CAPTURE = '1';
    expect(loadConfig([]).allowCapture).toBe(true);
  });

  it('allows only the local hosts for a capture by default', () => {
    expect(loadConfig([]).captureHosts).toEqual(['localhost', '127.0.0.1', '[::1]']);
  });

  it('reads the capture hosts from the flag, then the env var, trimmed and lowercased', () => {
    process.env.LECLAP_MCP_CAPTURE_HOSTS = 'staging.example.com, Preview.Example.com';
    expect(loadConfig([]).captureHosts).toEqual(['staging.example.com', 'preview.example.com']);

    expect(loadConfig(['--capture-hosts', 'localhost,app.test']).captureHosts).toEqual(['localhost', 'app.test']);
    expect(loadConfig(['--capture-hosts=app.test']).captureHosts).toEqual(['app.test']);
  });

  it('falls back to the default capture hosts when the list is empty', () => {
    const defaults = ['localhost', '127.0.0.1', '[::1]'];

    expect(loadConfig(['--capture-hosts', '']).captureHosts).toEqual(defaults);
    expect(loadConfig(['--capture-hosts', ' , ,']).captureHosts).toEqual(defaults);

    process.env.LECLAP_MCP_CAPTURE_HOSTS = ' ';
    expect(loadConfig([]).captureHosts).toEqual(defaults);
  });

  it('writes a bare IPv6 host the way a URL does', () => {
    expect(loadConfig(['--capture-hosts', '::1,localhost']).captureHosts).toEqual(['[::1]', 'localhost']);
    expect(loadConfig(['--capture-hosts', '[::1]']).captureHosts).toEqual(['[::1]']);
  });

  it('warns at startup, naming the hosts, when capture is on', () => {
    expect(startupWarnings(loadConfig([]))).toEqual([]);

    const warnings = startupWarnings(loadConfig(['--allow-capture', '--capture-hosts', 'app.test']));

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/allow-capture/);
    expect(warnings[0]).toMatch(/app\.test/);
    expect(warnings[0]).toMatch(/every port/);
  });

  it.each(['--allow-remotion', '--remotion-entry', '--remotion-browser', '--effect-catalog'])(
    'rejects %s with the removal message and exit code 2',
    (flag) => {
      for (const argv of [[flag], [flag, 'value'], [`${flag}=value`, '--media-dir', '/tmp/m']]) {
        expect(() => loadConfig(argv)).toThrow(
          expect.objectContaining({
            name: 'RemovedOptionError',
            exitCode: 2,
            message: `Unknown option ${flag}: the Remotion backend was removed; see the "Animated cards (motion)" section at https://leclap.dev/doc/sections.`,
          })
        );
      }
    }
  );

  it('ignores the removed LECLAP_MCP_* env vars without crashing', () => {
    process.env.LECLAP_MCP_ALLOW_REMOTION = '1';
    process.env.LECLAP_MCP_REMOTION_ENTRY = '/tmp/entry.ts';
    process.env.LECLAP_MCP_REMOTION_BROWSER = '/tmp/chrome';
    process.env.LECLAP_MCP_EFFECT_CATALOG = '/tmp/catalog.json';
    process.env.LECLAP_MCP_EFFECT_CACHE_MAX_BYTES = '42';

    const config = loadConfig([]);

    expect(config).not.toHaveProperty('allowRemotion');
    expect(config).not.toHaveProperty('remotionEntry');
    expect(config).not.toHaveProperty('browserExecutable');
    expect(config).not.toHaveProperty('effectCatalogPath');
    expect(config).not.toHaveProperty('effectCacheMaxBytes');
  });

  it('reads values from env vars', () => {
    process.env.LECLAP_MCP_OUTPUT_DIR = '/tmp/env-out';
    process.env.LECLAP_MCP_MEDIA_DIR = '/tmp/env-media';
    process.env.LECLAP_MCP_RENDER_TIMEOUT_MS = '1234';

    const config = loadConfig([]);

    expect(config.outputDir).toBe('/tmp/env-out');
    expect(config.mediaDir).toBe('/tmp/env-media');
    expect(config.renderTimeoutMs).toBe(1234);
  });

  it('lets CLI flags override env vars', () => {
    process.env.LECLAP_MCP_OUTPUT_DIR = '/tmp/env-out';
    process.env.LECLAP_MCP_MEDIA_DIR = '/tmp/env-media';
    process.env.LECLAP_MCP_RENDER_TIMEOUT_MS = '1234';

    const config = loadConfig([
      '--output-dir',
      '/tmp/flag-out',
      '--media-dir=/tmp/flag-media',
      '--render-timeout-ms',
      '5000',
    ]);

    expect(config.outputDir).toBe('/tmp/flag-out');
    expect(config.mediaDir).toBe('/tmp/flag-media');
    expect(config.renderTimeoutMs).toBe(5000);
  });

  it('falls back to the default timeout on NaN or non-positive values', () => {
    expect(loadConfig(['--render-timeout-ms', 'not-a-number']).renderTimeoutMs).toBe(600_000);
    expect(loadConfig(['--render-timeout-ms', '0']).renderTimeoutMs).toBe(600_000);
    expect(loadConfig(['--render-timeout-ms', '-10']).renderTimeoutMs).toBe(600_000);
  });

  it('resolves relative dirs to absolute paths', () => {
    const config = loadConfig(['--output-dir', 'relative/out', '--media-dir', 'relative/media']);

    expect(config.outputDir).toBe(path.resolve('relative/out'));
    expect(config.mediaDir).toBe(path.resolve('relative/media'));
    expect(path.isAbsolute(config.outputDir)).toBe(true);
    expect(path.isAbsolute(config.mediaDir)).toBe(true);
  });
});

describe('loadConfig empty and oversized values', () => {
  let saved: Record<string, string | undefined>;

  beforeEach(() => {
    saved = {};
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      if (saved[key] !== undefined) process.env[key] = saved[key];
    }
  });

  it('treats an empty --media-dir as unset instead of the working directory', () => {
    const config = loadConfig(['node', 'server', '--media-dir', '']);

    expect(config.mediaDir).toBe(path.join(os.homedir(), '.leclap', 'media'));
  });

  it('treats an empty LECLAP_MCP_MEDIA_DIR as unset', () => {
    process.env.LECLAP_MCP_MEDIA_DIR = '';

    const config = loadConfig(['node', 'server']);

    expect(config.mediaDir).toBe(path.join(os.homedir(), '.leclap', 'media'));
  });

  it('does not let an empty flag override a valid environment value', () => {
    process.env.LECLAP_MCP_OUTPUT_DIR = '/srv/renders';

    const config = loadConfig(['node', 'server', '--output-dir', '']);

    expect(config.outputDir).toBe('/srv/renders');
  });

  it('falls back to the default timeout when the value exceeds the Node timer range', () => {
    const config = loadConfig(['node', 'server', '--render-timeout-ms', '3000000000']);

    expect(config.renderTimeoutMs).toBe(600_000);
  });
});
