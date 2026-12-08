// Deprecated since @leclap/cli 0.9.0: use `leclap capture` / `leclap attach`; this file is removed in the next minor.
export type CursorEventType = 'move' | 'down' | 'up';
export type CursorKind = 'arrow' | 'hand' | 'ibeam';
export interface CursorEvent {
  t: number;
  x: number;
  y: number;
  type: CursorEventType;
  kind?: CursorKind;
}
export interface CursorTrack {
  version: 1;
  size: [number, number];
  events: CursorEvent[];
}
export interface CursorPage {
  mouse: {
    move(x: number, y: number): Promise<void>;
    down(): Promise<void>;
    up(): Promise<void>;
  };
  waitForTimeout(ms: number): Promise<void>;
  evaluate?(fn: (point: Point) => PageCursor, point: Point): Promise<PageCursor>;
}
/** What the page shows under the pointer: its computed CSS cursor, whether the element takes text, and whether the point is on selectable page text. */
export interface PageCursor {
  cursor: string;
  editable: boolean;
  text?: boolean;
}
export interface Point {
  x: number;
  y: number;
}
export interface Boxed {
  boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null>;
}
export interface CursorRecorder {
  move(x: number, y: number, options?: { steps?: number }): Promise<void>;
  click(target: Point | Boxed, options?: { steps?: number; hold?: number }): Promise<void>;
  track(): CursorTrack;
}
export interface EvidenceContent {
  viewports: { name: string; sides: Record<string, unknown>[]; [key: string]: unknown }[];
  [key: string]: unknown;
}
export const CURSOR_TRACK_VERSION: 1;
export function cursorKindOf(cursor: string, editable: boolean, text?: boolean): CursorKind;
export function pageCursorAt(point: Point): PageCursor;
export function cursorEvent(t: number, x: number, y: number, type: CursorEventType, scale: number): CursorEvent;
export function cursorTrack(size: { width: number; height: number }, events: CursorEvent[]): CursorTrack;
export function recordCursor(
  page: CursorPage,
  options: { size: { width: number; height: number }; scale?: number; now?: () => number }
): CursorRecorder;
export function withCapturedCursor(
  content: EvidenceContent,
  options: { viewport: string; side: number; cursor: string | null }
): EvidenceContent;
