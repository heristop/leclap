import os from 'node:os';
import path from 'node:path';

// Runtime config for the MCP server. Precedence per field: CLI flag > env var > default.
// Dirs are resolved to absolute paths but never created here — the compose tool creates
// per-render output dirs on demand (Task 4).
export interface McpConfig {
  outputDir: string;
  mediaDir: string;
  /**
   * Optional read-only directory `global.fonts[].src` may resolve in, before the media dir (--fonts-dir /
   * LECLAP_MCP_FONTS_DIR). Template fonts are read from it and the media dir only, never fetched.
   */
  fontsDir?: string;
  renderTimeoutMs: number;
  /**
   * Trust templates' raw `filters` instead of the engine's allow-list of file-free filters (--allow-raw-filters /
   * LECLAP_MCP_ALLOW_RAW_FILTERS). Off by default: agent templates are untrusted, and some FFmpeg filters
   * read or write files. Only for trusted local templates; the render-time deny-list stays on either way.
   */
  allowRawFilters?: boolean;
  /**
   * Enable extract_brand, which fetches a website (HTTPS, public hosts only, size and time caps) to read
   * its brand. Off by default; opt in with --allow-network / LECLAP_MCP_ALLOW_NETWORK.
   */
  allowNetwork?: boolean;
  /**
   * Enable record_capture, which drives a local Chromium against `captureHosts` to record evidence clips
   * (--allow-capture / LECLAP_MCP_ALLOW_CAPTURE). Off by default: the tool is then absent from the tool list.
   */
  allowCapture?: boolean;
  /**
   * The hosts a capture may reach (--capture-hosts / LECLAP_MCP_CAPTURE_HOSTS, comma-separated). Per host, not per
   * origin: every port of an allowed host is reachable. Defaults to the local machine only.
   */
  captureHosts?: string[];
  /**
   * JSONL log get_motion_catalog appends unmatched queries to, relative to (and always under) outputDir. Defaults to
   * `catalog-gaps.jsonl`.
   */
  catalogGapLog?: string;
}

const DEFAULT_RENDER_TIMEOUT_MS = 600_000;
export const DEFAULT_CAPTURE_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

// A boolean flag: present as a bare `--flag` (or `--flag=true`/`1`), else the env var when truthy.
// Self-contained (no positional readFlag lookup) so a bare `--flag` never swallows the next argv.
function readBoolean(argv: readonly string[], flag: string, envValue: string | undefined): boolean {
  if (argv.includes(flag)) {
    return true;
  }

  const inline = argv.find((arg) => arg.startsWith(`${flag}=`));

  if (inline !== undefined) {
    const value = inline.slice(flag.length + 1);

    return value === 'true' || value === '1';
  }

  return envValue === 'true' || envValue === '1';
}

// Minimal `--flag value` parser — no new dep. Returns the value following the flag, or
// undefined when absent. Supports both `--flag value` and `--flag=value`.
function readFlag(argv: readonly string[], flag: string): string | undefined {
  const prefix = `${flag}=`;
  const inline = argv.find((arg) => arg.startsWith(prefix));

  if (inline !== undefined) {
    return inline.slice(prefix.length);
  }

  const index = argv.indexOf(flag);

  // A value-taking flag with no value (end of argv, or immediately followed by another `--flag`)
  // must read as absent rather than swallowing the following flag as its value.
  if (index === -1 || index + 1 >= argv.length) {
    return undefined;
  }

  const next = argv[index + 1];

  if (next.startsWith('--')) {
    return undefined;
  }

  return next;
}

const MAX_TIMER_MS = 2_147_483_647;

function resolveTimeout(raw: string | undefined): number {
  if (raw === undefined) {
    return DEFAULT_RENDER_TIMEOUT_MS;
  }

  // Node clamps timers above 2^31-1 ms to 1 ms, so larger values would fail every render immediately.
  const parsed = /^\d+$/.test(raw) ? Number(raw) : NaN;

  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > MAX_TIMER_MS) {
    return DEFAULT_RENDER_TIMEOUT_MS;
  }

  return parsed;
}

function nonEmpty(value: string | undefined): string | undefined {
  return value !== undefined && value.trim() !== '' ? value : undefined;
}

function fontsDirConfig(argv: readonly string[]): Pick<McpConfig, 'fontsDir'> {
  const fontsDir = nonEmpty(readFlag(argv, '--fonts-dir') ?? process.env.LECLAP_MCP_FONTS_DIR);

  return fontsDir ? { fontsDir: path.resolve(fontsDir) } : {};
}

