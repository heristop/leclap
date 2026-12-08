import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { CaptureError, launchCaptureBrowser } from '@/services/capture';

const stubBrowser = { newContext: vi.fn(), close: vi.fn(async () => undefined) };

describe('launchCaptureBrowser', () => {
  it('capture_playwright_missing: names the install command when Playwright cannot be loaded', async () => {
    const attempt = launchCaptureBrowser({
      load: async () => {
        throw new Error("Cannot find module 'playwright-core'");
      },
    });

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

    await expect(launchCaptureBrowser({ load: async () => ({ chromium: { launch } }) })).rejects.toMatchObject({
      code: 'capture_browser_missing',
      message: 'Playwright is installed but Chromium is not: npx playwright-core install chromium',
    });
  });

  it('lets any other launch failure through', async () => {
    const launch = vi.fn(async () => {
      throw new Error('boom');
    });

    await expect(launchCaptureBrowser({ load: async () => ({ chromium: { launch } }) })).rejects.toThrow('boom');
  });

  it('resolves from the project first', async () => {
    const project = mkdtempSync(path.join(tmpdir(), 'capture-launch-'));
    const pkg = path.join(project, 'node_modules', 'playwright-core');

    mkdirSync(pkg, { recursive: true });
    writeFileSync(path.join(project, 'package.json'), '{"name":"project"}');
    writeFileSync(path.join(pkg, 'package.json'), '{"name":"playwright-core","main":"index.js"}');
    writeFileSync(
      path.join(pkg, 'index.js'),
      'exports.chromium = { launch: async (options) => ({ fromProject: true, options }) };'
    );

    const browser = await launchCaptureBrowser({ resolveFrom: project });

    expect(browser).toMatchObject({ fromProject: true });
  });

  it('without allowHosts it launches without a proxy', async () => {
    const launch = vi.fn(async () => stubBrowser);

    await launchCaptureBrowser({ load: async () => ({ chromium: { launch } }) });

    expect(launch).toHaveBeenCalledWith({});
  });

  it('with allowHosts it routes the browser through the host proxy, closed with the browser', async () => {
    const launch = vi.fn(async () => stubBrowser);
    const browser = await launchCaptureBrowser({
      allowHosts: ['localhost'],
      load: async () => ({ chromium: { launch } }),
    });
    const args: string[] = (launch.mock.calls[0] as unknown as [{ args: string[] }])[0].args;

    expect(args).toEqual([
      expect.stringMatching(/^--proxy-server=http:\/\/127\.0\.0\.1:\d+$/),
      '--proxy-bypass-list=<-loopback>',
    ]);
    expect(browser.guard?.allowsHost('localhost')).toBe(true);

    await browser.close();

    expect(stubBrowser.close).toHaveBeenCalled();
  });
});
