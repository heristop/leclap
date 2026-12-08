// The only file that loads Playwright. It comes from the project being captured, never from the engine's own
// dependencies: `playwright-core`, `playwright` or `@playwright/test`, in that order, then a bare import.
import { createRequire } from 'node:module';
import path from 'node:path';
import { CaptureError } from './errors';
import { createHostGuard } from './host-guard';
import { startHostProxy } from './host-proxy';
import type { BrowserLike, ChromiumLike } from './types';

const CANDIDATES = ['playwright-core', 'playwright', '@playwright/test'];
const MISSING_PLAYWRIGHT =
  'capture needs Playwright in this project: npm i -D playwright-core && npx playwright-core install chromium (an installed @playwright/test works too)';
const MISSING_BROWSER = 'Playwright is installed but Chromium is not: npx playwright-core install chromium';

type Loaded = { chromium: ChromiumLike };

export interface LaunchOptions {
  /** Enforced at the network layer when given: every other host is refused. */
  allowHosts?: string[];
  /** Where Playwright is resolved from (its `package.json`'s directory). Default `process.cwd()`. */
  resolveFrom?: string;
}

/** Test seams, kept off the public options (and the published declarations). */
export interface LaunchSeams {
  /** Replaces the loader. */
  load?: (resolveFrom: string) => Promise<Loaded>;
  /** Replaces `createRequire`, to pin what the project resolves. */
  makeRequire?: typeof createRequire;
}

function chromiumOf(mod: unknown): ChromiumLike | null {
  const found = mod as { chromium?: ChromiumLike; default?: { chromium?: ChromiumLike } } | null;

  return found?.chromium ?? found?.default?.chromium ?? null;
}

async function loadPlaywright(resolveFrom: string, makeRequire: typeof createRequire = createRequire): Promise<Loaded> {
  const project = makeRequire(path.join(resolveFrom, 'package.json'));

  for (const name of CANDIDATES) {
    try {
      const chromium = chromiumOf(project(project.resolve(name)));

      if (chromium) return { chromium };
    } catch {
      // Not installed in the project: try the next candidate.
    }
  }

  // A variable specifier keeps bundlers and the type checker from resolving it: Playwright is optional.
  const bare = 'playwright-core';
  const chromium = chromiumOf(await import(bare));

  if (!chromium) throw new Error('playwright-core has no chromium');

  return { chromium };
}

async function loadChromium(seams: LaunchSeams, resolveFrom: string): Promise<ChromiumLike> {
  try {
    return (await (seams.load ?? ((from) => loadPlaywright(from, seams.makeRequire)))(resolveFrom)).chromium;
  } catch {
    throw new CaptureError('capture_playwright_missing', MISSING_PLAYWRIGHT);
  }
}

/**
 * Launches Chromium for a capture. With `allowHosts` the browser sends every request, redirect hop, popup, worker and
 * WebSocket through a local proxy that forwards to those hosts only (Chromium's own loopback exemption is removed, so
 * `localhost` and `127.0.0.1` are told apart). The caller closes the browser, which stops the proxy.
 */
export function launchCaptureBrowser(options: LaunchOptions = {}): Promise<BrowserLike> {
  return launchWithSeams(options, {});
}

/** `launchCaptureBrowser` with its test seams: not part of the public entry. */
export async function launchWithSeams(options: LaunchOptions, seams: LaunchSeams): Promise<BrowserLike> {
  const chromium = await loadChromium(seams, options.resolveFrom ?? process.cwd());

  if (!options.allowHosts) return launchBrowser(chromium, {});

  const guard = createHostGuard(options.allowHosts);
  const proxy = await startHostProxy(guard);
  const args = [
    `--proxy-server=http://127.0.0.1:${proxy.port}`,
    '--proxy-bypass-list=<-loopback>',
    // WebRTC sends UDP around an HTTP proxy: only proxied traffic may leave.
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  ];

  try {
    const browser = await launchBrowser(chromium, { args });

    // The proxy ends with the browser, however the browser ends.
    browser.on?.('disconnected', () => {
      proxy.close().catch(noop);
    });

    return {
      newContext: (contextOptions) => browser.newContext(contextOptions),
      close: async () => {
        try {
          await browser.close();
        } finally {
          await proxy.close();
        }
      },
      guard,
    };
  } catch (error) {
    await proxy.close();

    throw error;
  }
}

function noop(): void {
  // The proxy is already closed.
}

async function launchBrowser(chromium: ChromiumLike, launchOptions: { args?: string[] }): Promise<BrowserLike> {
  try {
    return await chromium.launch(launchOptions);
  } catch (error) {
    if (error instanceof Error && error.message.includes("Executable doesn't exist")) {
      throw new CaptureError('capture_browser_missing', MISSING_BROWSER);
    }

    throw error;
  }
}
