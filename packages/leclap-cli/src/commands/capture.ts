import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { defineCommand } from 'citty';
import {
  applyRecordedSides,
  launchCaptureBrowser,
  recordEvidence,
  type CaptureSide,
  type CaptureViewport,
  type EvidenceContent,
  type FlowContext,
  type RecordedSide,
} from 'ffmpeg-video-composer';
import { collectRepeated } from '../render-args.js';
import { CONFIG_ARG, projectFileFor } from '../project-file.js';
import { withServedApp } from '../served-app.js';
import { fail, step, success } from '../ui.js';

// `leclap capture <before|after> --flow <file.mjs>`: record one side of an evidence comparison by running the flow
// file's default export in Chromium at each viewport of leclap.config.json. With `--serve` the CLI builds and serves
// the app first and stops it afterwards, on Ctrl-C too.

export interface CaptureOptions {
  side: string;
  flow: string;
  cwd: string;
  config?: string;
  baseUrl?: string;
  /** Hosts besides the base URL's that the page may reach; none given, the network is not restricted. */
  allowHost?: string[];
  content?: string;
  rawDir?: string;
  highlight?: string;
  redact?: string;
  focus?: string;
  cursor?: boolean;
  app?: string;
  serve?: string;
  build?: string;
  port?: string;
  json?: boolean;
}

export interface CaptureDeps {
  launch?: typeof launchCaptureBrowser;
  record?: typeof recordEvidence;
}

export interface CaptureReport {
  ok: boolean;
  stdout: string;
  stderr: string[];
}

type Flow = (ctx: FlowContext) => Promise<void>;

const DEFAULT_PORT = 4173;
const SIDES: readonly string[] = ['before', 'after'];

function problem(message: string): CaptureReport {
  return { ok: false, stdout: '', stderr: [message] };
}

function isSide(side: string): side is CaptureSide {
  return SIDES.includes(side);
}

async function loadFlow(file: string, cwd: string): Promise<Flow> {
  const resolved = path.resolve(cwd, file);

  if (!existsSync(resolved)) throw new Error(`--flow: ${resolved} not found`);

  const loaded = (await import(pathToFileURL(resolved).href)) as { default?: unknown };

  if (typeof loaded.default !== 'function') {
    throw new Error(`--flow: ${resolved} must export a default function (ctx) => Promise<void>`);
  }

  return loaded.default as Flow;
}

async function loadViewports(options: CaptureOptions): Promise<CaptureViewport[]> {
  const project = await projectFileFor(options.cwd, options.config);
  const viewports = project?.file.viewports ?? [];

  if (viewports.length === 0) throw new Error('leclap.config.json lists no viewports: add { name, width, height }');

  return viewports.map(({ name, width, height }) => ({ name, width, height }));
}

async function readContent(file: string): Promise<EvidenceContent> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as EvidenceContent;
  } catch {
    throw new Error(`--content: ${file} is not readable JSON (the copy of the comparison, e.g. pr/content.json)`);
  }
}

// Before the browser launches: a content file that cannot take the recording fails now, not after minutes of video.
function assertContentFits(content: EvidenceContent, file: string, wanted: Plan, cwd: string): void {
  const shown = path.relative(cwd, file) || file;

  // The parsed JSON may be anything, `null` included.
  const viewports: unknown = (content as { viewports?: unknown } | null)?.viewports;

  if (!Array.isArray(viewports)) {
    throw new Error(`${shown} has no viewports[]: start from the skeleton in the evidence skill`);
  }

  const entries = viewports as ({ name?: unknown; sides?: unknown[] } | null)[];
  function listed(name: string) {
    return entries.find((item) => item?.name === name);
  }
  const missing = wanted.viewports.find((viewport) => !listed(viewport.name));

  if (missing) throw new Error(`viewport "${missing.name}" is not in ${shown}`);

  const sideIndex = wanted.side === 'before' ? 0 : 1;
  const sideless = wanted.viewports.find((viewport) => !listed(viewport.name)?.sides?.[sideIndex]);

  if (sideless) {
    throw new Error(
      `viewport "${sideless.name}" in ${shown} has no ${wanted.side} side (a walkthrough has one side: record \`before\`)`
    );
  }
}

function parsePort(port: string | undefined): number {
  const value = port === undefined ? DEFAULT_PORT : Number(port);

  if (!Number.isInteger(value) || value < 1 || value > 65_535) throw new Error(`--port: ${port} is not a port`);

  return value;
}

interface Plan {
  side: CaptureSide;
  flow: Flow;
  viewports: CaptureViewport[];
  contentFile: string;
  rawDir: string;
  redact: string[];
  focus?: 'zoom' | 'spotlight';
}

// The flags that only mean something with `--serve`, and the one that contradicts it.
function serveFlagProblem(options: CaptureOptions): string | null {
  if (options.serve !== undefined) {
    return options.baseUrl === undefined
      ? null
      : '--base-url cannot be used with --serve: the served app has its own url';
  }

  const stray = [
    options.app === undefined ? '' : '--app',
    options.build === undefined ? '' : '--build',
    options.port === undefined ? '' : '--port',
  ].filter(Boolean);

  return stray.length > 0 ? `${stray.join(', ')} only apply with --serve` : null;
}

async function plan(options: CaptureOptions): Promise<Plan | CaptureReport> {
  if (!isSide(options.side)) return problem('capture side must be before or after');

  if (options.focus !== undefined && options.focus !== 'zoom' && options.focus !== 'spotlight') {
    return problem('--focus must be zoom or spotlight');
  }

  const stray = serveFlagProblem(options);

  if (stray) return problem(stray);

  const redact = (options.redact ?? '')
    .split(',')
    .map((selector) => selector.trim())
    .filter(Boolean);

  return {
    side: options.side,
    flow: await loadFlow(options.flow, options.cwd),
    viewports: await loadViewports(options),
    contentFile: path.resolve(options.cwd, options.content ?? 'pr/content.json'),
    rawDir: path.resolve(options.cwd, options.rawDir ?? 'pr/raw'),
    redact,
    focus: options.focus,
  };
}

