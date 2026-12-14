// The example skill's step-focus measurement: pure rect maths, the focus log applied to a content file, the frame
// times verify-focus samples, and the locator settle on a real Chromium (skipped when none is installed).
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const skill = path.resolve(import.meta.dirname, '../../examples/agentic-pr-video/evidence-skill');
const fixture = pathToFileURL(path.join(skill, 'focus-fixture/index.html')).href;

type Rect = { x: number; y: number; w: number; h: number };
type Box = { x: number; y: number; width: number; height: number };

const measure = (await import(pathToFileURL(path.join(skill, 'measure-focus.mjs')).href)) as {
  focusRect(
    box: Box,
    options?: { padding?: number; scale?: number; capture?: { width: number; height: number } }
  ): Rect;
  settledBox(locator: unknown, page: unknown, options?: { timeoutMs?: number; frames?: number }): Promise<Box>;
  createFocusLog(file: string): {
    measure(viewport: string, step: number, locator: unknown, page: unknown, options?: object): Promise<Rect>;
    clear(viewport: string, step: number): void;
    save(): void;
  };
};
const apply = (await import(pathToFileURL(path.join(skill, 'apply-focus.mjs')).href)) as {
  applyFocus(content: any, log: Record<string, Record<string, Rect | null>>): any;
};
const verify = (await import(pathToFileURL(path.join(skill, 'verify-focus.mjs')).href)) as {
  frameTimes(viewport: any, step: number, options?: { ramp?: number }): { settled: number; beforeNext: number };
};

describe('focusRect', () => {
  const desktop = { x: 416, y: 117.5, width: 448, height: 485 };
  const mobile = { x: 0, y: 373, width: 390, height: 471 };

  it('pads, rounds outwards and clips the desktop panel', () => {
    expect(measure.focusRect(desktop, { capture: { width: 1280, height: 720 } })).toEqual({
      x: 408,
      y: 109,
      w: 464,
      h: 502,
    });
  });

  it('clips the mobile bottom sheet to the recording edges', () => {
    expect(measure.focusRect(mobile, { capture: { width: 390, height: 844 } })).toEqual({
      x: 0,
      y: 365,
      w: 390,
      h: 479,
    });
  });

  it('scales a 780x1688 recording of the mobile fixture', () => {
    expect(measure.focusRect(mobile, { scale: 2, capture: { width: 780, height: 1688 } })).toEqual({
      x: 0,
      y: 730,
      w: 780,
      h: 958,
    });
  });

  it('rounds fractional boxes outwards', () => {
    expect(measure.focusRect({ x: 10.2, y: 20.7, width: 30.2, height: 10.2 }, { padding: 0 })).toEqual({
      x: 10,
      y: 20,
      w: 31,
      h: 11,
    });
  });

  it('takes a custom padding', () => {
    expect(measure.focusRect({ x: 100, y: 100, width: 50, height: 40 }, { padding: 20 })).toEqual({
      x: 80,
      y: 80,
      w: 90,
      h: 80,
    });
  });

  it('rejects a box that is off the recording', () => {
    expect(() =>
      measure.focusRect({ x: 2000, y: 10, width: 50, height: 50 }, { capture: { width: 1280, height: 720 } })
    ).toThrow(/off-screen/);
  });
});

describe('applyFocus', () => {
  const content = () => ({
    ticket: 'PR #1',
    viewports: [
      {
        name: 'desktop',
        mode: 'walkthrough',
        steps: [
          { at: 0.5, text: 'one', focus: { x: 1, y: 1, w: 5, h: 5 } },
          { at: 2, text: 'two' },
        ],
        sides: [{ capture: 'raw/before.mp4', trim: 1.2, cursor: 'raw/before.cursor.json' }],
      },
      { name: 'mobile', steps: [{ at: 1, text: 'm', focus: { x: 9, y: 9, w: 9, h: 9 } }], sides: [] },
    ],
  });
  const rect = { x: 408, y: 109, w: 464, h: 502 };

  it('sets a focus', () => {
    expect(apply.applyFocus(content(), { desktop: { '1': rect } }).viewports[0].steps[1].focus).toEqual(rect);
  });

  it('clears a focus on null', () => {
    const next = apply.applyFocus(content(), { desktop: { '0': null } });

    expect(next.viewports[0].steps[0]).toEqual({ at: 0.5, text: 'one' });
  });

  it('rejects an unknown step', () => {
    expect(() => apply.applyFocus(content(), { desktop: { '5': rect } })).toThrow(/step 5/);
  });

  it('rejects an unknown viewport', () => {
    expect(() => apply.applyFocus(content(), { tablet: { '0': rect } })).toThrow(/tablet/);
  });

  it('keeps timing, text, cursor and other viewports', () => {
    const before = content();
    const next = apply.applyFocus(before, { desktop: { '1': rect } });

    expect(next.viewports[0].sides).toEqual(before.viewports[0].sides);
    expect(next.viewports[0].steps.map((s: any) => [s.at, s.text])).toEqual([
      [0.5, 'one'],
      [2, 'two'],
    ]);
    expect(next.viewports[1]).toEqual(before.viewports[1]);
    expect(before).toEqual(content());
  });

  it('is idempotent', () => {
    const once = apply.applyFocus(content(), { desktop: { '0': null, '1': rect } });

    expect(apply.applyFocus(once, { desktop: { '0': null, '1': rect } })).toEqual(once);
  });
});

