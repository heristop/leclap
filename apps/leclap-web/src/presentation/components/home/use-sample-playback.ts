import { useEffect, useRef, useState } from 'react';
import { useInView } from '@/hooks/useInView';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { excerptPhase, type ExcerptPhase } from './code-tokens.logic';

/**
 * The template section's render: muted, looping, playing while it is on screen and pausing when it leaves.
 * Under reduced motion it waits for the visitor's play. While it plays, one frame loop moves the timeline's
 * playhead (a CSS variable, no re-render) and reports where the render is against the excerpt, re-rendering
 * only when that phase changes.
 */
export const useSamplePlayback = (length: number) => {
  const reduced = useReducedMotion();
  const videoRef = useRef<HTMLVideoElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const [viewRef, inView] = useInView<HTMLElement>({ once: false, threshold: 0.3, rootMargin: '0px' });
  const [playing, setPlaying] = useState(false);
  const [phase, setPhase] = useState<ExcerptPhase>('reveal');
  /** The visitor's last word: `paused` holds it still, `playing` plays it even under reduced motion. */
  const [choice, setChoice] = useState<'none' | 'playing' | 'paused'>('none');

  useEffect(() => {
    const video = videoRef.current;

    if (!video) return;
    video.muted = true;

    const wanted = inView && choice !== 'paused' && (!reduced || choice === 'playing');

    if (wanted) {
      video.play().catch(() => {
        setPlaying(false);
      });

      return;
    }
    video.pause();
  }, [inView, choice, reduced]);

  useEffect(() => {
    if (!playing) return () => {};

    let frame = 0;
    const tick = () => {
      const video = videoRef.current;

      if (video) {
        playheadRef.current?.style.setProperty('--playhead', String(Math.min(video.currentTime / length, 1)));
        setPhase(excerptPhase(video.currentTime));
      }
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
    };
  }, [playing, length]);

  const toggle = () => {
    const video = videoRef.current;

    if (!video) return;

    if (video.paused) {
      setChoice('playing');
      video.play().catch(() => {
        setPlaying(false);
      });

      return;
    }
    setChoice('paused');
    video.pause();
  };

  return {
    viewRef,
    videoRef,
    playheadRef,
    playing,
    phase,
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
