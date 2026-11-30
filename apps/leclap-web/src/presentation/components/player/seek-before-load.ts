// A seek on a video that hasn't loaded yet. Players that wait for a request (`preload="none"`) know no length
// until something loads, so a click on the bar would land on "50% of 0 s" and the film would start from 0:00.
// Instead the click's share of the bar is kept, the video's metadata (its index, a few kilobytes) is fetched,
// and the seek lands where the bar was clicked as soon as the length is known.

/** The time a share of the bar stands for, or null while the length is unknown. */
export const timeAtShare = (share: number, duration: number): number | null => {
  if (!Number.isFinite(duration) || duration <= 0) return null;

  return Math.min(Math.max(share, 0), 1) * duration;
};

/** The latest share asked for on each video still waiting for its metadata. */
const pending = new WeakMap<HTMLVideoElement, number>();

function landPending(video: HTMLVideoElement): void {
  const share = pending.get(video);

  pending.delete(video);

  if (share === undefined) return;

  const time = timeAtShare(share, video.duration);

  if (time !== null) video.currentTime = time;
}

/** Seek to a share of the bar now, or as soon as the video knows its length. */
export function seekShareWhenReady(video: HTMLVideoElement, share: number): void {
  const now = timeAtShare(share, video.duration);

  if (now !== null) {
    video.currentTime = now;

    return;
  }

  const waiting = pending.has(video);

  pending.set(video, share);

  if (waiting) return;

  video.addEventListener(
    'loadedmetadata',
    () => {
      landPending(video);
    },
    { once: true }
  );

  if (video.readyState > 0) return;

  if (video.preload === 'none') video.preload = 'metadata';
  video.load();
}
