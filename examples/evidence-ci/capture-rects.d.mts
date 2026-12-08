// Deprecated since @leclap/cli 0.9.0: use `leclap capture` / `leclap attach`; this file is removed in the next minor.
export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface CaptureRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface EvidenceContent {
  viewports: { name: string; sides: Record<string, unknown>[]; [key: string]: unknown }[];
  [key: string]: unknown;
}
export function captureRect(box: BoundingBox, scale: number): CaptureRect;
export function withCapturedRect(
  content: EvidenceContent,
  options: { viewport: string; side: number; rect: CaptureRect | null; focus?: 'zoom' | 'spotlight' }
): EvidenceContent;
export function redactRects(
  boxes: BoundingBox[],
  scale: number,
  capture: { width: number; height: number },
  selectors?: string[]
): { rects: CaptureRect[]; warnings: string[] };
export function redactMatches(
  matches: { selector: string; boxes: BoundingBox[] }[],
  scale: number,
  capture: { width: number; height: number }
): { rects: CaptureRect[]; warnings: string[] };
export function withCapturedRedact(
  content: EvidenceContent,
  options: { viewport: string; side: number; rects: CaptureRect[] }
): EvidenceContent;
