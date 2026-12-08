// record_capture: record one side (before or after) of an evidence comparison from a running web app, with a local
// Chromium. Registered only with --allow-capture. The browser reaches the configured hosts and nothing else (a
// filtering proxy in the engine enforces it), the flow is data (no script runs), and files land under
// `<output-dir>/captures/<captureId>/`, the one folder of the output dir compose_video may read.

import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import type { McpServer, ServerContext } from '@modelcontextprotocol/server';
import {
  CaptureError,
  flowFromSteps,
  launchCaptureBrowser,
  recordEvidence,
  type BrowserLike,
  type LaunchOptions,
  type RecordEvidenceOptions,
  type RecordedSide,
} from 'ffmpeg-video-composer';
import { z } from 'zod';

import { captureRootOf, realCaptureRoot } from '../compose/capture-root.js';
import type { McpConfig } from '../config.js';

const ACTION_TIMEOUT_MS = 10_000;
const MAX_STEPS = 50;
const MAX_WAIT_MS = 10_000;

const step = z.discriminatedUnion('action', [
  z.object({ action: z.literal('goto'), url: z.string().max(2048) }).strict(),
  z.object({ action: z.literal('click'), selector: z.string().min(1).max(500) }).strict(),
  z.object({ action: z.literal('type'), selector: z.string().min(1).max(500), text: z.string().max(2000) }).strict(),
  z.object({ action: z.literal('press'), key: z.string().min(1).max(50) }).strict(),
  z.object({ action: z.literal('waitFor'), selector: z.string().min(1).max(500) }).strict(),
  z.object({ action: z.literal('wait'), ms: z.number().int().min(0).max(MAX_WAIT_MS) }).strict(),
]);

const viewport = z
  .object({
    name: z
      .string()
      .regex(/^[\w-]+$/, 'letters, digits, _ and - only')
      .max(40),
    width: z.number().int().min(16).max(3840),
    height: z.number().int().min(16).max(3840),
  })
  .strict();

const inputSchema = z
  .object({
    url: z
      .string()
      .max(2048)
      .describe('http(s) URL of the running app; its host must be one of the allowed capture hosts.'),
    side: z.enum(['before', 'after']),
    viewports: z.array(viewport).min(1).max(4),
    steps: z
      .array(step)
      .max(MAX_STEPS)
      .describe(
        'The flow, run after the page at `url` opens: goto (same hosts), click, type, press, waitFor (selectors), wait (ms, up to 10000).'
      ),
    highlight: z.string().max(500).optional().describe('CSS selector of the changed element: its rect comes back.'),
    redact: z
      .array(z.string().min(1).max(500))
      .max(8)
      .optional()
      .describe('CSS selectors of what must be hidden: every match comes back as a rect.'),
    cursor: z.boolean().optional().describe('Record the pointer track (default true).'),
  })
  .strict();

export type RecordCaptureArgs = z.input<typeof inputSchema>;

const rect = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
const outputSchema = z.object({
  captureId: z.string(),
  sides: z.array(
    z.object({
      viewport: z.string(),
      video: z.string(),
      cursorFile: z.string().optional(),
      highlight: rect.optional(),
      redact: z.array(rect),
      warnings: z.array(z.string()),
    })
  ),
});

/** What the tool calls out to; the tests replace both. */
export interface CaptureDeps {
  launch: (options: LaunchOptions) => Promise<BrowserLike>;
  record: (options: RecordEvidenceOptions) => Promise<RecordedSide[]>;
}

const defaultDeps: CaptureDeps = { launch: launchCaptureBrowser, record: recordEvidence };

function errorResult(text: string) {
  return { isError: true as const, content: [{ type: 'text' as const, text }] };
}

function hostRefused(message: string) {
  return errorResult(`capture_host_refused: ${message}`);
}

// Why `url` (resolved against the page's own URL for a goto step) may not be opened, or undefined when it may.
function refusal(url: string, base: string, hosts: readonly string[]): string | undefined {
  let parsed: URL;

  try {
    parsed = new URL(url, base);
  } catch {
    return `${url} is not a URL this capture can open`;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return `${url}: only http and https URLs can be captured`;
  }

  if (hosts.includes(parsed.hostname.toLowerCase())) return undefined;

  return `${parsed.hostname} is not an allowed capture host (${hosts.join(', ')}; set --capture-hosts to change them)`;
}

function hostPolicy(args: z.infer<typeof inputSchema>, hosts: readonly string[]): string | undefined {
  const own = refusal(args.url, args.url, hosts);

  if (own) return own;

  return args.steps
    .flatMap((item) => (item.action === 'goto' ? [refusal(item.url, args.url, hosts)] : []))
    .find(Boolean);
}

function noop(): void {
  // A browser that fails to close has nothing left to close.
}

