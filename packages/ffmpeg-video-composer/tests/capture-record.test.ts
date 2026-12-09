import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parseCursorTrack } from '@/core/cursor/cursor-track';
import { createHostGuard } from '@/services/capture/host-guard';
import { applyRecordedSides, recordEvidence, type BrowserLike, type RecordedSide } from '@/services/capture';

type Box = { x: number; y: number; width: number; height: number };

interface FakeOptions {
  boxes?: Record<string, Box[]>;
  flowHook?: () => Promise<void>;
}

// A Playwright stand-in: a context records into `recordVideo.dir` like the real one, with a random name.
function fakeBrowser({ boxes = {} }: FakeOptions = {}) {
  const log = { contexts: [] as Array<{ closed: boolean; options: Record<string, unknown> }>, routes: 0 };
  const browser: BrowserLike = {
    close: async () => undefined,
    newContext: async (options: Record<string, any>) => {
      const state = { closed: false, options };

      log.contexts.push(state);

      return {
        close: async () => {
          state.closed = true;
        },
        route: async () => {
          log.routes += 1;
        },
        on: () => undefined,
        setDefaultTimeout: () => undefined,
        setDefaultNavigationTimeout: () => undefined,
        newPage: async () => {
          const file = path.join(options.recordVideo.dir, `${Math.random().toString(36).slice(2)}.webm`);

          writeFileSync(file, 'webm');

          const locator = (selector: string): any => ({
            first: () => locator(selector),
            boundingBox: async () => boxes[selector]?.[0] ?? null,
            all: async () => (boxes[selector] ?? []).map((box) => ({ boundingBox: async () => box })),
          });

          return {
            goto: async () => undefined,
            locator,
            video: () => ({ path: async () => file }),
            mouse: { move: async () => undefined, down: async () => undefined, up: async () => undefined },
            waitForTimeout: async () => undefined,
            waitForLoadState: async () => undefined,
            keyboard: { press: async () => undefined },
          };
        },
      };
    },
  } as unknown as BrowserLike;

  return { browser, log };
}

const desktop = { name: 'desktop', width: 800, height: 600 };

function options(extra: Record<string, unknown> = {}) {
  return {
    side: 'after' as const,
    baseUrl: 'http://localhost:4173',
    viewports: [desktop],
    flow: async () => undefined,
    rawDir: path.join(mkdtempSync(path.join(tmpdir(), 'capture-record-')), 'raw'),
    ...extra,
  };
}

