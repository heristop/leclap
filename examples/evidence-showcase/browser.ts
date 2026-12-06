// The slice of Playwright the showcase scripts drive, resolved from apps/leclap-web (the repo's Playwright), and the
// one-at-a-time loop they run their steps in.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CursorPage } from '../evidence-ci/capture-cursor.mjs';
import type { Box, Size } from './rig-helpers.ts';

export interface Page extends CursorPage {
  goto(url: string): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  locator(selector: string): { first(): { boundingBox(): Promise<Box | null> } };
  mouse: {
    move(x: number, y: number): Promise<void>;
    down(): Promise<void>;
    up(): Promise<void>;
    click(x: number, y: number, options?: { delay?: number }): Promise<void>;
  };
  keyboard: { type(text: string, options?: { delay?: number }): Promise<void> };
  video(): { path(): Promise<string> } | null;
  setContent(html: string): Promise<void>;
  screenshot(options: { path: string; omitBackground?: boolean }): Promise<unknown>;
  close(): Promise<void>;
}

export interface Context {
  newPage(): Promise<Page>;
  close(): Promise<void>;
}

export interface Browser {
  newContext(options: { viewport: Size; recordVideo?: { dir: string; size: Size } }): Promise<Context>;
  newPage(options: { viewport: Size }): Promise<Page>;
  close(): Promise<void>;
}

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(path.join(repo, 'apps/leclap-web/package.json'));

export const chromium = (require('@playwright/test') as { chromium: { launch(): Promise<Browser> } }).chromium;

/** Runs `step` on each item, one after the other: the captures are timed, so nothing runs in parallel. */
export async function inSequence<T>(items: readonly T[], step: (item: T, index: number) => Promise<void>) {
  await items.reduce<Promise<void>>(
    (previous, item, index) => previous.then(() => step(item, index)),
    Promise.resolve()
  );
}
