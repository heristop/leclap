// Standalone Pages advanced-mode handler. The build strips types into dist/_worker.js.
// Keep locale prefixes in sync with config/site.ts (covered by the hosting tests).
export const localePrefixes = ['fr', 'de', 'es', 'it', 'pt'];
export const utilityPaths = ['/studio/new', '/studio/builder', '/templates', '/templates/new', '/partials'];

type Assets = { fetch(request: Request): Promise<Response> };

function splitLocale(pathname: string): { prefix: string; path: string } {
  const segment = pathname.split('/')[1];
  const prefix = localePrefixes.includes(segment) ? `/${segment}` : '';

  return { prefix, path: pathname.slice(prefix.length) || '/' };
}

function redirectPath(path: string, prefix: string): string | undefined {
  if (path === '/docs' || path.startsWith('/docs/')) return path.replace(/^\/docs/, '/doc');

  if (prefix && (path === '/doc' || path.startsWith('/doc/') || path === '/design' || path.startsWith('/showcase/'))) {
    return path;
  }

  const aliases: Record<string, string> = {
    '/admin': '/templates',
    '/builder': '/studio/new',
    '/projects': '/studio#projects',
    '/use-cases/agentic-development': '/#agentic',
  };

  return aliases[path] ? `${prefix}${aliases[path]}` : undefined;
}

// A video is fetched by byte range: the browser asks for the part under the playhead, and for another part on
// every seek. The asset host does not always honour that. Behind leclap.dev the CDN cache cuts the ranges, but
// a *.pages.dev preview answers a Range request with the whole file and a 200. Chrome then reports nothing
// seekable, and every click or drag on a player's seek bar snaps back to 0:00. So when the host sends a whole
// file for a range, the range is cut out here and sent as a 206.
type ByteRange = { start: number; end: number };

/** The single range a `Range` header asks for in a file of `size` bytes; null when the whole file is the answer. */
export function byteRange(header: string, size: number): ByteRange | 'unsatisfiable' | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());

  if (!match) return null;

  const [, first, last] = match;

  if (first === '') {
    const suffix = Number(last);

    return last === '' || suffix === 0 ? null : { start: Math.max(0, size - suffix), end: size - 1 };
  }

  const start = Number(first);

  if (last !== '' && Number(last) < start) return null;

  if (start >= size) return 'unsatisfiable';

  return { start, end: last === '' ? size - 1 : Math.min(Number(last), size - 1) };
}

const sameFile = (validator: string | null, etag: string | null): boolean =>
  validator === null || validator.replace(/^W\//, '') === etag?.replace(/^W\//, '');

function partial(body: BodyInit | null, range: ByteRange, size: number, from: Headers): Response {
  const headers = new Headers(from);

  headers.set('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
  headers.set('Content-Length', String(range.end - range.start + 1));
  headers.set('Accept-Ranges', 'bytes');

  return new Response(body, { status: 206, headers });
}

/** The `Range` header to answer by cutting the host's response: it asked for a part and got the whole file. */
function ignoredRange(request: Request, response: Response): string | null {
  const header = request.headers.get('Range');

  if (!header || request.method !== 'GET') return null;

  if (response.status !== 200 || !response.body) return null;

  return sameFile(request.headers.get('If-Range'), response.headers.get('ETag')) ? header : null;
}

// Any range but the whole file is cut from the file in memory: an asset is 25 MiB at most on Pages.
async function cutFromMemory(header: string, response: Response): Promise<Response> {
  const file = await response.arrayBuffer();
  const range = byteRange(header, file.byteLength);

  if (range === null) return new Response(file, { status: 200, headers: response.headers });

  if (range === 'unsatisfiable') {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${file.byteLength}` } });
  }

  return partial(file.slice(range.start, range.end + 1), range, file.byteLength, response.headers);
}

async function serveAsset(request: Request, assets: Assets): Promise<Response> {
  const response = await assets.fetch(request);
  const header = ignoredRange(request, response);

  if (header === null || byteRange(header, Number.MAX_SAFE_INTEGER) === null) return response;

  const stated = Number(response.headers.get('Content-Length') ?? Number.NaN);
  const asked = stated > 0 ? byteRange(header, stated) : null;

  // The whole file from its first byte (how every video starts) streams straight through.
  if (asked !== null && asked !== 'unsatisfiable' && asked.end - asked.start + 1 === stated) {
    return partial(response.body, asked, stated, response.headers);
  }

  return cutFromMemory(header, response);
}

export default {
  async fetch(request: Request, env: { ASSETS: Assets }): Promise<Response> {
    const url = new URL(request.url);
    const { prefix, path } = splitLocale(url.pathname.replace(/\/$/, '') || '/');
    const target = redirectPath(path, prefix);
    // Only the production alias redirects. Branch previews remain usable for review.
    if (url.hostname === 'leclap.pages.dev' || target) {
      const destination = new URL(target ?? `${url.pathname}${url.search}`, url);

      if (target) destination.search = url.search;

      if (url.hostname === 'leclap.pages.dev') {
        destination.protocol = 'https:';
        destination.host = 'leclap.dev';
      }

      return Response.redirect(destination.toString(), 301);
    }

    const utility = utilityPaths.includes(path) || /^\/templates\/[^/]+\/edit$/.test(path);

    if (utility) {
      // A fixed noindex shell keeps dynamic editor URLs working after enabling real 404s.
      const shell = new URL(`${prefix}/app-shell`, url);
      const response = await env.ASSETS.fetch(new Request(shell, request));
      const headers = new Headers(response.headers);
      headers.set('X-Robots-Tag', 'noindex, follow');
      headers.set('Cache-Control', 'no-cache');

      return new Response(response.body, { status: response.status, headers });
    }

    // 404.html disables Pages' implicit SPA fallback. Unknown paths now retain HTTP 404.
    return serveAsset(request, env.ASSETS);
  },
};
