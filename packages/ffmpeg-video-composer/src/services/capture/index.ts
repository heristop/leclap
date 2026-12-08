// The evidence capture API: the pointer recorder and rect converters a Playwright flow drives, and the recorder that
// runs a flow per viewport. Node only; Playwright itself is loaded from the project by launch.ts alone.
export * from './cursor';
export * from './rects';
export * from './errors';
export * from './types';
export { launchCaptureBrowser, type LaunchOptions } from './launch';
export { createHostGuard, type HostGuard } from './host-guard';
export { recordEvidence, type RecordEvidenceOptions, type RecordedSide } from './record';
export { applyRecordedSides } from './content';
export { flowFromSteps, type CaptureStep } from './steps';
