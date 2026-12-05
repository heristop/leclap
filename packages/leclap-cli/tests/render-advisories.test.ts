import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type * as Engine from 'ffmpeg-video-composer';
import { announceAdvisories, announceLate, printAdvisories, renderAdvisories } from '../src/render-fit';
import { validate } from '../src/commands/validate';

// The real engine validates; only the FFmpeg compile is replaced by a file that stands for its output.
const compiled = vi.hoisted(() => ({ file: '', config: undefined as Record<string, unknown> | undefined }));

// The captures are header-only stubs; the size a probe reads from them is set per test.
const probed = vi.hoisted(() => ({ size: null as { width: number; height: number; duration?: number } | null }));

vi.mock('../src/capture-probe', () => ({ engineCaptureProbe: async () => probed.size }));

// These tests replace the compile, so there is no FFmpeg whose capabilities the render gate should probe.
vi.stubEnv('FVC_CAPABILITY_PROBE', '0');

vi.mock('ffmpeg-video-composer', async (importOriginal) => ({
  ...(await importOriginal<typeof Engine>()),
  compile: async (config: Record<string, unknown>) => {
    compiled.config = config;

    return compiled.file;
  },
}));

const minimal = {
  ticket: 'SHOP-482',
  summary: 'Add to cart is now a button that opens the cart',
  viewports: [
    {
      name: 'desktop',
      sides: [
        { capture: 'raw/before.webm', pane: { title: 'A link nobody sees' } },
        { capture: 'raw/after.webm', pane: { title: 'One obvious button' } },
      ],
    },
  ],
};

