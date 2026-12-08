import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { uploadToGitlab } from '../src/attach-gitlab';

async function evidenceFile(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'attach-gitlab-'));
  const file = path.join(dir, 'evidence.mp4');

  await writeFile(file, 'video-bytes');

  return file;
}

function stubFetch(status: number, body: unknown = {}) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status }));
}

describe('uploadToGitlab', () => {
  it('posts the file to the encoded project uploads endpoint with the token header', async () => {
    const fetch = stubFetch(201, {
      url: '/uploads/abc/evidence.mp4',
      markdown: '![evidence](/uploads/abc/evidence.mp4)',
    });
    const file = await evidenceFile();

    const result = await uploadToGitlab({
      api: 'https://gl.test/api/v4',
      project: 'group/app',
      token: 't0k',
      file,
      fetch,
    });

    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    const upload = (init.body as FormData).get('file') as File;

    expect(url).toBe('https://gl.test/api/v4/projects/group%2Fapp/uploads');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'PRIVATE-TOKEN': 't0k' });
    expect(upload.name).toBe('evidence.mp4');
    expect(result).toEqual({ url: '/uploads/abc/evidence.mp4', markdown: '![evidence](/uploads/abc/evidence.mp4)' });
  });

  it('names the status when GitLab refuses', async () => {
    const file = await evidenceFile();

    await expect(
      uploadToGitlab({ api: 'https://gl.test/api/v4', project: '7', token: 't', file, fetch: stubFetch(403) })
    ).rejects.toThrow('GitLab refused the upload: 403');
  });
});
