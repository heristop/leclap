import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { validate } from '../src/commands/validate';

// The captures here are header-only stubs; the size a probe reads from them is set per test.
const probed = vi.hoisted(() => ({ size: null as { width: number; height: number } | null }));

vi.mock('../src/capture-probe', () => ({ engineCaptureProbe: async () => probed.size }));

// Real engine, no mocks: the minimal content file of docs/evidence-video.md against the packaged template.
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

interface Finding {
  code: string;
}

interface Result {
  success: boolean;
  errors?: Finding[];
  warnings?: Finding[];
  motionWarnings?: Finding[];
}

describe('validate evidence --content', () => {
  let tmp: string;
  let out: string[];
  let previousExitCode: typeof process.exitCode;
  let previousCwd: string;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'validate-evidence-'));
    await fs.mkdir(path.join(tmp, 'raw'));
    // A webm header: the CLI checks that a capture is a video by its first bytes before binding it.
    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
    await Promise.all(['before', 'after'].map((side) => fs.writeFile(path.join(tmp, 'raw', `${side}.webm`), webm)));
    probed.size = { width: 1280, height: 720 };
    previousCwd = process.cwd();
    process.chdir(tmp);
    previousExitCode = process.exitCode;
    process.exitCode = undefined;
    out = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      out.push(String(chunk));

      return true;
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.chdir(previousCwd);
    process.exitCode = previousExitCode;
    await fs.rm(tmp, { recursive: true, force: true });
  });

  async function run(content: unknown): Promise<Result> {
    await fs.writeFile(path.join(tmp, 'content.json'), JSON.stringify(content));
    await validate.run?.({ args: { template: 'evidence', json: true, content: 'content.json' }, rawArgs: [] } as never);

    return JSON.parse(out.join('')) as Result;
  }

  const codes = (result: Result) => [...(result.warnings ?? []), ...(result.motionWarnings ?? [])].map((w) => w.code);

  it('passes the documented minimal example with no warning', async () => {
    const result = await run(minimal);

    expect(result.success).toBe(true);
    expect(codes(result)).toEqual([]);
  });

  it('passes a content file that overrides the house style with no warning', async () => {
    const result = await run({ ...minimal, intro: { headline: 'ADD TO CART' }, highlight: { thickness: 6 } });

    expect(result.success).toBe(true);
    expect(codes(result)).toEqual([]);
  });

  it('refuses a capture that is not a video, or that sits outside the project, by its path', async () => {
    await fs.writeFile(path.join(tmp, 'raw', 'notes.webm'), 'plain text');
    const outside = path.join(path.dirname(tmp), `${path.basename(tmp)}-outside.webm`);
    await fs.copyFile(path.join(tmp, 'raw', 'before.webm'), outside);
    const sides = minimal.viewports[0].sides;
    const result = await run({
      ...minimal,
      viewports: [
        {
          name: 'desktop',
          sides: [
            { ...sides[0], capture: 'raw/notes.webm' },
            { ...sides[1], capture: outside },
          ],
        },
      ],
    });
    await fs.rm(outside);

    expect(result.success).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'media_not_media', path: 'viewports[0].sides[0].capture' }),
        expect.objectContaining({ code: 'media_outside_project', path: 'viewports[0].sides[1].capture' }),
      ])
    );
  });

  it('refuses a relative capture that does not resolve next to the content file, naming its key', async () => {
    await fs.mkdir(path.join(tmp, 'pr'));
    await fs.writeFile(path.join(tmp, 'pr', 'content.json'), JSON.stringify(minimal));
    await validate.run?.({
      args: { template: 'evidence', json: true, content: 'pr/content.json' },
      rawArgs: [],
    } as never);
    const result = JSON.parse(out.join('')) as Result & {
      errors?: Array<Finding & { path?: string; message?: string }>;
    };

    expect(result.success).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'media_missing',
          path: 'viewports[0].sides[0].capture',
          message: expect.stringContaining(path.join('pr', 'raw', 'before.webm')),
        }),
        expect.objectContaining({ code: 'media_missing', path: 'viewports[0].sides[1].capture' }),
      ])
    );
  });

  it('refuses a capture that is not the size of its viewport, and says when a rect runs past it', async () => {
    probed.size = { width: 1280, height: 720 };
    const sides = minimal.viewports[0].sides;
    const refused = await run({
      ...minimal,
      viewports: [{ name: 'mobile', width: 393, height: 851, sides }],
    });

    expect(refused.success).toBe(false);
    expect(refused.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'capture_size_mismatch', path: 'viewports[0].sides[0].capture' }),
      ])
    );

    out.length = 0;
    const advised = await run({
      ...minimal,
      viewports: [{ name: 'desktop', sides: [{ ...sides[0], highlight: { x: 1200, y: 0, w: 200, h: 80 } }, sides[1]] }],
    });

    expect(advised.success).toBe(true);
    expect(codes(advised)).toEqual(['evidence_rect_outside_capture']);
  });

  it('reports the evidence rules: a refusal fails, an advisory rides with the warnings', async () => {
    const refused = await run({ ...minimal, labels: { position: 'row' }, callout: { radius: 4 } });

    expect(refused.success).toBe(false);
    expect(refused.errors?.map((e) => e.code)).toEqual(['scope_ignored_key']);

    out = [];
    const advised = await run({ ...minimal, cards: { style: 'kinetic' }, theme: { displayFont: 'Rubik' } });

    expect(advised.success).toBe(true);
    expect(codes(advised).filter((code) => code === 'evidence_kinetic_font')).toHaveLength(1);
  });

  it('passes long chips on a desktop and a phone viewport with the row and the column per orientation', async () => {
    const mobile = { name: 'mobile', orientation: 'portrait', sides: minimal.viewports[0].sides };
    const content = {
      ...minimal,
      viewports: [...minimal.viewports, mobile],
      sides: { before: { chip: 'Merge base (develop)' }, after: { chip: 'This branch (feature)' } },
    };
    const refused = await run({ ...content, labels: { position: 'row' } });

    // The pane pill and chip are an HTML layer: a chip too long for its line fails html_text_overflow.
    expect(refused.errors?.map((e) => e.code)).toContain('html_text_overflow');

    out = [];
    const result = await run({ ...content, labels: { position: { landscape: 'row', portrait: 'column' } } });

    expect(result.errors ?? []).toEqual([]);
    expect(result.success).toBe(true);
  });

  it('advises that a landscape layout keeps the pane labels on a phone set to the column', async () => {
    const mobile = { name: 'mobile', orientation: 'portrait', sides: minimal.viewports[0].sides };
    const result = await run({
      ...minimal,
      viewports: [...minimal.viewports, mobile],
      labels: { position: { landscape: 'row', portrait: 'column' } },
      layout: { orientation: 'landscape' },
    });
    const advisory = (result.warnings as Array<Finding & { path?: string }>).find(
      (w) => w.code === 'evidence_column_layout'
    );

    expect(result.success).toBe(true);
    expect(advisory?.path).toBe('evidence.labels.position.portrait');
  });

  it('refuses a label position its orientation cannot draw, by its path', async () => {
    const result = await run({ ...minimal, labels: { position: { portrait: 'row' } } });

    expect(result.success).toBe(false);
    expect((result.errors as Array<Finding & { path?: string }>)[0].path).toBe('evidence.labels.position.portrait');
  });

  it('shows the comparison findings the expansion makes from the viewports, once', async () => {
    probed.size = { width: 392, height: 850 };
    const mobile = {
      name: 'mobile',
      orientation: 'portrait',
      width: 392,
      height: 850,
      sides: minimal.viewports[0].sides,
    };
    const result = await run({ ...minimal, viewports: [mobile], layout: { top: 200 } });

    expect(result.success).toBe(true);
    expect(codes(result).filter((code) => code === 'comparison_pane_off_frame')).toHaveLength(1);
  });

  it('shows a comparison finding of a plain template once, though both lists find it', async () => {
    const template = {
      global: { orientation: 'landscape' },
      sections: [
        {
          name: 'card',
          type: 'color_background',
          options: { backgroundColor: '#000000', duration: 2 },
          inputs: [
            {
              name: 'x',
              type: 'html',
              html: '<p>x</p>',
              width: 10,
              height: 10,
              options: { anchor: { pane: 0, edge: 'above' } },
            },
          ],
        },
      ],
    };

    await fs.writeFile(path.join(tmp, 'plain.json'), JSON.stringify(template));
    await validate.run?.({ args: { template: 'plain.json', json: true }, rawArgs: [] } as never);
    const result = JSON.parse(out.join('')) as Result;

    expect(codes(result).filter((code) => code === 'comparison_anchor_unused')).toHaveLength(1);
  });

  describe('a walkthrough cursor track', () => {
    const track = (size: [number, number]) => ({
      version: 1,
      size,
      events: [
        { t: 0.3, x: 10, y: 10, type: 'move' },
        { t: 1, x: 300, y: 200, type: 'down' },
        { t: 1.1, x: 300, y: 200, type: 'up' },
      ],
    });
    const walkthrough = (cursor: string) => ({
      ...minimal,
      viewports: [
        {
          name: 'desktop',
          mode: 'walkthrough',
          steps: [{ at: 0.5, text: 'Press the button' }],
          sides: [{ capture: 'raw/after.webm', cursor }],
        },
      ],
    });

    it('passes a track recorded at the capture size', async () => {
      await fs.writeFile(path.join(tmp, 'raw', 'after.cursor.json'), JSON.stringify(track([1280, 720])));
      const result = await run(walkthrough('raw/after.cursor.json'));

      expect(result.errors ?? []).toEqual([]);
      expect(result.success).toBe(true);
    });

    it('refuses a track it cannot read', async () => {
      await fs.writeFile(path.join(tmp, 'raw', 'after.cursor.json'), '{ nope');
      const result = await run(walkthrough('raw/after.cursor.json'));

      expect(result.success).toBe(false);
      expect(result.errors?.map((e) => e.code)).toEqual(['cursor_track_unreadable']);
    });

    it('refuses a track recorded at another size than its capture', async () => {
      await fs.writeFile(path.join(tmp, 'raw', 'after.cursor.json'), JSON.stringify(track([1024, 768])));
      const result = await run(walkthrough('raw/after.cursor.json'));

      expect(result.success).toBe(false);
      expect(result.errors?.map((e) => e.code)).toEqual(['cursor_track_size_mismatch']);
    });
  });

  describe('a walkthrough cursor synthesized from its steps', () => {
    const walkthrough = (viewportCursor: unknown, extra: Record<string, unknown> = {}) => ({
      ...minimal,
      ...extra,
      viewports: [
        {
          name: 'desktop',
          mode: 'walkthrough',
          steps: [
            { at: 0.5, text: 'Press the button', focus: { x: 40, y: 40, w: 200, h: 100 } },
            { at: 2, text: 'See the cart' },
          ],
          ...(viewportCursor ? { cursor: viewportCursor } : {}),
          sides: [{ capture: 'raw/after.webm' }],
        },
      ],
    });

    it('passes with no track file when a viewport asks for it', async () => {
      const result = await run(walkthrough({ synthesize: 'on' }));

      expect(result.errors ?? []).toEqual([]);
      expect(result.success).toBe(true);
    });

    it('passes with no track file when the house asks for it', async () => {
      const result = await run(walkthrough(undefined, { cursor: { synthesize: true } }));

      expect(result.errors ?? []).toEqual([]);
      expect(result.success).toBe(true);
    });

    it('refuses a viewport synthesize that is not on or off', async () => {
      const result = await run(walkthrough({ synthesize: 'sometimes' }));

      expect(result.success).toBe(false);
    });
  });

  // The evidence-house intro once cut a summary that wrapped onto two lines in its one-line box. The copy of every card
  // is measured with the fonts of the render, so validate passes copy the boxes hold and refuses copy they would cut.
  describe('copy fit of the cards', () => {
    type Detailed = Result & { errors?: Array<Finding & { path?: string; message?: string }> };

    async function runOn(template: string, content: unknown): Promise<Detailed> {
      await fs.writeFile(path.join(tmp, 'content.json'), JSON.stringify(content));
      await validate.run?.({ args: { template, json: true, content: 'content.json' }, rawArgs: [] } as never);

      return JSON.parse(out.join('')) as Detailed;
    }

    const cursorCopy = {
      ...minimal,
      summary: 'Viewport cursor switches both ways, the I-beam over page text, your own cursor image',
      intro: { headline: 'YOUR CURSOR, YOUR RULES' },
    };

    it.each(['evidence', 'evidence-dark', 'evidence-house'])('passes a two-line summary on %s', async (template) => {
      const result = await runOn(template, cursorCopy);

      expect(result.errors ?? []).toEqual([]);
      expect(result.success).toBe(true);
    });

    it('refuses an outro subtitle its box would cut, naming the field, its lines and the lines the box holds', async () => {
      const line = 'Open the settings, pick a cursor image, then hover the page text to see the I-beam back';
      const subtitle = `${line} ${line} and then the drawer, the toast and the badge on the cart icon`;
      const result = await runOn('evidence-house', { ...cursorCopy, outro: { subtitle, subtitleLength: 240 } });

      expect(result.success).toBe(false);
      expect(result.errors).toEqual([
        expect.objectContaining({
          code: 'html_text_overflow',
          path: 'outro.subtitle',
          message: expect.stringMatching(
            /wraps onto [3-9] lines in the subtitle layer of evidence_outro, its 600×52 px box holds 2/
          ),
        }),
      ]);
    });
  });

  it('still refuses a content file that leaves a required field out', async () => {
    const { ticket: _ticket, ...withoutTicket } = minimal;
    const result = await run(withoutTicket);

    expect(result.success).toBe(false);
    expect(result.errors?.map((e) => e.code)).toEqual(['field_missing_required']);
  });
});
