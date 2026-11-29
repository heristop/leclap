import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain ES modules shipped as an example, without declarations
import { captureRect, withCapturedRect } from '../../../examples/evidence-ci/capture-rects.mjs';
// @ts-expect-error plain ES modules shipped as an example, without declarations
import { uploadToGitlab } from '../../../examples/evidence-ci/attach-gitlab.mjs';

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

  it('writes the rect as the spotlight on request', () => {
    const after = withCapturedRect(content, { viewport: 'mobile', side: 1, rect: RECT, focus: 'spotlight' });

    expect(after.viewports[0].spotlight).toEqual(RECT);
    expect(after.viewports[0]).not.toHaveProperty('zoom');
  });

  it('refuses a viewport the content does not list', () => {
    expect(() => withCapturedRect(content, { viewport: 'tablet', side: 0, rect: RECT })).toThrow(
      'pr/content.json has no viewport named tablet'
    );
  });

  it('uploads to GitLab and returns the Markdown it answers', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetch = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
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

  it('ships the GitHub attach helper byte for byte as the skill uses it', () => {
    expect(read('examples/evidence-ci/attach-github.js')).toBe(read('.agents/skills/pr-evidence/attach-video.js'));
  });
});
