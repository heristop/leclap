// The decoded pixel size of an overlay's image. A scale with a `-1` side (or none) is resolved by the engine
// against the image's own size, so the preview boxes need it too: without it they fall back to the FRAME's
// size and a square logo is drawn with the frame's aspect.
import { useEffect, useState } from 'react';
import { isAnimationVideo } from '../editor/animationOverlay';

export interface NaturalSize {
  w: number;
  h: number;
}

/** The natural size of the image at `url`; null when it fails to decode or is a video overlay. */
export function readNaturalSize(url: string, ImageCtor: typeof Image = Image): Promise<NaturalSize | null> {
  if (isAnimationVideo(url)) return Promise.resolve(null);

  return new Promise((resolve) => {
    const image = new ImageCtor();

    image.onload = () => {
      resolve(
        image.naturalWidth > 0 && image.naturalHeight > 0 ? { w: image.naturalWidth, h: image.naturalHeight } : null
      );
    };
    image.onerror = () => {
      resolve(null);
    };
    image.src = url;
  });
}

/** The image's natural size once it has decoded (null before, and for anything that cannot be measured). */
export function useMediaNaturalSize(url: string): NaturalSize | null {
  const [measured, setMeasured] = useState<{ url: string; size: NaturalSize | null } | null>(null);

  useEffect(() => {
    let current = true;

    readNaturalSize(url)
      .then((size) => {
        if (current) setMeasured({ url, size });
      })
      .catch(() => {});

    return () => {
      current = false;
    };
  }, [url]);

  return measured?.url === url ? measured.size : null;
}
