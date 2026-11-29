import { describe, expect, it, vi } from 'vitest';
import worker, { localePrefixes, utilityPaths } from './pages-worker';
import { LOCALE_PREFIXES } from '../config/site';

const assets = () => ({
  ASSETS: {
    fetch: vi.fn(async () => new Response('asset', { headers: { 'Cross-Origin-Embedder-Policy': 'require-corp' } })),
  },
});

describe('Pages SEO routing', () => {
  it('uses the site locales', () => expect(localePrefixes).toEqual(LOCALE_PREFIXES));
  it.each([
    ['/docs/cli?source=old', '/doc/cli?source=old'],
    ['/fr/docs/mcp', '/doc/mcp'],
    ['/de/doc/agents', '/doc/agents'],
    ['/fr/showcase/type-impact', '/showcase/type-impact'],
    ['/admin', '/templates'],
    ['/fr/builder?template=interview', '/fr/studio/new?template=interview'],
    ['/projects?source=bookmark', '/studio?source=bookmark#projects'],
    ['/use-cases/agentic-development', '/#agentic'],
  ])('permanently redirects %s', async (from, to) => {
    const env = assets();
    const response = await worker.fetch(new Request(`https://leclap.dev${from}`), env);
    expect(response.status).toBe(301);
    expect(response.headers.get('Location')).toBe(`https://leclap.dev${to}`);
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
  });
  it('consolidates the production alias while preserving path and query', async () => {
    const response = await worker.fetch(new Request('https://leclap.pages.dev/docs/cli?x=1'), assets());
    expect(response.headers.get('Location')).toBe('https://leclap.dev/doc/cli?x=1');
  });
  it('keeps branch previews on their own host', async () => {
    const env = assets();
    const response = await worker.fetch(new Request('https://test.leclap.pages.dev/doc/cli'), env);
    expect(response.status).toBe(200);
    expect(env.ASSETS.fetch).toHaveBeenCalledOnce();
  });
  it.each([...utilityPaths, '/templates/abc/edit', '/fr/templates/abc/edit', '/de/studio/new/'])(
    'serves a noindex shell for %s',
    async (path) => {
      const env = assets();
      const response = await worker.fetch(new Request(`https://leclap.dev${path}`), env);
      expect(response.headers.get('X-Robots-Tag')).toBe('noindex, follow');
      expect(response.headers.get('Cross-Origin-Embedder-Policy')).toBe('require-corp');
      expect(env.ASSETS.fetch.mock.calls[0]?.length).toBe(1);
    }
  );
  it('preserves real asset statuses, including unknown pages and missing media', async () => {
    const env = { ASSETS: { fetch: vi.fn(async () => new Response('Not found', { status: 404 })) } };
    for (const path of ['/missing', '/showcase/unknown', '/templates/a/edit/extra', '/videos/missing.mp4']) {
      const response = await worker.fetch(new Request(`https://leclap.dev${path}`), env);
      expect(response.status).toBe(404);
    }
  });
  it('forwards range requests unchanged for video playback', async () => {
    const env = {
      ASSETS: { fetch: vi.fn(async (request: Request) => new Response(request.headers.get('Range'), { status: 206 })) },
    };
    const response = await worker.fetch(
      new Request('https://leclap.dev/videos/showcase/type-impact.mp4', { headers: { Range: 'bytes=0-999' } }),
      env
    );
    expect(response.status).toBe(206);
    expect(await response.text()).toBe('bytes=0-999');
  });
});

// A host that ignores Range (a *.pages.dev preview) hands the whole file back with a 200. Chrome then reports
// nothing seekable and every seek on a player snaps to 0:00, so the handler cuts the range out itself.
describe('Range requests the asset host ignores', () => {
  const FILE = Uint8Array.from({ length: 1000 }, (_, index) => index % 251);
  const wholeFile = (headers: Record<string, string> = {}) => ({
    ASSETS: {
      fetch: vi.fn(
        async () =>
          new Response(FILE, {
            headers: {
              'Content-Type': 'video/mp4',
              'Content-Length': String(FILE.length),
              ETag: '"v1"',
              'Cross-Origin-Embedder-Policy': 'require-corp',
              ...headers,
            },
          })
      ),
    },
  });
  const ask = (range: string, env = wholeFile(), headers: Record<string, string> = {}) =>
    worker.fetch(
      new Request('https://test.leclap.pages.dev/videos/a.mp4', { headers: { Range: range, ...headers } }),
      env
    );
  const bytes = async (response: Response) => [...new Uint8Array(await response.arrayBuffer())];

  it.each([
    ['bytes=100-199', 100, 199],
    ['bytes=0-', 0, 999],
    ['bytes=900-', 900, 999],
    ['bytes=-50', 950, 999],
    ['bytes=990-5000', 990, 999],
    ['bytes=0-0', 0, 0],
  ])('answers %s with that part of the file', async (range, start, end) => {
    const response = await ask(range);

    expect(response.status).toBe(206);
    expect(response.headers.get('Content-Range')).toBe(`bytes ${start}-${end}/1000`);
    expect(response.headers.get('Content-Length')).toBe(String(end - start + 1));
    expect(response.headers.get('Accept-Ranges')).toBe('bytes');
    expect(response.headers.get('Content-Type')).toBe('video/mp4');
    expect(response.headers.get('Cross-Origin-Embedder-Policy')).toBe('require-corp');
    expect(await bytes(response)).toEqual([...FILE.subarray(start, end + 1)]);
  });

  it('cuts the range out of a file whose length the host does not state', async () => {
    const env = {
      ASSETS: { fetch: vi.fn(async () => new Response(new Blob([FILE]).stream(), { headers: { ETag: '"v1"' } })) },
    };
    const response = await ask('bytes=10-19', env);

    expect(response.status).toBe(206);
    expect(response.headers.get('Content-Range')).toBe('bytes 10-19/1000');
    expect(await bytes(response)).toEqual([...FILE.subarray(10, 20)]);
  });

  it('refuses a range past the end of the file', async () => {
    const response = await ask('bytes=1000-');

    expect(response.status).toBe(416);
    expect(response.headers.get('Content-Range')).toBe('bytes */1000');
  });

  it.each(['bytes=0-10,20-30', 'bytes=abc', 'items=0-10', 'bytes=20-10', 'bytes=-0', 'bytes=-'])(
    'leaves the whole file for %s',
    async (range) => {
      const response = await ask(range);

      expect(response.status).toBe(200);
      expect((await bytes(response)).length).toBe(1000);
    }
  );

  it('sends the whole file when the copy the browser holds is stale', async () => {
    expect((await ask('bytes=100-199', wholeFile(), { 'If-Range': '"old"' })).status).toBe(200);
    expect((await ask('bytes=100-199', wholeFile(), { 'If-Range': '"v1"' })).status).toBe(206);
  });

  it('leaves anything but a whole file alone', async () => {
    for (const status of [206, 304, 404]) {
      const body = status === 304 ? null : 'as sent';
      const env = { ASSETS: { fetch: vi.fn(async () => new Response(body, { status })) } };

      expect((await ask('bytes=0-9', env)).status).toBe(status);
    }
  });

  it('leaves a request without a range alone', async () => {
    const response = await worker.fetch(new Request('https://test.leclap.pages.dev/videos/a.mp4'), wholeFile());

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Range')).toBeNull();
  });
});
