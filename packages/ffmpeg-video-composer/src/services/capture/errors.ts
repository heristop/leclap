export type CaptureErrorCode =
  | 'capture_playwright_missing'
  | 'capture_browser_missing'
  | 'capture_host_refused'
  | 'capture_name_invalid'
  | 'capture_timeout'
  | 'capture_aborted';

/** A failure of a capture run the caller can name: the code says which, the message says what to do. */
export class CaptureError extends Error {
  readonly code: CaptureErrorCode;

  constructor(code: CaptureErrorCode, message: string) {
    super(message);
    this.name = 'CaptureError';
    this.code = code;
  }
}
