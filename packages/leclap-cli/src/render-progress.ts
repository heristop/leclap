import { writeFileSync } from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import type { CompileReporter } from 'ffmpeg-video-composer';
import { summaryLine } from './render-format.js';
import { accent, meter } from './theme.js';
import { hint } from './ui.js';

// A live, in-place render region for an interactive TTY: a header line (spinner + label + progress bar
// + percent + elapsed) above a scrolling tail of the most recent engine/ffmpeg log lines. Each repaint
// rewinds over the previously printed block (cursor-up + clear-to-end) and reprints, so the detail
// "streams" without flooding scrollback. On success the whole block is erased and collapses to a single
// summary line; on error the tail is left on screen so the failing context stays visible.

const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const BAR_WIDTH = 16;
const TAIL_SIZE = 6;
const FRAME_MS = 80;

const CURSOR_HIDE = '\x1b[?25l';
const CURSOR_SHOW = '\x1b[?25h';

export class LiveRenderer {
  private readonly stream: NodeJS.WriteStream;
  private readonly label: string;
  private readonly startedAt: number;
  private readonly tail: string[] = [];
  private fraction = 0;
  private frame = 0;
  private printedLines = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  // Restore the cursor if the process is interrupted mid-render — start() hides it, and without this
  // a Ctrl-C between start() and finish* leaves the user's shell with a permanently hidden cursor.
  private readonly onSigint = (): void => {
    this.stop();
    this.stream.write(CURSOR_SHOW);
    process.exit(130);
  };

  constructor(label: string, stream: NodeJS.WriteStream = process.stdout) {
    this.label = label;
    this.stream = stream;
    this.startedAt = Date.now();
  }

  start(): void {
    this.stream.write(CURSOR_HIDE);
    process.on('SIGINT', this.onSigint);
    this.paint();
    this.timer = setInterval(() => {
      this.frame = (this.frame + 1) % SPINNER_FRAMES.length;
      this.paint();
    }, FRAME_MS);
  }

  update(fraction: number): void {
    if (Number.isFinite(fraction)) this.fraction = Math.max(this.fraction, fraction);
  }

  pushLog(line: string): void {
    const trimmed = line.replace(/\s+$/, '');

    if (!trimmed) return;

    this.tail.push(trimmed);

    if (this.tail.length > TAIL_SIZE) this.tail.shift();
  }

  // Erase the live block and collapse to the single summary line.
  finishSuccess(summary: string): void {
    this.stop();
    this.erase();
    this.stream.write(`${summary}\n${CURSOR_SHOW}`);
  }

  // Stop animating but leave the last painted block (header + tail) on screen so the failure context
  // is preserved; the caller prints the error report below it.
  finishError(): void {
    this.stop();
    this.paint();
    this.stream.write(CURSOR_SHOW);
  }

  private stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }

    process.removeListener('SIGINT', this.onSigint);
  }

  private erase(): void {
    if (this.printedLines === 0) return;
    this.stream.write(`\x1b[${this.printedLines}A\r\x1b[0J`);
    this.printedLines = 0;
  }

  private paint(): void {
    this.erase();

    // `columns` can be 0 or undefined on some ptys; both fall back to 80, and a 40-col floor keeps the
    // tail from collapsing to nothing (truncate() empties anything narrower than its prefix).
    const columns = (this.stream as { columns?: number }).columns;
    const width = Math.max(40, columns && columns > 0 ? columns : 80);
    const spinner = accent(SPINNER_FRAMES[this.frame]);
    const pct = Math.round(Math.max(0, Math.min(1, this.fraction)) * 100);
    const elapsed = ((Date.now() - this.startedAt) / 1000).toFixed(1);
    const header = `${spinner} ${this.label}  ${meter(this.fraction, BAR_WIDTH)} ${pc.dim(`${pct}%`)}  ${pc.dim(`${elapsed}s`)}`;

    const lines = [header, ...this.tail.map((l) => `  ${pc.dim('›')} ${pc.dim(truncate(l, width - 4))}`)];
    this.stream.write(`${lines.join('\n')}\n`);
    // Count PHYSICAL rows, not logical lines: the header is not truncated and can wrap on a narrow
    // terminal, so erase() must rewind the rows the block actually occupies or it corrupts the block.
    this.printedLines = lines.reduce((rows, line) => rows + Math.max(1, Math.ceil(visibleWidth(line) / width)), 0);
  }
}

function truncate(text: string, max: number): string {
  if (max <= 1) return '';

  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// Visible column count of a styled line: strip ANSI SGR escapes (colour/dim) so wrapped-row math
// isn't thrown off by the non-printing bytes picocolors adds. The ESC (U+001B) is built via
// fromCharCode so the source carries no control-character literal in the regex.
const ANSI_SGR = new RegExp(`${String.fromCodePoint(27)}\\[[0-9;]*m`, 'g');

function visibleWidth(text: string): number {
  return text.replace(ANSI_SGR, '').length;
}

// The reporter of a non-verbose `leclap render`: engine logs teed to build/render.log and the live region,
// then the success summary.
export interface ReporterBundle {
  reporter: CompileReporter;
  flushLog: () => void;
  logRel: string;
}

// Build the log-teeing reporter + live region for a non-verbose render.
export function makeReporter(buildDir: string, live: LiveRenderer | null): ReporterBundle {
  const logPath = path.join(buildDir, 'render.log');
  const logLines: string[] = [];

  const reporter: CompileReporter = {
    onProgress: (fraction) => live?.update(fraction),
    onLog: ({ level, message }) => {
      logLines.push(`${level.padEnd(5)} ${message}`);

      if (level !== 'debug') live?.pushLog(message);
    },
  };

  function flushLog(): void {
    try {
      writeFileSync(logPath, `${logLines.join('\n')}\n`);
    } catch {
      // A log-file write failure must never mask the render result.
    }
  }

  return { reporter, flushLog, logRel: path.relative(process.cwd(), logPath) };
}

// Print the success summary, optionally with the log-path hint, via the live region when present.
export function finishSuccess(
  output: string,
  startedAt: number,
  live: LiveRenderer | null,
  logRel: string | null,
  degraded = ''
): void {
  const summary = summaryLine(output, startedAt, process.cwd(), Date.now(), degraded);
  const block = logRel ? `${summary}\n${hint(`  full log → ${logRel}`)}` : summary;

  if (live) {
    live.finishSuccess(block);

    return;
  }

  console.log(block);
}