function newCaptureId(): string {
  return `${Date.now()}-${randomBytes(3).toString('hex')}`;
}

// The capture root is created by this tool: it must be a real folder of the output dir, not a link out of it.
async function ensureCaptureRoot(outputDir: string): Promise<string> {
  await fs.mkdir(captureRootOf(outputDir), { recursive: true });

  const root = await realCaptureRoot(outputDir);

  if (root === null) throw new Error('the captures folder is not a real folder inside the output dir');

  return root;
}

function failure(error: unknown) {
  if (error instanceof CaptureError) return errorResult(`${error.code}: ${error.message}`);

  // The engine names its selectors after the CI recipe's variables; here they are the tool's own arguments.
  const message = error instanceof Error ? error.message : String(error);

  return errorResult(
    `Capture failed: ${message.replace('EVIDENCE_REDACT', 'redact').replace('EVIDENCE_HIGHLIGHT', 'highlight')}`
  );
}

function summary(captureId: string, sides: RecordedSide[]): string {
  const lines = sides.map((side) => {
    const rects = `highlight ${side.highlight ? JSON.stringify(side.highlight) : 'none'}, ${side.redact.length} redact rect(s)`;

    return `- ${side.viewport}: ${side.video}${side.cursorFile ? `, cursor ${side.cursorFile}` : ''}; ${rects}${side.warnings.length > 0 ? `; ${side.warnings.join('; ')}` : ''}`;
  });

  return `Recorded capture ${captureId}:\n${lines.join('\n')}`;
}

async function runCapture(
  args: z.infer<typeof inputSchema>,
  config: McpConfig,
  deps: CaptureDeps,
  signal: AbortSignal
) {
  const hosts = config.captureHosts ?? [];
  const captureId = newCaptureId();
  let rawDir: string | undefined;
  let browser: BrowserLike | undefined;

  try {
    rawDir = path.join(await ensureCaptureRoot(config.outputDir), captureId);
    browser = await deps.launch({ allowHosts: hosts });

    const sides = await deps.record({
      browser,
      side: args.side,
      baseUrl: args.url,
      viewports: args.viewports,
      flow: flowFromSteps(args.steps),
      rawDir,
      highlight: args.highlight,
      redact: args.redact,
      cursor: args.cursor ?? true,
      allowHosts: hosts,
      actionTimeoutMs: ACTION_TIMEOUT_MS,
      signal,
    });

    return {
      content: [{ type: 'text' as const, text: summary(captureId, sides) }],
      structuredContent: { captureId, sides },
    };
  } catch (error) {
    // Nothing usable was recorded: the half-written folder does not stay behind.
    if (rawDir) await fs.rm(rawDir, { recursive: true, force: true });

    return failure(error);
  } finally {
    await browser?.close().catch(noop);
  }
}

export async function handleRecordCapture(
  input: unknown,
  config: McpConfig,
  deps: CaptureDeps = defaultDeps,
  requestSignal?: AbortSignal
) {
  const parsed = inputSchema.safeParse(input);

  if (!parsed.success) {
    return errorResult(`Invalid record_capture input: ${z.prettifyError(parsed.error)}`);
  }

  const refused = hostPolicy(parsed.data, config.captureHosts ?? []);

  // Before anything is launched or written.
  if (refused) return hostRefused(refused);

  if (requestSignal?.aborted) return errorResult('capture_aborted: the capture was aborted');

  // The whole call runs inside the render timeout and stops with the request.
  const limits = [AbortSignal.timeout(config.renderTimeoutMs), ...(requestSignal ? [requestSignal] : [])];

  return runCapture(parsed.data, config, deps, AbortSignal.any(limits));
}

export function registerRecordCapture(server: McpServer, config: McpConfig, deps?: CaptureDeps): void {
  server.registerTool(
    'record_capture',
    {
      title: 'Record Capture',
      description:
        'Record one side (before or after) of an evidence comparison from a running web app, in a local Chromium. ' +
        'Give the app URL (its host must be an allowed capture host; every port of it is reachable), the viewports ' +
        '(1-4, name + size) and the steps to drive: goto, click, type, press, waitFor, wait. Optional `highlight` ' +
        'and `redact` CSS selectors come back as rects in capture pixels, and the pointer track as a .cursor.json. ' +
        'Returns { captureId, sides[] } with video paths under the captures folder. Call it once for `before` and ' +
        'once for `after`, then compose_video: pass the video paths in the template fields (viewports[].sides[].capture), ' +
        "the rects in highlight/redact, and `cursorTracks` { name: cursorFile } with the name in the side's cursor. " +
        'The app is not started or built here: start it yourself first.',
      inputSchema,
      outputSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    (args: RecordCaptureArgs, ctx?: ServerContext) => handleRecordCapture(args, config, deps, ctx?.mcpReq.signal)
  );
}
