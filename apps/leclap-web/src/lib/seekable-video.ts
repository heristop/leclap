// A video the server can't seek: a static host that answers a byte-range request with the whole file leaves the
// browser with no seekable range, and every seek snaps back to 0:00: a click on a player's progress bar restarts
// the clip, and a scroll-scrubbed frame stays on its first (often black) frame.
//
// LeClap's own hosting serves ranges (the CDN on leclap.dev, the Pages handler on previews: see
// hosting/pages-worker.ts), so there this never fires. It is the safety net for any other host: when a same-origin
// video loads with nothing seekable, it is fetched once as a whole and swapped for an in-memory copy, which is
// always seekable. That costs a second download and a reload of the clip, and seeking only works once it has
// landed, so it is no substitute for a host that serves ranges. Its time and play state carry over, and a
// synthetic scroll lets the scroll-driven frames seek again.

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

export async function playFromMemory(video: HTMLVideoElement, src: string): Promise<void> {
  const response = await fetch(src);

  if (!response.ok) return;

  // The whole file first: the video plays on while it downloads, and resumes from where it has got to by then.
  const file = await response.blob();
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
  video.src = URL.createObjectURL(file);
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
