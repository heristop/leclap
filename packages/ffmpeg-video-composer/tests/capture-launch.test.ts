import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { CaptureError } from '@/services/capture';
import { launchWithSeams } from '@/services/capture/launch';

const stubBrowser = { newContext: vi.fn(), close: vi.fn(async () => undefined) };

describe('launchCaptureBrowser', () => {
  it('capture_playwright_missing: names the install command when Playwright cannot be loaded', async () => {
    const attempt = launchWithSeams(
      {},
      {
        load: async () => {
          throw new Error("Cannot find module 'playwright-core'");
        },
      }
    );

    await expect(attempt).rejects.toMatchObject({
      name: 'CaptureError',
      code: 'capture_playwright_missing',
      message:
        'capture needs Playwright in this project: npm i -D playwright-core && npx playwright-core install chromium (an installed @playwright/test works too)',
    });
    await expect(attempt).rejects.toBeInstanceOf(CaptureError);
  });

  it('capture_browser_missing: names the install command when Chromium is not installed', async () => {
    const launch = vi.fn(async () => {
      throw new Error("browserType.launch: Executable doesn't exist at /x/chromium");
    });

    await expect(launchWithSeams({}, { load: async () => ({ chromium: { launch } }) })).rejects.toMatchObject({
      code: 'capture_browser_missing',
      message: 'Playwright is installed but Chromium is not: npx playwright-core install chromium',
    });
  });

  it('lets any other launch failure through', async () => {
    const launch = vi.fn(async () => {
      throw new Error('boom');
    });

    await expect(launchWithSeams({}, { load: async () => ({ chromium: { launch } }) })).rejects.toThrow('boom');
  });

  it('resolves from the project first, falling through the candidates', async () => {
    const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'capture-launch-')));
    const pkg = path.join(project, 'node_modules', '@playwright', 'test');

    mkdirSync(pkg, { recursive: true });
    writeFileSync(path.join(project, 'package.json'), '{"name":"project"}');
    writeFileSync(path.join(pkg, 'package.json'), '{"name":"@playwright/test","main":"index.js"}');
    writeFileSync(
      path.join(pkg, 'index.js'),
      'exports.chromium = { launch: async (options) => ({ fromProject: true, options }) };'
    );

    // Vitest's own resolution falls back to this repo's playwright-core: only what the project holds counts here.
    const projectOnly: typeof createRequire = (file) => {
      const real = createRequire(file);
      const pinned = Object.assign((id: string) => real(id), real, {
        resolve: Object.assign((id: string) => {
          const found = real.resolve(id);

          if (!found.startsWith(project)) throw new Error(`Cannot find module '${id}'`);

          return found;
        }, real.resolve),
      });

      return pinned as unknown as NodeJS.Require;
    };
    const browser = await launchWithSeams({ resolveFrom: project }, { makeRequire: projectOnly });

    expect(browser).toMatchObject({ fromProject: true });
  });

  it('without allowHosts it launches without a proxy', async () => {
    const launch = vi.fn(async () => stubBrowser);

    await launchWithSeams({}, { load: async () => ({ chromium: { launch } }) });

    expect(launch).toHaveBeenCalledWith({});
  });

  it('with allowHosts it routes the browser through the host proxy, closed with the browser', async () => {
    const launch = vi.fn(async () => stubBrowser);
    const browser = await launchWithSeams(
      { allowHosts: ['localhost'] },
      { load: async () => ({ chromium: { launch } }) }
    );
    const args: string[] = (launch.mock.calls[0] as unknown as [{ args: string[] }])[0].args;

    expect(args).toEqual([
      expect.stringMatching(/^--proxy-server=http:\/\/127\.0\.0\.1:\d+$/),
      '--proxy-bypass-list=<-loopback>',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    ]);
    expect(browser.guard?.allowsHost('localhost')).toBe(true);

    await browser.close();

    expect(stubBrowser.close).toHaveBeenCalled();
  });

  it('stops the proxy when browser.close fails', async () => {
    const failing = { newContext: vi.fn(), close: vi.fn().mockRejectedValue(new Error('close failed')), on: vi.fn() };
    const launch = vi.fn(async () => failing);
    const browser = await launchWithSeams(
      { allowHosts: ['localhost'] },
      { load: async () => ({ chromium: { launch } }) }
    );
    const [flag] = (launch.mock.calls[0] as unknown as [{ args: string[] }])[0].args;
    const port = Number(flag.split(':').pop());

    await expect(browser.close()).rejects.toThrow('close failed');
    await expect(fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1000) })).rejects.toThrow();
  });

  it('stops the proxy when the browser disconnects', async () => {
    const listeners: Record<string, () => void> = {};
    const crashing = {
      newContext: vi.fn(),
      close: vi.fn(),
      on: (event: string, listener: () => void) => {
        listeners[event] = listener;
      },
    };
    const launch = vi.fn(async () => crashing);

    await launchWithSeams({ allowHosts: ['localhost'] }, { load: async () => ({ chromium: { launch } }) });

    const [flag] = (launch.mock.calls[0] as unknown as [{ args: string[] }])[0].args;
    const port = Number(flag.split(':').pop());

    listeners.disconnected();
    await expect(fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1000) })).rejects.toThrow();
  });
});