// A comma-separated host list, trimmed and lowercased; an empty list reads as unset (the local hosts).
function captureHostsConfig(argv: readonly string[]): string[] {
  const raw = readFlag(argv, '--capture-hosts') ?? process.env.LECLAP_MCP_CAPTURE_HOSTS ?? '';
  const hosts = raw
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter((host) => host !== '')
    // A bare IPv6 literal is written the way a URL's hostname is: in brackets.
    .map((host) => (host.includes(':') && !host.startsWith('[') ? `[${host}]` : host));

  return hosts.length > 0 ? hosts : [...DEFAULT_CAPTURE_HOSTS];
}

function gapLogConfig(argv: readonly string[]): Pick<McpConfig, 'catalogGapLog'> {
  const catalogGapLog = nonEmpty(readFlag(argv, '--catalog-gap-log') ?? process.env.LECLAP_MCP_CATALOG_GAP_LOG);

  return catalogGapLog ? { catalogGapLog } : {};
}

function directoryConfig(argv: readonly string[]): Pick<McpConfig, 'outputDir' | 'mediaDir'> {
  const outputDir =
    nonEmpty(readFlag(argv, '--output-dir')) ??
    nonEmpty(process.env.LECLAP_MCP_OUTPUT_DIR) ??
    path.join(os.homedir(), '.leclap', 'renders');
  const mediaDir =
    nonEmpty(readFlag(argv, '--media-dir')) ??
    nonEmpty(process.env.LECLAP_MCP_MEDIA_DIR) ??
    path.join(os.homedir(), '.leclap', 'media');

  return { outputDir: path.resolve(outputDir), mediaDir: path.resolve(mediaDir) };
}

// Flags that selected the removed backend. They fail loudly at start-up instead of being ignored, so an
// operator's old launch command does not silently run without the feature it asked for.
const REMOVED_FLAGS = ['--allow-remotion', '--remotion-entry', '--remotion-browser', '--effect-catalog'] as const;

/** Thrown for a removed command-line flag; the entry point reports it and exits with `exitCode`. */
export class RemovedOptionError extends Error {
  override readonly name = 'RemovedOptionError';
  readonly exitCode = 2;

  constructor(flag: string) {
    super(
      `Unknown option ${flag}: the Remotion backend was removed; see the "Animated cards (motion)" section at https://leclap.dev/doc/sections.`
    );
  }
}

function assertNoRemovedFlags(argv: readonly string[]): void {
  const removed = REMOVED_FLAGS.find((flag) => argv.some((arg) => arg === flag || arg.startsWith(`${flag}=`)));

  if (removed) throw new RemovedOptionError(removed);
}

export function loadConfig(argv: readonly string[] = process.argv): McpConfig {
  assertNoRemovedFlags(argv);
  // An empty value counts as unset: path.resolve('') is the working directory, which would widen the
  // media sandbox to wherever the server was started.
  // Narrow default: confining reads to the whole home directory would let probe_media/compose_video
  // read any file under $HOME. Operators who keep media elsewhere set --media-dir / LECLAP_MCP_MEDIA_DIR.
  const renderTimeoutMs = resolveTimeout(
    readFlag(argv, '--render-timeout-ms') ?? process.env.LECLAP_MCP_RENDER_TIMEOUT_MS
  );

  const allowRawFilters = readBoolean(argv, '--allow-raw-filters', process.env.LECLAP_MCP_ALLOW_RAW_FILTERS);

  const allowNetwork = readBoolean(argv, '--allow-network', process.env.LECLAP_MCP_ALLOW_NETWORK);

  return {
    ...directoryConfig(argv),
    ...fontsDirConfig(argv),
    renderTimeoutMs,
    allowRawFilters,
    allowNetwork,
    allowCapture: readBoolean(argv, '--allow-capture', process.env.LECLAP_MCP_ALLOW_CAPTURE),
    captureHosts: captureHostsConfig(argv),
    ...gapLogConfig(argv),
  };
}

/** One-line operator warnings printed on stderr at start-up (an opt-in that widens what templates may do). */
export function startupWarnings(
  config: Pick<McpConfig, 'allowRawFilters' | 'allowCapture' | 'captureHosts'>
): string[] {
  const warnings: string[] = [];

  if (config.allowRawFilters) {
    warnings.push(
      'leclap-mcp: --allow-raw-filters is on: templates are trusted to run any raw FFmpeg filter, which can ' +
        'write files anywhere this process can and reach the network. Use it with local templates only.'
    );
  }

  if (config.allowCapture) {
    warnings.push(
      `leclap-mcp: --allow-capture is on: record_capture drives a local browser against ${(config.captureHosts ?? DEFAULT_CAPTURE_HOSTS).join(', ')}. ` +
        'The allowlist is per host, so every port on those hosts is reachable: anything listening there can be ' +
        'opened and recorded.'
    );
  }

  return warnings;
}
