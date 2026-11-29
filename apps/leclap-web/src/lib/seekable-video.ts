// A video the server can't seek: some static hosts (the *.pages.dev preview deployments among them) answer a
// byte-range request with the whole file, and the browser then reports no seekable range. Every seek snaps
// back to 0:00: a click on a player's progress bar restarts the clip, and a scroll-scrubbed frame stays on
// its first (often black) frame. leclap.dev serves ranges, so there this never fires.
//
// The fix is one page-wide listener, not a per-player patch: when a same-origin video loads with nothing
// seekable, it is fetched once as a whole and swapped for an in-memory copy, which is always seekable. Its
// time and play state carry over, and a synthetic scroll lets the scroll-driven frames seek again.

interface Seekable {
  length: number;
  end: (index: number) => number;
}

/** A loaded video with a real duration but no seekable range (or one that ends at 0). */
export const cannotSeek = (seekable: Seekable, duration: number): boolean =>
  Number.isFinite(duration) && duration > 0 && (seekable.length === 0 || seekable.end(seekable.length - 1) <= 0);

/** Only the site's own files are fetched whole (never a blob, a data URL or another host). */
export const isSameOrigin = (url: string, origin: string): boolean => {
  if (!url.startsWith('http')) return false;

  return new URL(url).origin === origin;
};

const swapped = new WeakSet<HTMLVideoElement>();

async function playFromMemory(video: HTMLVideoElement, src: string): Promise<void> {
  const response = await fetch(src);

  if (!response.ok) return;

  const resume = video.currentTime;
  const playing = !video.paused;

  video.addEventListener(
    'loadedmetadata',
    () => {
      if (resume > 0) video.currentTime = resume;

      if (playing) video.play().catch(() => {});
      globalThis.dispatchEvent(new Event('scroll'));
    },
    { once: true }
  );
  video.src = URL.createObjectURL(await response.blob());
}

function onLoadedMetadata(event: Event): void {
  const video = event.target;

  if (!(video instanceof HTMLVideoElement) || swapped.has(video)) return;

  if (!cannotSeek(video.seekable, video.duration)) return;

  if (!isSameOrigin(video.currentSrc, globalThis.location.origin)) return;

  swapped.add(video);
  playFromMemory(video, video.currentSrc).catch(() => {});
}

/** Media events don't bubble, so the listener captures them on their way down to each video. */
export function watchUnseekableVideos(): void {
  document.addEventListener('loadedmetadata', onLoadedMetadata, true);
}
