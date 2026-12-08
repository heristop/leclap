// The host guard on a real Chromium: a capture allowed on `localhost` must not load anything from `127.0.0.1`,
// however the page reaches for it. Skipped, with the reason printed, when no Chromium is installed.
import { existsSync, mkdtempSync } from 'node:fs';
import { createHash } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchCaptureBrowser, recordEvidence, type BrowserLike, type FlowContext } from '@/services/capture';

function chromiumInstalled(): string | null {
  try {
    const found = createRequire(import.meta.url)('playwright-core').chromium.executablePath() as string;

    return existsSync(found) ? found : null;
  } catch {
    return null;
  }
}

const installed = chromiumInstalled();

describe.runIf(!installed)('the capture host guard', () => {
  it('is skipped: no Chromium installed (npx playwright-core install chromium)', () => {
    expect(installed).toBeNull();
  });
});

describe.skipIf(!installed)('the capture host guard, on a real Chromium', () => {
  const hitsOther: string[] = [];
  const hitsAllowed: string[] = [];
  let allowed: http.Server;
  let other: http.Server;
  let allowedUrl = '';
  let otherUrl = '';
  let browser: BrowserLike;

  beforeAll(async () => {
    other = http.createServer((req, res) => {
      hitsOther.push(req.url ?? '');
      res.end('other');
    });
    other.on('upgrade', (req, socket) => {
      hitsOther.push(`upgrade ${req.url}`);
      socket.destroy();
    });
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
    otherUrl = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;

    allowed = http.createServer((req, res) => {
      hitsAllowed.push(req.url ?? '');

      if (req.url === '/redirect') {
        res.writeHead(302, { location: `${otherUrl}/redirected` });
        res.end();

        return;
      }

      res.setHeader('content-type', 'text/html');
      res.end(
        {
          '/ws': `<script>new WebSocket('ws://${otherUrl.slice(7)}/socket')</script>ws`,
          '/relay': `<script>new WebSocket('ws://localhost:' + location.port + '/socket').onopen = () => fetch('/opened')</script>relay`,
          '/fetch': `<script>fetch('${otherUrl}/fetched').catch(() => {})</script>fetch`,
        }[req.url ?? ''] ?? 'home'
      );
    });
    // A minimal WebSocket handshake: an allowed ws:// relay goes through the proxy's CONNECT path (Vite HMR does).
    allowed.on('upgrade', (req, socket) => {
      const accept = createHash('sha1')
        .update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest('base64');

      socket.write(
        `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`
      );
    });
    await new Promise<void>((resolve) => allowed.listen(0, '127.0.0.1', resolve));
    allowedUrl = `http://localhost:${(allowed.address() as AddressInfo).port}`;

    browser = await launchCaptureBrowser({ allowHosts: ['localhost'] });
  }, 60_000);

  afterAll(async () => {
    await browser.close();
    allowed.close();
    other.close();
  });

  function run(flow: (ctx: FlowContext) => Promise<void>) {
    hitsOther.length = 0;

    return recordEvidence({
      browser,
      side: 'after',
      baseUrl: allowedUrl,
      viewports: [{ name: 'desktop', width: 320, height: 240 }],
      flow,
      rawDir: path.join(mkdtempSync(path.join(tmpdir(), 'capture-hosts-')), 'raw'),
      allowHosts: ['localhost'],
      actionTimeoutMs: 5000,
    });
  }

  it('records a page on the allowed host', async () => {
    const [side] = await run(async ({ page }) => {
      await page.goto('/');
    });

    expect(side.video).toMatch(/desktop-after\.webm$/);
  }, 60_000);

  it('lets a WebSocket to the allowed host through', async () => {
    hitsAllowed.length = 0;

    await run(async ({ page }) => {
      await page.goto('/relay');
      await page.waitForTimeout(1000);
    });

    expect(hitsAllowed).toContain('/opened');
  }, 60_000);

  it('refuses a 302 from the allowed host to the other one', async () => {
    await expect(
      run(async ({ page }) => {
        await page.goto('/redirect');
      })
    ).rejects.toMatchObject({
      code: 'capture_host_refused',
    });
    expect(hitsOther).toEqual([]);
  }, 60_000);

  it('refuses window.open to the other host', async () => {
    const flow = async ({ page }: FlowContext) => {
      await page.goto('/');
      await (page as unknown as { evaluate(fn: (url: string) => void, url: string): Promise<void> }).evaluate((url) => {
        window.open(url);
      }, `${otherUrl}/popup`);
      await page.waitForTimeout(1000);
    };

    await expect(run(flow)).rejects.toMatchObject({ code: 'capture_host_refused' });
    expect(hitsOther).toEqual([]);
  }, 60_000);

  it('refuses a WebSocket to the other host', async () => {
    const flow = async ({ page }: FlowContext) => {
      await page.goto('/ws');
      await page.waitForTimeout(1000);
    };

    await expect(run(flow)).rejects.toMatchObject({ code: 'capture_host_refused' });
    expect(hitsOther).toEqual([]);
  }, 60_000);

  it('refuses a subresource fetch to the other host by IP literal', async () => {
    const flow = async ({ page }: FlowContext) => {
      await page.goto('/fetch');
      await page.waitForTimeout(1000);
    };

    await expect(run(flow)).rejects.toMatchObject({ code: 'capture_host_refused' });
    expect(hitsOther).toEqual([]);
  }, 60_000);

  it('refuses page.goto of a file: URL', async () => {
    await expect(
      run(async ({ page }) => {
        await page.goto('file:///etc/hosts');
      })
    ).rejects.toMatchObject({
      code: 'capture_host_refused',
    });
    expect(hitsOther).toEqual([]);
  }, 60_000);
});
