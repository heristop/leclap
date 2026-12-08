import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  captureRect,
  redactMatches,
  redactRects,
  withCapturedRedact,
  withCapturedRect,
} from '../../../examples/evidence-ci/capture-rects.mjs';
import { uploadToGitlab } from '../../../examples/evidence-ci/attach-gitlab.mjs';

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

const RECT = { x: 20, y: 20, w: 40, h: 40 };
const content = {
  ticket: 'T-1',
  viewports: [{ name: 'mobile', sides: [{ capture: 'a.webm' }, { capture: 'b.webm' }] }],
};

describe('evidence CI examples', () => {
  let dir: string;
  let videoPath: string;

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'evidence-ci-'));
    videoPath = path.join(dir, 'evidence.mp4');
    writeFileSync(videoPath, 'not really a video');
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('turns a bounding box into a capture rect at the recording scale', () => {
    expect(captureRect({ x: 100.4, y: 20.6, width: 50.2, height: 10 }, 1)).toEqual({ x: 100, y: 20, w: 51, h: 11 });
    expect(captureRect({ x: 10, y: 10, width: 20, height: 20 }, 2)).toEqual(RECT);
  });

  it('writes the rect as the side highlight, and as the zoom on request, without touching the input', () => {
    const after = withCapturedRect(content, { viewport: 'mobile', side: 1, rect: RECT, focus: 'zoom' });

    expect(after.viewports[0].sides[1].highlight).toEqual(RECT);
    expect(after.viewports[0].zoom).toEqual(RECT);
    expect(content.viewports[0].sides[1]).not.toHaveProperty('highlight');
  });

  it('clears a side highlight left by an earlier run when no rect is given', () => {
    const marked = withCapturedRect(content, { viewport: 'mobile', side: 1, rect: RECT, focus: 'zoom' });
    const cleared = withCapturedRect(marked, { viewport: 'mobile', side: 1, rect: null });

    expect(cleared.viewports[0].sides[1]).not.toHaveProperty('highlight');
    expect(cleared.viewports[0].zoom).toEqual(RECT);
    expect(marked.viewports[0].sides[1].highlight).toEqual(RECT);
  });

  it('writes the rect as the spotlight on request', () => {
    const after = withCapturedRect(content, { viewport: 'mobile', side: 1, rect: RECT, focus: 'spotlight' });

    expect(after.viewports[0].spotlight).toEqual(RECT);
    expect(after.viewports[0]).not.toHaveProperty('zoom');
  });

  it('turns bounding boxes into redact rects at the recording scale, clamped to the capture', () => {
    const { rects, warnings } = redactRects(
      [
        { x: 10.4, y: 20, width: 100, height: 30 },
        { x: 1270, y: 700, width: 50, height: 50 },
      ],
      2,
      { width: 2560, height: 1440 }
    );

    expect(rects).toEqual([
      { x: 20, y: 40, w: 201, h: 60 },
      { x: 2540, y: 1400, w: 20, h: 40 },
    ]);
    expect(warnings).toEqual([]);
  });

  it('drops a redact box fully off the capture with a warning', () => {
    const off = redactRects([{ x: 5000, y: 0, width: 5, height: 5 }], 1, { width: 1280, height: 720 });

    expect(off.rects).toEqual([]);
    expect(off.warnings).toHaveLength(1);
  });

  it('throws on a ninth redact rect, naming the selectors and the count', () => {
    const boxes = Array.from({ length: 9 }, (_, index) => ({ x: index * 10, y: 0, width: 5, height: 5 }));
    const capture = { width: 1280, height: 720 };

    expect(redactRects(boxes.slice(0, 8), 1, capture, ['.card']).rects).toHaveLength(8);
    expect(() => redactRects(boxes, 1, capture, ['.card', '#email'])).toThrow(
      /9 regions match \.card, #email, but redact takes 8.*narrow the selector/
    );
  });

  it('throws naming every selector that matched nothing visible, even when another matched', () => {
    const capture = { width: 1280, height: 720 };
    const seen = { x: 10, y: 10, width: 5, height: 5 };
    const offCapture = { x: 5000, y: 0, width: 5, height: 5 };

    const ok = redactMatches(
      [
        { selector: '#email', boxes: [seen] },
        { selector: '.token', boxes: [seen, seen] },
      ],
      1,
      capture
    );

    expect(ok.rects).toHaveLength(3);
    expect(() =>
      redactMatches(
        [
          { selector: '#email', boxes: [seen] },
          { selector: '.tokne', boxes: [] },
          { selector: '.hidden', boxes: [offCapture] },
        ],
        1,
        capture
      )
    ).toThrow(/matched nothing visible.*\.tokne.*\.hidden/);
  });

  it('keeps the ninth-rect refusal across selectors', () => {
    const boxes = Array.from({ length: 5 }, (_, index) => ({ x: index * 10, y: 0, width: 5, height: 5 }));

    expect(() =>
      redactMatches(
        [
          { selector: '.a', boxes },
          { selector: '.b', boxes },
        ],
        1,
        { width: 1280, height: 720 }
      )
    ).toThrow(/10 regions match \.a, \.b/);
  });

  it('writes the redact list on a side and clears it when none is given', () => {
    const rects = [RECT, { x: 100, y: 100, w: 10, h: 10 }];
    const written = withCapturedRedact(content, { viewport: 'mobile', side: 0, rects });
    const cleared = withCapturedRedact(written, { viewport: 'mobile', side: 0, rects: [] });

    expect(written.viewports[0].sides[0].redact).toEqual(rects);
    expect(content.viewports[0].sides[0]).not.toHaveProperty('redact');
    expect(cleared.viewports[0].sides[0]).not.toHaveProperty('redact');
    expect(() => withCapturedRedact(content, { viewport: 'tablet', side: 0, rects })).toThrow(
      'pr/content.json has no viewport named tablet'
    );
  });

  it('refuses a viewport the content does not list', () => {
    expect(() => withCapturedRect(content, { viewport: 'tablet', side: 0, rect: RECT })).toThrow(
      'pr/content.json has no viewport named tablet'
    );
  });

  it('uploads to GitLab and returns the Markdown it answers', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetch = async (url: string | URL | Request, init: RequestInit = {}) => {
      calls.push({ url: new Request(url).url, init });
      return new Response(
        JSON.stringify({ url: '/uploads/abc/evidence.mp4', markdown: '![evidence](/uploads/abc/evidence.mp4)' }),
        { status: 201 }
      );
    };
    const result = await uploadToGitlab({
      api: 'https://gitlab.test/api/v4',
      project: 'group/app',
      token: 't0k',
      file: videoPath,
      fetch,
    });

    expect(calls[0].url).toBe('https://gitlab.test/api/v4/projects/group%2Fapp/uploads');
    expect((calls[0].init.headers as Record<string, string>)['PRIVATE-TOKEN']).toBe('t0k');
    expect(calls[0].init.body).toBeInstanceOf(FormData);
    expect(result).toEqual({ url: '/uploads/abc/evidence.mp4', markdown: '![evidence](/uploads/abc/evidence.mp4)' });
  });

  it('names the status when GitLab refuses the upload, never the token', async () => {
    const refused = uploadToGitlab({
      api: 'https://gitlab.test/api/v4',
      project: '7',
      token: 't0k',
      file: videoPath,
      fetch: async () => new Response('no', { status: 403 }),
    });

    await expect(refused).rejects.toThrow('GitLab refused the upload: 403');
    await expect(refused).rejects.not.toThrow('t0k');
  });

  it('keeps hashFiles out of the GitHub job condition, where Actions refuses it', () => {
    const workflow = read('examples/evidence-ci/github-actions.yml');

    expect(workflow).not.toMatch(/if:.*hashFiles/);
    expect(workflow).not.toMatch(/^    if:/m);
  });
});

