// Pure geometry helpers shared by the OverlayCanvas editor. They convert between
// the absolute video-pixel units the compiler emits (drawtext is absolute px) and
// the preview box's own pixel/fraction space, so what the author sees on the frame
// matches the rendered video (WYSIWYG sizing).

import { authoredFrame } from 'ffmpeg-video-composer/src/core/resolution.ts';
import type { FrameFormat } from './templateEditorModel';

// The frame height the absolute `fontsize` is written against, per format: the engine's authored frame
// (landscape 720, portrait 1280, square 1080, feed 900, classic 720, cinema 720, tall 1080). It grows with
// `global.resolution` by the same factor as the frame, so it is the same at every resolution and the preview
// matches the export size at 720p, 1080p and beyond.
export const refVideoHeight = (orientation: FrameFormat): number => authoredFrame(orientation)[1];

// Preview px shown for a video-px `fontsize`, given the preview box height.
export const previewFontPx = (fontsize: number, previewH: number, orientation: FrameFormat): number =>
  fontsize * (previewH / refVideoHeight(orientation));

// Back-compute the video-px `fontsize` from a dragged preview height, clamped to
// a sane authoring range.
export const fontSizeFromPreview = (draggedH: number, previewH: number, orientation: FrameFormat): number =>
  Math.min(300, Math.max(8, Math.round((draggedH / previewH) * refVideoHeight(orientation))));

// Clamp a pointer offset within the box to a [0, 1] fraction.
export const clampFraction = (value: number, size: number): number => Math.min(1, Math.max(0, value / size));

// Proportional radial resize: the new video-px `fontsize` for a corner-handle drag, scaling the
// grab-time font size by how much the pointer's distance from the box centre has changed. Clamped to
// the same authoring range as `fontSizeFromPreview`.
export const fontSizeFromResize = (startFontsize: number, startDist: number, currentDist: number): number =>
  Math.min(300, Math.max(8, Math.round(startFontsize * (currentDist / (startDist || 1)))));