describe('frameTimes', () => {
  const viewport = {
    name: 'desktop',
    clipSeconds: 6,
    steps: [
      { at: 0.5, text: 'a' },
      { at: 2.5, text: 'b' },
    ],
    sides: [{ capture: 'raw/before.mp4', trim: 1.2 }],
  };

  it('samples after the ramp and just before the next step', () => {
    const times = verify.frameTimes(viewport, 0);

    expect(times.settled).toBeCloseTo(1.2 + 0.5 + 0.3);
    expect(times.beforeNext).toBeCloseTo(1.2 + 2.5 - 0.05);
  });

  it('ends the last step before the clip ends', () => {
    expect(verify.frameTimes(viewport, 1, { ramp: 0.4 }).beforeNext).toBeCloseTo(1.2 + 6 - 0.05);
  });

  it('treats a missing trim as zero', () => {
    const bare = { ...viewport, sides: [{ capture: 'x.mp4' }] };

    expect(verify.frameTimes(bare, 0).settled).toBeCloseTo(0.8);
  });
});

function chromiumPath(): string | null {
  try {
    const require = createRequire(
      path.resolve(import.meta.dirname, '../../packages/ffmpeg-video-composer/package.json')
    );
    const found = require('playwright-core').chromium.executablePath() as string;

    return existsSync(found) ? found : null;
  } catch {
    return null;
  }
}

const installed = chromiumPath();

describe.runIf(!installed)('the settled locator', () => {
  it('is skipped: no Chromium installed (npx playwright-core install chromium)', () => {
    expect(installed).toBeNull();
  });
});

describe.skipIf(!installed)('the settled locator, on a real Chromium', () => {
  let browser: any;

  async function open(width: number, height: number, url = fixture) {
    const page = await browser.newPage({ viewport: { width, height } });

    await page.goto(url);
    await page.getByText('Order 6').waitFor();

    return page;
  }

  beforeAll(async () => {
    const require = createRequire(
      path.resolve(import.meta.dirname, '../../packages/ffmpeg-video-composer/package.json')
    );

    browser = await require('playwright-core').chromium.launch();
  });

  afterAll(async () => {
    await browser?.close();
  });

  it('settles the desktop panel after the delayed transition', async () => {
    const page = await open(1280, 720);
    const box = await measure.settledBox(page.getByRole('region', { name: 'History' }), page);

    expect(box).toEqual({ x: 416, y: 117.5, width: 448, height: 485 });
    expect(measure.focusRect(box, { capture: { width: 1280, height: 720 } })).toEqual({
      x: 408,
      y: 109,
      w: 464,
      h: 502,
    });
    await page.close();
  });

  it('settles the mobile bottom sheet', async () => {
    const page = await open(390, 844);
    const box = await measure.settledBox(page.getByRole('region', { name: 'History' }), page);

    expect(box).toEqual({ x: 0, y: 373, width: 390, height: 471 });
    await page.close();
  });

  it('rejects the full-screen wrapper and points at the visible panel', async () => {
    const page = await open(1280, 720);

    await expect(measure.settledBox(page.getByRole('dialog'), page)).rejects.toThrow(
      /fills the viewport.*visible panel/
    );
    await page.close();
  });

  it('rejects a missing target', async () => {
    const page = await open(1280, 720);

    await expect(measure.settledBox(page.locator('#nope'), page, { timeoutMs: 400 })).rejects.toThrow(
      /no visible element matches/
    );
    await page.close();
  });

  it('rejects an ambiguous target', async () => {
    const page = await open(1280, 720);

    await expect(measure.settledBox(page.getByText(/^Order \d$/), page)).rejects.toThrow(/matches \d+ elements/);
    await page.close();
  });

  it('rejects a target that keeps moving', async () => {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });

    await page.setContent(
      `<div id="m" style="position:absolute;width:50px;height:50px"></div>
       <script>const e=document.getElementById('m');(function f(t){e.style.left=(t/5)%400+'px';requestAnimationFrame(f)})(0)</script>`
    );
    await expect(measure.settledBox(page.locator('#m'), page, { timeoutMs: 800 })).rejects.toThrow(/did not settle/);
    await page.close();
  });

  it('logs measured and cleared steps, merging the file', async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'focus-log-')), 'focus.json');

    writeFileSync(file, JSON.stringify({ tablet: { '0': { x: 1, y: 1, w: 2, h: 2 } } }));

    const page = await open(1280, 720);
    const log = measure.createFocusLog(file);

    await log.measure('desktop', 1, page.getByRole('region', { name: 'History' }), page);
    log.clear('desktop', 2);
    log.save();
    await page.close();

    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      tablet: { '0': { x: 1, y: 1, w: 2, h: 2 } },
      desktop: { '1': { x: 408, y: 109, w: 464, h: 502 }, '2': null },
    });
  });
});