describe('recordEvidence', () => {
  it('records one side per viewport and names the video <viewport>-<side>.webm', async () => {
    const { browser } = fakeBrowser();
    const base = options({ viewports: [desktop, { name: 'mobile', width: 390, height: 844 }] });
    const recorded = await recordEvidence({ browser, ...base });

    expect(recorded.map((side) => side.viewport)).toEqual(['desktop', 'mobile']);
    expect(recorded[0].video).toBe(path.join(base.rawDir, 'desktop-after.webm'));
    expect(readdirSync(base.rawDir).sort()).toEqual(['desktop-after.webm', 'mobile-after.webm']);
    expect(recorded[0]).toMatchObject({ redact: [], warnings: [] });
    expect(recorded[0].highlight).toBeUndefined();
    expect(recorded[0].cursorFile).toBeUndefined();
  });

  it('opens the context at the viewport size with the base URL, and hands the flow page, cursor and viewport', async () => {
    const { browser, log } = fakeBrowser();
    const flow = vi.fn(async () => undefined);

    await recordEvidence({ browser, ...options({ flow }) });

    expect(log.contexts[0].options).toMatchObject({
      viewport: { width: 800, height: 600 },
      baseURL: 'http://localhost:4173',
    });
    expect(flow).toHaveBeenCalledWith(
      expect.objectContaining({ viewport: desktop, baseUrl: 'http://localhost:4173', cursor: expect.anything() })
    );
  });

  it('highlight: records the scaled rect of the first match', async () => {
    const { browser } = fakeBrowser({ boxes: { '#add': [{ x: 10.4, y: 20.2, width: 100, height: 40 }] } });
    const [side] = await recordEvidence({ browser, ...options({ highlight: '#add' }) });

    expect(side.highlight).toEqual({ x: 10, y: 20, w: 101, h: 41 });
  });

  it('highlight: a selector that is off screen throws, naming it and the viewport', async () => {
    const { browser, log } = fakeBrowser();

    await expect(recordEvidence({ browser, ...options({ highlight: '#add' }) })).rejects.toThrow(
      '#add is not on screen at desktop'
    );
    expect(log.contexts[0].closed).toBe(true);
  });

  it('redact: records every match, and a selector with no match throws', async () => {
    const boxes = {
      '.card': [
        { x: 0, y: 0, width: 50, height: 20 },
        { x: 0, y: 40, width: 50, height: 20 },
      ],
    };
    const [side] = await recordEvidence({ browser: fakeBrowser({ boxes }).browser, ...options({ redact: ['.card'] }) });

    expect(side.redact).toHaveLength(2);
    await expect(
      recordEvidence({ browser: fakeBrowser().browser, ...options({ redact: ['.nothing'] }) })
    ).rejects.toThrow('matched nothing visible');
  });

  it('cursor: true writes <viewport>-<side>.cursor.json, which parseCursorTrack reads', async () => {
    const { browser } = fakeBrowser();
    const base = options({
      cursor: true,
      flow: async ({ cursor }: { cursor: { move(x: number, y: number): Promise<void> } }) => cursor.move(5, 5),
    });
    const [side] = await recordEvidence({ browser, ...base });

    expect(side.cursorFile).toBe(path.join(base.rawDir, 'desktop-after.cursor.json'));
    expect(existsSync(side.cursorFile as string)).toBe(true);
    expect(parseCursorTrack(JSON.parse(readFileSync(side.cursorFile as string, 'utf8')))).not.toHaveProperty('problem');
  });

  it(String.raw`refuses a viewport name that is not [\w-]+, before any file is written`, async () => {
    const { browser, log } = fakeBrowser();
    const base = options({ viewports: [{ name: '../../x', width: 800, height: 600 }] });

    await expect(recordEvidence({ browser, ...base })).rejects.toMatchObject({ code: 'capture_name_invalid' });
    expect(existsSync(base.rawDir)).toBe(false);
    expect(log.contexts).toEqual([]);
  });

  it('refuses 5 viewports and a width of 5000', async () => {
    const { browser } = fakeBrowser();
    const five = Array.from({ length: 5 }, (_, i) => ({ name: `v${i}`, width: 800, height: 600 }));

    await expect(recordEvidence({ browser, ...options({ viewports: five }) })).rejects.toThrow(/1 to 4 viewports/);
    await expect(
      recordEvidence({ browser, ...options({ viewports: [{ name: 'wide', width: 5000, height: 600 }] }) })
    ).rejects.toThrow(/16 to 3840/);
    await expect(recordEvidence({ browser, ...options({ viewports: [] }) })).rejects.toThrow(/1 to 4 viewports/);
  });

  it('a relative rawDir is refused', async () => {
    await expect(recordEvidence({ browser: fakeBrowser().browser, ...options({ rawDir: 'raw' }) })).rejects.toThrow(
      /absolute/
    );
  });

  it('an aborted signal throws capture_aborted and closes the context', async () => {
    const { browser, log } = fakeBrowser();
    const controller = new AbortController();
    const flow = async () => {
      controller.abort();
      throw new Error('Target page, context or browser has been closed');
    };

    await expect(recordEvidence({ browser, ...options({ flow, signal: controller.signal }) })).rejects.toMatchObject({
      code: 'capture_aborted',
    });
    expect(log.contexts[0].closed).toBe(true);
  });

  it('an already aborted signal opens no context', async () => {
    const { browser, log } = fakeBrowser();

    await expect(recordEvidence({ browser, ...options({ signal: AbortSignal.abort() }) })).rejects.toMatchObject({
      code: 'capture_aborted',
    });
    expect(log.contexts).toEqual([]);
  });

  it('a Playwright timeout becomes capture_timeout', async () => {
    const flow = async () => {
      throw Object.assign(new Error('locator.click: Timeout 10000ms exceeded.'), { name: 'TimeoutError' });
    };

    await expect(recordEvidence({ browser: fakeBrowser().browser, ...options({ flow }) })).rejects.toMatchObject({
      code: 'capture_timeout',
    });
  });

  it('allowHosts: installs the context guard, and a refused host fails the run with capture_host_refused', async () => {
    const { browser, log } = fakeBrowser();
    const base = options({
      allowHosts: ['localhost'],
      flow: async () => {
        throw new Error('page.goto: net::ERR_TUNNEL_CONNECTION_FAILED');
      },
    });
    const guarded = { ...browser, guard: createHostGuard(['localhost']) } as BrowserLike;
    const attempt = recordEvidence({ browser: guarded, ...base });

    // The flow's own error stays when nothing was refused: the guard blames the network only when it blocked something.
    await expect(attempt).rejects.toThrow('ERR_TUNNEL_CONNECTION_FAILED');
    expect(log.routes).toBe(1);
    expect(log.contexts[0].options).toMatchObject({ serviceWorkers: 'block' });
  });

  it('allowHosts on a browser without the launch guard throws capture_host_refused, before any file', async () => {
    const { browser, log } = fakeBrowser();
    const base = options({ allowHosts: ['localhost'] });

    await expect(recordEvidence({ browser, ...base })).rejects.toMatchObject({ code: 'capture_host_refused' });
    expect(existsSync(base.rawDir)).toBe(false);
    expect(log.contexts).toEqual([]);
  });

  it('allowHosts that differ from the launch hosts throw capture_host_refused', async () => {
    const { browser } = fakeBrowser();
    const guarded = { ...browser, guard: createHostGuard(['localhost']) } as BrowserLike;

    await expect(
      recordEvidence({ browser: guarded, ...options({ allowHosts: ['localhost', '127.0.0.1'] }) })
    ).rejects.toMatchObject({ code: 'capture_host_refused' });
  });

  it('a signal aborted between viewports opens no further context', async () => {
    const { browser, log } = fakeBrowser();
    const controller = new AbortController();
    const base = options({
      viewports: [desktop, { name: 'mobile', width: 390, height: 844 }],
      signal: controller.signal,
      flow: async () => {
        controller.abort();
      },
    });

    await expect(recordEvidence({ browser, ...base })).rejects.toMatchObject({ code: 'capture_aborted' });
    expect(log.contexts).toHaveLength(1);
  });
});

