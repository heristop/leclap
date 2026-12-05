// The shape of a project's own cursor image as the host hands it over (ProjectConfig.cursorImages) and as a skin names
// it. Types only, with no imports: the layout env, the cursor canvas and the image sprite all read them without
// importing one another (layout-cursor-image.ts draws it).

/** The raster types a cursor image may have: each pins FFmpeg's decoder. */
export type CursorImageType = 'png' | 'webp';

/** An image the host loaded for a cursor skin: where FFmpeg reads it, its pixel size and its type from its bytes. */
export interface CursorImage {
  path: string;
  width: number;
  height: number;
  type: CursorImageType;
}

export interface CursorImageSkin {
  image: string;
  hotspot: readonly [number, number];
}
