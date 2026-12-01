import path from 'node:path';
import pc from 'picocolors';
import { inNewRequestBudget, type CompileReporter, type QcReport } from 'ffmpeg-video-composer';
import { degradedSummary } from './render-capability.js';
import { LiveRenderer, finishSuccess, makeReporter } from './render-progress.js';
import { errorMessage } from './render-errors.js';
import { reportQc } from './render-qc.js';
import { printPoster, type PosterOutcome } from './poster.js';
import { printPreview, type PreviewOutcome } from './preview.js';
import { printPrBlock } from './pr-block.js';
import { fail, hint } from './ui.js';
import { watchPaths } from './watch.js';

/** What `leclap render --watch` needs from the render options. */
export interface WatchOptions {
  templatePath: string;
  templateFile?: string;
  projectConfig: { buildDir: string; assetsDir?: string };
  /** The content file and the project file, watched with the template and the assets. */
  watchFiles?: string[];
  quiet: boolean;
  /** The filters the current pass dropped (set by the capability gate before each compile). */
  degraded?: string[];
  qc?: QcReport;
  posterOutcome: { current?: PosterOutcome };
  previewOutcome: { current?: PreviewOutcome };
  prBlockOutcome: { current?: string };
}

type CompilePass = (reporter: CompileReporter) => Promise<string>;

// --watch: render once, then re-render on template/asset changes until Ctrl-C. A failed pass is
// reported but never exits, so the loop survives typos while you edit.
export async function renderWatch(opts: WatchOptions, compile: CompilePass): Promise<void> {
  let busy = false;
  let queued = false;

  async function pass(): Promise<void> {
    if (busy) {
      queued = true;

      return;
    }

    busy = true;

    try {
      await watchPass(opts, compile);
    } finally {
      busy = false;

      // A queued pass is a request of its own: started from here, it would run in this pass's budget.
      if (queued) {
        queued = false;
        inNewRequestBudget(pass).catch(() => {});
      }
    }
  }

  await pass();

  const watched = [opts.templateFile, opts.projectConfig.assetsDir, ...(opts.watchFiles ?? [])];
  const targets = watched.filter((p): p is string => Boolean(p));
  const stopWatching = watchPaths(targets, () => {
    pass().catch(() => {});
  });

  // Tear the watchers down on Ctrl-C so the process can exit cleanly instead of leaking them.
  process.once('SIGINT', () => {
    stopWatching();
    process.exit(130);
  });

  console.log(hint(`  watching ${pc.bold(path.basename(opts.templatePath))} + assets — ctrl-c to stop`));
}

// A single watch render: live region, but errors are printed and swallowed (the watcher keeps running).
async function watchPass(opts: WatchOptions, compile: CompilePass): Promise<void> {
  const label = `Rendering ${pc.bold(path.basename(opts.templatePath))}…`;
  const live = process.stdout.isTTY ? new LiveRenderer(label) : null;
  const { reporter, flushLog } = makeReporter(opts.projectConfig.buildDir, live);
  const startedAt = Date.now();

  if (live) live.start();

  try {
    const output = await compile(reporter);
    flushLog();
    finishSuccess(output, startedAt, live, null, degradedSummary(opts.degraded ?? []));
    printPoster(opts.posterOutcome.current, opts.quiet);
    printPreview(opts.previewOutcome.current, opts.quiet);
    printPrBlock(opts.prBlockOutcome.current, opts.quiet);
    reportQc(opts.qc, false);
  } catch (error) {
    flushLog();
    live?.finishError();
    console.error(fail(errorMessage(error)));
  }
}