async function recordAt(baseUrl: string, options: CaptureOptions, wanted: Plan, deps: CaptureDeps) {
  // No allowlist unless asked: `--allow-host` turns the guard on for the base host and those.
  const extra = options.allowHost ?? [];
  const guard = extra.length > 0 ? { allowHosts: [new URL(baseUrl).hostname, ...extra] } : {};
  const browser = await (deps.launch ?? launchCaptureBrowser)({ ...guard, resolveFrom: options.cwd });

  try {
    return await (deps.record ?? recordEvidence)({
      browser,
      side: wanted.side,
      baseUrl,
      viewports: wanted.viewports,
      flow: wanted.flow,
      rawDir: wanted.rawDir,
      highlight: options.highlight,
      redact: wanted.redact,
      cursor: options.cursor,
      ...guard,
    });
  } finally {
    await browser.close();
  }
}

async function recordSide(options: CaptureOptions, wanted: Plan, deps: CaptureDeps): Promise<RecordedSide[]> {
  const { serve } = options;

  const fixed = options.baseUrl ?? `http://localhost:${DEFAULT_PORT}`;

  if (serve === undefined) return recordAt(fixed, options, wanted, deps);

  const served = {
    dir: path.resolve(options.cwd, options.app ?? '.'),
    build: options.build,
    serve,
    port: parsePort(options.port),
  };

  return withServedApp(served, (url) => recordAt(url, options, wanted, deps));
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function summary(recorded: RecordedSide[], side: CaptureSide, cwd: string): string {
  return recorded
    .map((item) => success(`${item.viewport} ${side}: ${path.relative(cwd, item.video) || item.video}`))
    .join('\n');
}

/** Records one side and writes its rects and pointer tracks into the content file. Never throws: errors become the report. */
export async function runCapture(options: CaptureOptions, deps: CaptureDeps = {}): Promise<CaptureReport> {
  try {
    const wanted = await plan(options);

    if ('ok' in wanted) return wanted;

    const content = await readContent(wanted.contentFile);

    assertContentFits(content, wanted.contentFile, wanted, options.cwd);

    const recorded = await recordSide(options, wanted, deps);
    const updated = applyRecordedSides(content, recorded, {
      side: wanted.side,
      focus: wanted.focus,
      contentDir: path.dirname(wanted.contentFile),
    });

    await fs.writeFile(wanted.contentFile, `${JSON.stringify(updated, null, 2)}\n`);

    return {
      ok: true,
      stdout: options.json
        ? `${JSON.stringify(recorded, null, 2)}\n`
        : `${summary(recorded, wanted.side, options.cwd)}\n`,
      stderr: recorded.flatMap((item) => item.warnings.map((warning) => `${item.viewport} ${wanted.side}: ${warning}`)),
    };
  } catch (error) {
    // CaptureError and ServeError carry a message that says what to do: no stack for either.
    return problem(describeError(error));
  }
}

export const capture = defineCommand({
  meta: {
    name: 'capture',
    description: 'Record one side of an evidence comparison from a Playwright flow file, at every project viewport',
  },
  args: {
    side: { type: 'positional', description: 'before or after', required: true },
    flow: { type: 'string', description: 'A .mjs file whose default export is (ctx) => Promise<void>', required: true },
    'allow-host': {
      type: 'string',
      description: 'Restrict the page to the app host plus this host (repeatable); without it nothing is restricted',
    },
    'base-url': { type: 'string', description: 'The app to record (default http://localhost:4173)' },
    content: { type: 'string', description: 'The comparison copy to update (default pr/content.json)' },
    'raw-dir': { type: 'string', description: 'Where the videos go (default pr/raw)' },
    highlight: { type: 'string', description: 'CSS selector of the element to frame on this side' },
    redact: { type: 'string', description: 'CSS selectors (comma separated) pixelated in the video, up to 8 nodes' },
    focus: { type: 'string', description: 'zoom or spotlight on the highlight (after side)' },
    cursor: { type: 'boolean', description: 'Record the pointer for a styled cursor' },
    app: { type: 'string', description: 'The app directory to build and serve (with --serve; default .)' },
    serve: { type: 'string', description: 'Command that serves the app on $PORT and stays in the foreground' },
    build: { type: 'string', description: 'Command that builds the app first (with --serve)' },
    port: { type: 'string', description: 'Port of the served app (default 4173)' },
    json: { type: 'boolean', description: 'Print the recorded sides as JSON' },
    ...CONFIG_ARG,
  },
  async run({ args, rawArgs }) {
    const report = await runCapture({
      side: args.side,
      flow: args.flow,
      cwd: process.cwd(),
      config: args.config,
      baseUrl: args['base-url'],
      allowHost: collectRepeated(rawArgs, 'allow-host'),
      content: args.content,
      rawDir: args['raw-dir'],
      highlight: args.highlight,
      redact: args.redact,
      focus: args.focus,
      cursor: args.cursor,
      app: args.app,
      serve: args.serve,
      build: args.build,
      port: args.port,
      json: args.json,
    });

    process.stdout.write(report.stdout);

    for (const line of report.stderr) console.error(report.ok ? step(line) : `${fail('capture failed')} ${step(line)}`);

    if (!report.ok) process.exitCode = 1;
  },
});
