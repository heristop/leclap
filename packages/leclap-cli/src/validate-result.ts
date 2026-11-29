import type { MotionWarning } from 'ffmpeg-video-composer';
import type { Advisory } from './render-fit.js';

// The validator returns this shape; kept local so the formatter is testable without importing engine
// internals. `path` points at the offending descriptor field.
export interface ValidationError {
  path: string;
  message: string;
  code?: string;
  // How to fix it, when the validator knows: one sentence, a replacement value for `path`, and whether
  // that fix is mechanical (`format`) or a creative call (`judgement`). `--json` emits them unchanged.
  hint?: string;
  suggestion?: unknown;
  kind?: 'format' | 'judgement';
}

// The engine's type itself, not a hand-written mirror. A mirror that made `code`/`severity`/`approx`
// optional was strictly weaker than the original: renaming or dropping `approx` upstream would still
// type-check here and just silently stop printing the approximation marker — a confident pixel
// count for a number that was, in fact, guessed. `--json` emits the field unchanged.
export type ValidationWarning = Advisory;

// Present only with `--render`: what the rendered check measured, how long it took, and — when it
// could not render — why, so a report with no rendered findings never reads as a clean render.
export interface RenderSummary {
  measured: number;
  seconds: number;
  unavailable?: string;
}

export interface ValidationResult {
  success: boolean;
  errors?: ValidationError[];
  warnings?: ValidationWarning[];
  // Advisory pacing findings from the motion timeline (and assertions it could not measure); like
  // geometry they never decide `success`.
  motionWarnings?: MotionWarning[];
  render?: RenderSummary;
}
