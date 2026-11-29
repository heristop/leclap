// The positionable overlay layers of a visual section, in a sibling of model.ts for its max-lines budget.
import type { MediaChoice, OverlayFit, OverlayFlip, Reveal, ShapeSpec, WatermarkPosition } from './model';

// A looping animated overlay (.apng/.webp/.gif/.webm) composited over a visual section — a brand
// border, falling confetti, an icon flourish. `url` is a library path (/assets/animations/x.apng)
// or an uploaded blob/data URL; `label` is the library name or uploaded filename, shown in the picker.
// `position`/`scale` tune the overlay for the template: "x:y" output px and "w:h" pre-composite px
// (-1 = keep aspect). Both optional — omitted means top-left at the file's native size.
export interface AnimationOverlay {
  // Editor-only stable key for list rendering/reorder; never written to the descriptor. Optional so
  // the picker can emit a transient overlay (url+label) before the list wrapper attaches an id.
  id?: string;
  url: string;
  label?: string;
  position?: string;
  scale?: string;
  // How the overlay maps into its "w:h" scale box: 'contain' letterboxes (transparent padding),
  // 'cover' fills and centre-crops. Omitted/'stretch' keeps the free w:h scale (may distort).
  fit?: OverlayFit;
  // Playback extent — exactly one of these is active (the builder's mode control enforces it):
  // `loop` (forever) → `-stream_loop -1`; `loops` (finite count) → `-stream_loop N-1`; `duration`
  // (seconds) → `-stream_loop -1 -t D`. Engine precedence: duration > loops > loop.
  loop?: boolean;
  loops?: number;
  duration?: number;
  // Seconds to delay the overlay before it appears (via -itsoffset). Default 0 = from the beginning.
  start?: number;
  // `persistent` → overlay `eof_action=repeat` (freeze the last frame on end) once the overlay ends.
  persistent?: boolean;
  // Overlay alpha, 0–1. Omitted means fully opaque (1).
  opacity?: number;
  // Clockwise rotation in degrees applied to the overlay before compositing. Omitted/0 = upright.
  rotation?: number;
  // Mirror applied before the rotation (engine hflip/vflip on the overlay leg). Omitted = unmirrored.
  flip?: OverlayFlip;
  // Animated entrance for the overlay (rise/slide/fade), reusing the reveal vocabulary; pass-through.
  motion?: Reveal;
}

// A positionable still-image layer on a video section — dragged/resized exactly like an
// AnimationOverlay, but a static image picked from the library or uploaded. The source is a
// MediaChoice (library / upload / url) so large images stay out of the descriptor (uploads resolve
// to `media://<key>` and are materialized at compile), unlike animations which inline a data: URL.
// `position`/`scale` use the same "x:y" output-px / "w:h" pre-composite-px convention as animations.
// `id` is an editor-only stable key for list rendering/reorder; it is never written to the descriptor.
export interface ImageOverlay {
  id: string;
  choice: MediaChoice;
  position?: string;
  scale?: string;
  // How the image maps into its "w:h" scale box — same convention as AnimationOverlay.fit, so a
  // drag-resized logo can keep its aspect instead of stretching.
  fit?: OverlayFit;
  // Overlay alpha, 0–1. Omitted means fully opaque (1). Same convention as AnimationOverlay.opacity.
  opacity?: number;
  // Clockwise rotation in degrees applied to the image before compositing. Omitted/0 = upright.
  rotation?: number;
  // Mirror applied before the rotation — same convention as AnimationOverlay.flip. Omitted = unmirrored.
  flip?: OverlayFlip;
  // Show window, in section-relative seconds. `start` = when the image appears (omitted/0 = from the
  // section start); `end` = when it disappears (omitted/0 = until the section ends). Stored on the
  // descriptor input as start/duration (duration = end - start) and lowered by the engine to the
  // overlay filter's timeline enable — unlike AnimationOverlay, whose start/duration are source flags.
  start?: number;
  end?: number;
  // Animated entrance for the image (rise/slide/fade), reusing the reveal vocabulary; pass-through.
  motion?: Reveal;
  // Set when this overlay is a builder-drawn SHAPE element: the vector recipe (kind/colour/corner
  // radius/stroke) the builder rasterized into the choice's PNG data: URL. The builder regenerates
  // the PNG whenever these params change; the engine composites the PNG and ignores this field.
  // Absent on a plain picked/uploaded image.
  shape?: ShapeSpec;
}

// A whole-video image watermark (descriptor global.watermark) authored once per template — e.g. a
// logo composited over every section. `image` is a MediaChoice (library / upload / url), same
// vocabulary as ImageOverlay.choice, so it reuses markerFromChoice/choiceFromMarker unchanged.
// position/scale/opacity/margin mirror the engine schema's presentation fields verbatim (omitted =
// engine defaults: bottom-right, 0.12, 0.8, 24).
export interface WatermarkChoice {
  image: MediaChoice;
  position?: WatermarkPosition;
  scale?: number;
  opacity?: number;
  margin?: number;
}