describe('render advisories', () => {
  let tmp: string;
  let stdout: string[];
  let stderr: string[];
  let previousCwd: string;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'render-advisories-'));
    await fs.mkdir(path.join(tmp, 'raw'));
    // A webm header: the CLI checks that a capture is a video by its first bytes before binding it.
    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
    await Promise.all(['before', 'after'].map((side) => fs.writeFile(path.join(tmp, 'raw', `${side}.webm`), webm)));
    compiled.file = path.join(tmp, 'compiled.mp4');
    await fs.writeFile(compiled.file, 'video');
    probed.size = { width: 1280, height: 720 };
    previousCwd = process.cwd();
    process.chdir(tmp);
    stdout = [];
    stderr = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      stdout.push(String(chunk));

      return true;
    });
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      stderr.push(String(chunk));

      return true;
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.chdir(previousCwd);
    await fs.rm(tmp, { recursive: true, force: true });
  });

  async function renderJson(evidence: object, extra: Record<string, unknown> = {}) {
    await fs.writeFile(path.join(tmp, 'content.json'), JSON.stringify({ ...minimal, ...evidence }));
    const { render } = await import('../src/commands/render');
    await render.run?.({
      args: { template: 'evidence', json: true, content: 'content.json', output: 'out.mp4', ...extra },
      rawArgs: [],
    } as never);

    return { stdout: stdout.join(''), stderr: stderr.join('') };
  }

  it('prints every validation advisory once, on stderr', () => {
    const lines: string[] = [];
    const kinetic = {
      code: 'evidence_kinetic_font',
      path: 'evidence.cards.style',
      message: 'kinetic cards draw in Oswald',
      hint: 'Use card.',
      severity: 'warn' as const,
      approx: false,
    };

    printAdvisories(renderAdvisories({ warnings: [kinetic, kinetic] }, []), (line) => lines.push(line));

    expect(lines).toEqual(['! evidence.cards.style: kinetic cards draw in Oswald\n', '  → Use card.\n']);
  });

  it('keeps --json stdout one document and carries the advisories in it', async () => {
    const result = await renderJson({ cards: { style: 'kinetic' }, theme: { displayFont: 'Rubik' } });

    expect(JSON.parse(result.stdout).warnings.map((w: { code: string }) => w.code)).toContain('evidence_kinetic_font');
    expect(result.stderr).toContain('! evidence.theme.displayFont: kinetic cards');
  });

  it('prints an advisory once per run, and again only when the set changed', () => {
    const lines: string[] = [];
    const memory = { last: new Set<string>(), late: new Set<string>() };
    const found = (code: string) => ({ code, path: 'p', message: code, severity: 'warn' as const, approx: false });
    const write = (line: string) => lines.push(line);

    announceAdvisories([found('a')], memory, write);
    announceAdvisories([found('a')], memory, write);
    announceAdvisories([found('a'), found('b')], memory, write);
    announceAdvisories([], memory, write);
    announceAdvisories([found('a')], memory, write);

    expect(lines).toEqual(['! p: a\n', '! p: b\n', '! p: a\n']);
  });

  it('prints a late advisory once per run, across the passes of a watch', () => {
    const lines: string[] = [];
    const memory = { last: new Set<string>(), late: new Set<string>() };
    const found = (code: string) => ({ code, path: 'p', message: code, severity: 'warn' as const, approx: false });
    const write = (line: string) => lines.push(line);

    for (let pass = 0; pass < 3; pass++) {
      announceAdvisories([found('a')], memory, write);
      announceLate(found('size'), memory, write);
    }

    expect(lines).toEqual(['! p: a\n', '! p: size\n']);
  });

  it('carries the advisories of a --formats run in its JSON, once when the formats agree', async () => {
    const result = await renderJson(
      { cards: { style: 'kinetic' }, theme: { displayFont: 'Rubik' } },
      { formats: 'landscape,portrait' }
    );
    const json = JSON.parse(result.stdout);

    expect(json.warnings.map((w: { code: string }) => w.code)).toContain('evidence_kinetic_font');
    expect(json.outputs.every((o: object) => !('warnings' in o))).toBe(true);
    expect(result.stderr.match(/evidence_kinetic_font|kinetic cards draw/g)).toHaveLength(1);
  });

  it('reports the same advisories as validate, with the same shape', async () => {
    const evidence = { cards: { style: 'kinetic' }, theme: { displayFont: 'Rubik' } };
    const rendered = JSON.parse((await renderJson(evidence)).stdout).warnings;
    stdout.length = 0;
    await validate.run?.({ args: { template: 'evidence', json: true, content: 'content.json' }, rawArgs: [] } as never);
    const validated = JSON.parse(stdout.join(''));
    const listed = [...(validated.warnings ?? []), ...(validated.motionWarnings ?? [])];
    const order = (a: { code: string; path: string }, b: { code: string; path: string }) =>
      `${a.code} ${a.path}`.localeCompare(`${b.code} ${b.path}`);

    expect(rendered.length).toBeGreaterThan(0);
    expect([...rendered].sort(order)).toEqual(listed.sort(order));
  });

  it('reports the capture rect advisory in render and validate alike, ', async () => {
    probed.size = { width: 1280, height: 720 };
    const sides = minimal.viewports[0].sides;
    const outside = {
      viewports: [{ name: 'desktop', sides: [{ ...sides[0], highlight: { x: 1200, y: 0, w: 200, h: 80 } }, sides[1]] }],
    };
    const rendered = JSON.parse((await renderJson(outside)).stdout).warnings;
    stdout.length = 0;
    await validate.run?.({ args: { template: 'evidence', json: true, content: 'content.json' }, rawArgs: [] } as never);
    const validated = JSON.parse(stdout.join('')).warnings;

    expect(rendered.map((w: { code: string }) => w.code)).toEqual(['evidence_rect_outside_capture']);
    expect(validated).toEqual(rendered);
    expect(stderr.join('')).toContain('rects are in capture pixels');
  });

  it('tells the engine which captures it measured, so a short capture warns once', async () => {
    const walkthrough = {
      viewports: [
        {
          name: 'desktop',
          mode: 'walkthrough',
          steps: [{ at: 0.5, text: 'The cart opens' }],
          sides: [{ capture: 'raw/before.webm' }],
        },
      ],
    };

    probed.size = { width: 1280, height: 720, duration: 3 };
    const rendered = JSON.parse((await renderJson(walkthrough)).stdout).warnings;

    expect(rendered.map((w: { code: string }) => w.code)).toContain('walkthrough_capture_too_short');
    const capture = path.join(await fs.realpath(tmp), 'raw', 'before.webm');

    expect(compiled.config?.hostCheckedCaptureLengths).toEqual([capture]);
    // Under the same path the engine probes it by, so the engine knows which source it is.
    expect((compiled.config?.userVideoPaths as Record<string, string> | undefined)?.[capture]).toBe(capture);

    // A capture whose length could not be read is left to the engine.
    probed.size = { width: 1280, height: 720 };
    stdout.length = 0;
    await renderJson(walkthrough);
    expect(compiled.config?.hostCheckedCaptureLengths).toBeUndefined();
  });

  it('stops a render before compiling when a capture is not the size of its viewport', async () => {
    probed.size = { width: 1280, height: 720 };
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const sides = minimal.viewports[0].sides;
    const result = await renderJson({ viewports: [{ name: 'mobile', width: 393, height: 851, sides }] });

    expect(exit).toHaveBeenCalledWith(1);
    expect(JSON.parse(result.stdout)).toMatchObject({ ok: false });
    expect(result.stdout).toContain('1280×720');
    expect(result.stdout).toContain('393×851');
  });

  it('says once, in render and validate alike, when a capture could not be probed', async () => {
    probed.size = null;
    const rendered = JSON.parse((await renderJson({})).stdout).warnings;
    stdout.length = 0;
    await validate.run?.({ args: { template: 'evidence', json: true, content: 'content.json' }, rawArgs: [] } as never);
    const validated = JSON.parse(stdout.join('')).warnings;

    expect(rendered.map((w: { code: string; severity: string }) => [w.code, w.severity])).toEqual([
      ['capture_not_probed', 'info'],
      ['capture_not_probed', 'info'],
    ]);
    expect(validated).toEqual(rendered);
    expect(stderr.join('').match(/could not be read/g)).toHaveLength(2);
  });

  it('says once, in render and validate alike, that a 12 s intro from the project file clamps the cover', async () => {
    const project = { evidence: { fps: 10, cards: { style: 'card', introDuration: 12 } } };
    await fs.writeFile(path.join(tmp, 'leclap.config.json'), JSON.stringify(project));
    const result = await renderJson({});
    const rendered = JSON.parse(result.stdout).warnings ?? [];
    stdout.length = 0;
    await validate.run?.({ args: { template: 'evidence', json: true, content: 'content.json' }, rawArgs: [] } as never);
    const validated = JSON.parse(stdout.join(''));
    const listed = [...(validated.warnings ?? []), ...(validated.motionWarnings ?? [])];
    const clamped = (list: { code: string; message: string }[]) => list.filter((w) => w.code === 'cover_time_clamped');

    expect(clamped(rendered)).toHaveLength(1);
    expect(clamped(listed)).toHaveLength(1);
    expect(clamped(rendered)[0].message).toContain('frame at 10 s');
    expect(result.stderr.match(/! global\.cover\.at:/g)).toHaveLength(1);
  });

  it('omits warnings from the --json result when there are none', async () => {
    const result = await renderJson({});

    expect(JSON.parse(result.stdout)).not.toHaveProperty('warnings');
    expect(result.stderr).toBe('');
  });
});
