// The offline service worker (public/sw.js) must leave media to the browser. A cached video replayed for a
// range request comes back whole (a 200 with no Content-Range), and the browser then reports nothing seekable:
// every click on a player's progress bar restarts the clip. This loads the real worker in a sandbox and checks
// which requests it answers.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

type Handler = (event: unknown) => void;

const loadWorker = () => {
  const handlers: Record<string, Handler> = {};
  const source = readFileSync(fileURLToPath(new URL('../../public/sw.js', import.meta.url)), 'utf8');
  const self = {
    location: { origin: 'https://leclap.dev' },
    addEventListener: (type: string, handler: Handler) => {
      handlers[type] = handler;
    },
  };

  const caches = {
    match: () => Promise.resolve(undefined),
    open: () => Promise.resolve({ put: () => Promise.resolve() }),
  };
  const fetch = () => Promise.resolve(new Response(''));

  vm.runInNewContext(source, { self, caches, fetch, URL, Promise });

  return handlers;
};

const fetchEvent = (path: string, init: { destination?: string; headers?: Record<string, string> } = {}) => {
  const respondWith = vi.fn();

  return {
    respondWith,
    request: {
      method: 'GET',
      mode: 'no-cors',
      url: `https://leclap.dev${path}`,
      destination: init.destination ?? '',
      headers: new Headers(init.headers),
    },
  };
};

describe('service worker', () => {
  const { fetch: onFetch } = loadWorker();

  it('leaves a range request to the browser, so a video stays seekable', () => {
    const event = fetchEvent('/videos/films/leclap-showcase.en.mp4', { headers: { range: 'bytes=5000000-' } });

    onFetch(event);

    expect(event.respondWith).not.toHaveBeenCalled();
  });

  it('never answers for a video or audio element, even without a range', () => {
    for (const destination of ['video', 'audio']) {
      const event = fetchEvent('/videos/home/evidence/pr-139.mp4', { destination });

      onFetch(event);

      expect(event.respondWith, destination).not.toHaveBeenCalled();
    }
  });

  it('never caches the site’s video files, even fetched whole', () => {
    const event = fetchEvent('/videos/films/leclap-showcase.en.mp4');

    onFetch(event);

    expect(event.respondWith).not.toHaveBeenCalled();
  });

  it('keeps serving the site’s other assets from its cache', () => {
    const event = fetchEvent('/assets/index.js', { destination: 'script' });

    onFetch(event);

    expect(event.respondWith).toHaveBeenCalled();
  });
});