describe('deprecated example recipes', () => {
  const folder = path.join(root, 'examples/evidence-ci');
  const files = readdirSync(folder).filter((file) => !/\.ya?ml$/.test(file) && file !== 'README.md');

  it('import nothing from LeClap', () => {
    for (const file of files) {
      const text = readFileSync(path.join(folder, file), 'utf8');

      const loads = text
        .split('\n')
        .filter((line) => /^\s*(import|export)\b.*\bfrom\b|\brequire\(|\bimport\(/.test(line));

      expect(loads.join('\n'), file).not.toMatch(/ffmpeg-video-composer|@leclap\//);
    }
  });

  it('carry the deprecation header', () => {
    for (const file of files) {
      expect(readFileSync(path.join(folder, file), 'utf8'), file).toContain(
        'Deprecated since @leclap/cli 0.9.0: use `leclap capture` / `leclap attach`; this file is removed in the next minor'
      );
    }
  });
});

describe('capture.sh', () => {
  const script = path.join(root, 'examples/evidence-ci/capture.sh');
  const server = `node -e "require('http').createServer((q,r)=>r.end('shop '+process.env.SHOP)).listen(Number(process.env.PORT))"`;

  const capture = async (args: string[], env: Record<string, string>) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'capture-sh-'));
    const app = path.join(dir, 'app');
    mkdirSync(app);

    try {
      return await run('bash', [script, ...args.map((arg) => arg.replace('APP', app))], {
        cwd: dir,
        env: { ...process.env, PORT: '47931', SERVE_CMD: server, BUILD_CMD: 'echo built > built.txt', ...env },
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('builds, serves the app, records against it, then stops the server', async () => {
    const { stdout } = await capture(['after', 'APP'], {
      SHOP: 'branch',
      RECORD_CMD: 'echo "$EVIDENCE_SIDE $(curl -s $BASE_URL)"',
    });

    expect(stdout).toContain('after shop branch');
    await expect(fetch('http://localhost:47931')).rejects.toThrow();
  });

  it('stops the server when the recording fails, and says so', async () => {
    await expect(capture(['before', 'APP'], { SHOP: 'base', RECORD_CMD: 'exit 3' })).rejects.toThrow();
    await expect(fetch('http://localhost:47931')).rejects.toThrow();
  });

  it('records with the spec and config next to the script by default, wherever the folder is copied', async () => {
    const bin = mkdtempSync(path.join(tmpdir(), 'capture-bin-'));
    writeFileSync(path.join(bin, 'npx'), '#!/bin/sh\necho "npx $@"\n', { mode: 0o755 });

    try {
      const { stdout } = await capture(['after', 'APP'], { SHOP: 'x', PATH: `${bin}:${process.env.PATH}` });

      expect(stdout).toContain(`npx playwright test --config ${path.dirname(script)}/playwright.config.ts`);
    } finally {
      rmSync(bin, { recursive: true, force: true });
    }
  });

  it('records from a copy in a folder whose path has a space', async () => {
    const bin = mkdtempSync(path.join(tmpdir(), 'capture-bin-'));
    const copy = path.join(mkdtempSync(path.join(tmpdir(), 'capture-copy-')), 'my evidence');
    mkdirSync(copy);
    writeFileSync(path.join(copy, 'capture.sh'), readFileSync(script));
    writeFileSync(path.join(bin, 'npx'), '#!/bin/sh\nfor arg; do echo "[$arg]"; done\n', { mode: 0o755 });
    const app = mkdtempSync(path.join(tmpdir(), 'capture-app-'));

    try {
      const { stdout } = await run('bash', [path.join(copy, 'capture.sh'), 'after', app], {
        cwd: app,
        env: {
          ...process.env,
          PORT: '47933',
          SERVE_CMD: server,
          BUILD_CMD: 'true',
          PATH: `${bin}:${process.env.PATH}`,
        },
      });

      expect(stdout).toContain(`[${copy}/playwright.config.ts]`);
    } finally {
      for (const dir of [bin, path.dirname(copy), app]) rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses a port that already answers, so a stale server never gets recorded', async () => {
    const stale = createServer((_request, response) => response.end('stale'));
    await new Promise<void>((resolve) => stale.listen(47932, resolve));

    try {
      await expect(capture(['after', 'APP'], { PORT: '47932', RECORD_CMD: 'echo recorded' })).rejects.toThrow(
        'already answers'
      );
    } finally {
      stale.close();
    }
  });
});