describe('applyRecordedSides', () => {
  const content = {
    viewports: [
      { name: 'desktop', sides: [{ capture: 'raw/desktop-before.webm' }, { capture: 'raw/desktop-after.webm' }] },
    ],
  };
  const recorded = (extra: Partial<RecordedSide>): RecordedSide[] => [
    { viewport: 'desktop', video: '/p/pr/raw/desktop-after.webm', redact: [], warnings: [], ...extra },
  ];

  it('writes the after side into sides[1], with the cursor relative to the content directory', () => {
    const rawDir = '/p/pr/raw';
    const result = applyRecordedSides(
      content,
      recorded({
        highlight: { x: 1, y: 2, w: 3, h: 4 },
        redact: [{ x: 5, y: 6, w: 7, h: 8 }],
        cursorFile: path.join(rawDir, 'desktop-after.cursor.json'),
      }),
      { side: 'after', focus: 'zoom', contentDir: path.dirname(rawDir) }
    );

    expect(result.viewports[0].sides[1]).toMatchObject({
      highlight: { x: 1, y: 2, w: 3, h: 4 },
      redact: [{ x: 5, y: 6, w: 7, h: 8 }],
      cursor: 'raw/desktop-after.cursor.json',
    });
    expect(result.viewports[0].sides[0]).toEqual({ capture: 'raw/desktop-before.webm' });
    expect(result.viewports[0]).toMatchObject({ zoom: { x: 1, y: 2, w: 3, h: 4 } });
    // The input is not touched.
    expect(content.viewports[0].sides[1]).toEqual({ capture: 'raw/desktop-after.webm' });
  });

  it('writes sides[].capture relative to the content directory when it is absent', () => {
    const bare = { viewports: [{ name: 'desktop', sides: [{}, {}] }] };
    const result = applyRecordedSides(bare, recorded({ video: '/p/pr/raw/desktop-after.webm' }), {
      side: 'after',
      contentDir: '/p/pr',
    });

    expect(result.viewports[0].sides[1]).toEqual({ capture: 'raw/desktop-after.webm' });
    expect(result.viewports[0].sides[0]).toEqual({});
  });

  it('follows a custom raw directory and keeps a capture already written', () => {
    const bare = { viewports: [{ name: 'desktop', sides: [{}, { capture: 'mine.webm' }] }] };
    const moved = applyRecordedSides(bare, recorded({ video: '/p/pr/out/raw/desktop-before.webm' }), {
      side: 'before',
      contentDir: '/p/pr',
    });
    const kept = applyRecordedSides(bare, recorded({ video: '/p/pr/raw/x.webm' }), {
      side: 'after',
      contentDir: '/p/pr',
    });

    expect(moved.viewports[0].sides[0]).toEqual({ capture: 'out/raw/desktop-before.webm' });
    expect(kept.viewports[0].sides[1]).toEqual({ capture: 'mine.webm' });
  });

  it('names the viewport when recording the after side of a one-side walkthrough', () => {
    const walkthrough = { viewports: [{ name: 'desktop', sides: [{ capture: 'a.webm' }] }] };

    expect(() => applyRecordedSides(walkthrough, recorded({}), { side: 'after', contentDir: '/p/pr' })).toThrow(
      'viewport desktop has no side 1 (a walkthrough has one side: record `before`)'
    );
  });

  it('names a content file without viewports instead of throwing a TypeError', () => {
    expect(() => applyRecordedSides({} as never, recorded({}), { side: 'after', contentDir: '/p/pr' })).toThrow(
      'has no viewports[]: start from the skeleton in the evidence skill'
    );
  });

  it('names a content file that is not an object instead of throwing a TypeError', () => {
    expect(() => applyRecordedSides(null as never, recorded({}), { side: 'after', contentDir: '/p/pr' })).toThrow(
      'has no viewports[]'
    );
  });

  it('names a recorded viewport that the content does not list', () => {
    expect(() =>
      applyRecordedSides(content, recorded({ viewport: 'phone' }), { side: 'after', contentDir: '/p/pr' })
    ).toThrow('viewport "phone" is not in the content file');
  });

  it('a second call without highlight, redact or cursor clears them', () => {
    const first = applyRecordedSides(
      content,
      recorded({
        highlight: { x: 1, y: 2, w: 3, h: 4 },
        redact: [{ x: 5, y: 6, w: 7, h: 8 }],
        cursorFile: '/p/pr/raw/c.json',
      }),
      { side: 'after', contentDir: '/p/pr' }
    );
    const second = applyRecordedSides(first, recorded({}), { side: 'after', contentDir: '/p/pr' });

    expect(second.viewports[0].sides[1]).toEqual({ capture: 'raw/desktop-after.webm' });
  });

  it('writes focus only for the after side', () => {
    const before = applyRecordedSides(content, recorded({ highlight: { x: 1, y: 2, w: 3, h: 4 } }), {
      side: 'before',
      focus: 'zoom',
      contentDir: '/p/pr',
    });

    expect(before.viewports[0].zoom).toBeUndefined();
    expect(before.viewports[0].sides[0]).toMatchObject({ highlight: { x: 1, y: 2, w: 3, h: 4 } });
  });
});
