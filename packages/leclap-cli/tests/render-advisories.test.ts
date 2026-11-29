import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type * as Engine from 'ffmpeg-video-composer';
import { announceAdvisories, announceLate, printAdvisories, renderAdvisories } from '../src/render-fit';
import { validate } from '../src/commands/validate';

// The real engine validates; only the FFmpeg compile is replaced by a file that stands for its output.
const compiled = vi.hoisted(() => ({ file: '' }));

vi.mock('ffmpeg-video-composer', async (importOriginal) => ({
  ...(await importOriginal<typeof Engine>()),
  compile: async () => compiled.file,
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

  it('omits warnings from the --json result when there are none', async () => {
    const result = await renderJson({});

    expect(JSON.parse(result.stdout)).not.toHaveProperty('warnings');
    expect(result.stderr).toBe('');
  });
});
