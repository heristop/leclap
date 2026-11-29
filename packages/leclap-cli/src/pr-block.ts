import fs from 'node:fs/promises';
import path from 'node:path';
import pc from 'picocolors';
import type { FieldInput } from 'ffmpeg-video-composer';
import { success } from './ui.js';

// `leclap render --pr-block github|gitlab`: `<output>.pr.md`, the Markdown a pull request or merge request
// description takes. It invents no URL: the attach step fills `{{VIDEO_URL}}` (and `{{PREVIEW_URL}}`).

export type PrHost = 'github' | 'gitlab';

export interface PrBlockInput {
  host: PrHost;
  ticket: string;
  summary?: string;
  viewports: string[];
  /** A preview was written: its line sits above the video. */
  preview?: boolean;
}

const HOSTS: readonly PrHost[] = ['github', 'gitlab'];
const HOST_ERROR = '--pr-block takes the host: github or gitlab';
const MARKDOWN_SPECIALS = /[\\|`[\]()*_{}]/g;

/** Content copy as inert Markdown text: one line, no formatting, link, table cell, HTML or placeholder. */
export function markdownText(value: string): string {
  return value
    .replace(/\s*\n\s*/g, ' ')
    .replace(MARKDOWN_SPECIALS, (character) => `\\${character}`)
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** `desktop`, `desktop and mobile`, `desktop, tablet and mobile`. */
function prose(names: string[]): string {
  if (names.length < 2) return names.join('');

  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

function videoLine(host: PrHost, ticket: string): string {
  // GitHub plays only a bare attachment URL on its own line; a poster linked to the mp4 is downloaded instead.
  if (host === 'github') return '{{VIDEO_URL}}';

  return `![Evidence video: ${ticket}]({{VIDEO_URL}})`;
}

/** The description block: heading, summary, viewports, preview (when written), video. */
export function prBlock(input: PrBlockInput): string {
  const ticket = markdownText(input.ticket);
  const names = input.viewports.map(markdownText);
  const parts = [
    `### Evidence: ${ticket}`,
    input.summary ? markdownText(input.summary) : '',
    `Before and after${names.length > 0 ? ` on ${prose(names)}` : ''}.`,
    input.preview ? '![Before and after, looping]({{PREVIEW_URL}})' : '',
    videoLine(input.host, ticket),
  ];

  return `${parts.filter(Boolean).join('\n\n')}\n`;
}

/** The `--pr-block` host; undefined when the flag is absent. */
export function parsePrBlockFlag(value: unknown): PrHost | undefined {
  if (value === undefined) return undefined;

  const host = HOSTS.find((known) => known === value);

  if (!host) throw new Error(HOST_ERROR);

  return host;
}

/** `out/evidence.mp4` -> `out/evidence.pr.md`. */
export function prBlockPathFor(output: string): string {
  const { dir, name } = path.parse(output);

  return path.join(dir, `${name}.pr.md`);
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** The block's values from the render's content: `ticket`, `summary` and the `viewports[].name`. */
export function prBlockInputFrom(
  host: PrHost,
  fields: Record<string, FieldInput> | undefined,
  preview = false
): PrBlockInput {
  const ticket = text(fields?.ticket);

  if (!ticket) throw new Error('--pr-block needs a ticket in the content');

  const listed = Array.isArray(fields?.viewports) ? (fields.viewports as unknown[]) : [];
  const viewports = listed.map((item) => text((item as { name?: unknown } | null)?.name)).filter((name) => name);

  return {
    host,
    ticket,
    ...(text(fields?.summary) && { summary: text(fields?.summary) }),
    viewports: viewports as string[],
    ...(preview && { preview }),
  };
}

/** Writes `<output>.pr.md` and returns its path. */
export async function writePrBlock(output: string, input: PrBlockInput): Promise<string> {
  const target = prBlockPathFor(output);

  await fs.writeFile(target, prBlock(input));

  return target;
}

/** The block line under the render summary. */
export function printPrBlock(written: string | undefined, quiet: boolean): void {
  if (!written || quiet) return;

  console.log(success(`PR block ${pc.dim('→')} ${pc.bold(path.relative(process.cwd(), written) || written)}`));
}
