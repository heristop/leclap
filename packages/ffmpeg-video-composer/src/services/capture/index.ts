// The evidence capture API: the pointer recorder and rect converters a Playwright flow drives, and the recorder that
// runs a flow per viewport. Node only; Playwright itself is loaded from the project by launch.ts alone.
export {
  cursorEvent,
  cursorKindOf,
  cursorTrack,
  pageCursorAt,
  recordCursor,
  withCapturedCursor,
  type CursorPage,
  type CursorRecorder,
  type EvidenceContent,
  type PageCursor,
} from './cursor';
export {
  captureRect,
  redactMatches,
  redactRects,
  withCapturedRect,
  withCapturedRedact,
  type CaptureRect,
} from './rects';
export { CaptureError, type CaptureErrorCode } from './errors';
export type {
  BrowserLike,
  CaptureSide,
  CaptureViewport,
  ChromiumLike,
  ContextLike,
  FlowContext,
  LocatorLike,
  PageLike,
  RouteLike,
  VideoLike,
} from './types';
export { launchCaptureBrowser, type LaunchOptions } from './launch';
export { recordEvidence, type RecordEvidenceOptions, type RecordedSide } from './record';
export { applyRecordedSides } from './content';
export { flowFromSteps, type CaptureStep } from './steps';
