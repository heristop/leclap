import { useEffect, useRef, useState, type RefObject } from 'react';

/**
 * The concept moment's render when nothing scrubs it (reduced motion, the prerendered page): it waits for the
 * visitor's play. While it plays, one frame loop hands the page the video's cursor as `--clip`, so the excerpt's
 * section and the timeline's bar light up and its playhead moves exactly as they do under the scroll. With
 * `enabled` off (the scroll scrubs the render instead, use-sample-scrub.ts) it stops.
 */
export const useSamplePlayback = ({
  length,
  enabled,
  root,
}: {
  length: number;
  enabled: boolean;
  root: RefObject<HTMLElement | null>;
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!enabled) videoRef.current?.pause();
  }, [enabled]);

  useEffect(() => {
    const element = root.current;

    if (!playing || !element) return () => {};

    let frame = 0;
    const tick = () => {
      const video = videoRef.current;

      if (video) element.style.setProperty('--clip', Math.min(video.currentTime / length, 1).toFixed(4));
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
    };
  }, [playing, length, root]);

  const toggle = () => {
    const video = videoRef.current;

    if (!video) return;

    if (video.paused) {
      video.muted = true;
      video.play().catch(() => {
        setPlaying(false);
      });

      return;
    }
    video.pause();
  };

  return {
    videoRef,
    playing,
    toggle,
    videoEvents: {
      onPlay: () => {
        setPlaying(true);
      },
      onPause: () => {
        setPlaying(false);
      },
    },
  };
};
