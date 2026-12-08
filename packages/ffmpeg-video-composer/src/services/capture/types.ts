// What a capture calls on Playwright, as structural types: nothing here imports Playwright, so the engine's
// published declarations do not need it installed.
import type { Boxed, CursorPage, CursorRecorder } from './cursor';
import type { HostGuard } from './host-guard';

export interface LocatorLike extends Boxed {
  first(): LocatorLike;
  all(): Promise<LocatorLike[]>;
  fill(text: string): Promise<void>;
  waitFor(): Promise<void>;
}

export interface VideoLike {
  path(): Promise<string>;
}

export interface PageLike extends CursorPage {
  goto(url: string): Promise<unknown>;
  url(): string;
  locator(selector: string): LocatorLike;
  waitForLoadState(state?: string): Promise<void>;
  keyboard: { press(key: string): Promise<void> };
  video(): VideoLike | null;
  close(): Promise<void>;
}

export interface RouteLike {
  request(): { url(): string };
  abort(reason?: string): Promise<void>;
  continue(): Promise<void>;
}

export interface ContextLike {
  newPage(): Promise<PageLike>;
  close(): Promise<void>;
  route(url: string, handler: (route: RouteLike) => Promise<void> | void): Promise<void>;
  on(event: 'page', listener: (page: PageLike) => void): void;
  setDefaultTimeout(ms: number): void;
  setDefaultNavigationTimeout(ms: number): void;
}

export interface BrowserLike {
  newContext(options: Record<string, unknown>): Promise<ContextLike>;
  close(): Promise<void>;
  on?(event: 'disconnected', listener: () => void): void;
  /** Set by `launchCaptureBrowser({ allowHosts })`: what the network layer refused during a run. */
  guard?: HostGuard;
}

export interface ChromiumLike {
  launch(options: { args?: string[] }): Promise<BrowserLike>;
}

export interface CaptureViewport {
  name: string;
  width: number;
  height: number;
}

export type CaptureSide = 'before' | 'after';

export interface FlowContext {
  page: PageLike;
  /** Always given, as in capture.spec.ts; its track is written only with `cursor: true`. */
  cursor: CursorRecorder;
  viewport: CaptureViewport;
  /** Also the context's baseURL, so `page.goto('/')` works. */
  baseUrl: string;
}
