import { chromium } from '@playwright/test';
const [base, path, mode] = process.argv.slice(2);
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 412, height: 823 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
if (mode === 'throttle') {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 });
}
await page.addInitScript(() => {
  window.__l = [];
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__l.push([Math.round(e.startTime), e.size, (e.element?.tagName ?? '?') + ':' + (e.element?.textContent ?? '').slice(0, 24)]); }).observe({ type: 'largest-contentful-paint', buffered: true });
  document.addEventListener('DOMContentLoaded', () => { const root = document.getElementById('root'); const first = root.firstElementChild; new MutationObserver(() => { if (root.firstElementChild !== first && !window.__mount) window.__mount = Math.round(performance.now()); }).observe(root, { childList: true }); });
});
await page.goto(base + path, { waitUntil: 'load', timeout: 120000 });
await page.waitForTimeout(4000);
console.log(path, mode, JSON.stringify(await page.evaluate(() => ({ fcp: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime), mount: window.__mount, lcp: window.__l }))));
await browser.close();
