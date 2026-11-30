import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

/** The preview fades over the poster once it plays, and fades back out before it leaves the page. */
const FADE_MS = 280;

/**
 * A library tile's moving preview: the sample's own render, muted and looping, laid over its poster only while
 * the tile has its turn (use-case-previews.ts picks at most one). It is not in the page until then, so a tile at
 * rest fetches and decodes nothing, and it leaves again a fade after the turn ends, which also stops its download:
 * the renders are encoded for streaming, so a turn only pulls the seconds it shows.
 */
export const TilePreview = ({ src, playing }: { src: string; playing: boolean }) => {
  const [present, setPresent] = useState(false);
  const [started, setStarted] = useState(false);

  if (playing && !present) setPresent(true);

  useEffect(() => {
    if (playing || !present) return () => {};

    const timer = setTimeout(() => {
      setPresent(false);
      setStarted(false);
    }, FADE_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [playing, present]);

  if (!present) return null;

  return (
    <video
      src={src}
      muted
      autoPlay
      loop
      playsInline
      disableRemotePlayback
      preload="auto"
      aria-hidden="true"
      tabIndex={-1}
      onPlaying={() => {
        setStarted(true);
      }}
      className={cn(
        'pointer-events-none absolute inset-0 size-full object-contain opacity-0 transition-opacity duration-300 ease-out',
        started && playing && 'opacity-100'
      )}
    />
  );
};
