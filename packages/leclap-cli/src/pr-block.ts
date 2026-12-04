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
  /** Viewport names; a walkthrough viewport (nothing compared) is `{ name, walkthrough: true }`. */
  viewports: Array<string | { name: string; walkthrough?: boolean }>;
  /** A preview was written: its line sits above the video. */
  preview?: boolean;
}

const HOSTS: readonly PrHost[] = ['github', 'gitlab'];
const HOST_ERROR = '--pr-block takes the host: github or gitlab';
const MARKDOWN_SPECIALS = /[\\|`[\]()*_{}$]/g;
const JOINER = '\u200d';

/**
 * Content copy as inert Markdown text: one line, no formatting, link, table cell, HTML, placeholder, mention or
 * reference, and no line-start construct (heading, list, task item, quote, rule, setext underline).
 */
export function markdownText(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/&/g, '&amp;')
    .replace(MARKDOWN_SPECIALS, (character) => `\\${character}`)
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/@/g, `@${JOINER}`)
    .replace(/#(?=\d)/g, `#${JOINER}`)
    .replace(/[!~%](?=\w)/g, (mark) => `${mark}${JOINER}`)
    .replace(/^[#+\-=~/]/, (start) => `\\${start}`)
    .replace(/^(\d+)([.)])/, String.raw`$1\$2`);
}

/** `desktop`, `desktop and mobile`, `desktop, tablet and mobile`. */
function prose(names: string[]): string {
  if (names.length < 2) return names.join('');

  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

function viewportName(viewport: PrBlockInput['viewports'][number]): string {
  return markdownText(typeof viewport === 'string' ? viewport : viewport.name);
}

function isWalkthrough(viewport: PrBlockInput['viewports'][number]): boolean {
  return typeof viewport !== 'string' && viewport.walkthrough === true;
}

/** The sentence under the summary: what the video compares, and which viewports only walk through a capture. */
function viewportsLine(viewports: PrBlockInput['viewports']): string {
  const compared = viewports.filter((viewport) => !isWalkthrough(viewport)).map(viewportName);
  const walked = viewports.filter(isWalkthrough).map(viewportName);

  if (walked.length === 0) return `Before and after${compared.length > 0 ? ` on ${prose(compared)}` : ''}.`;

  if (compared.length === 0) return `Walkthrough of ${prose(walked)}.`;

  return `Before and after on ${prose(compared)}, and a walkthrough of ${prose(walked)}.`;
}

function videoLine(host: PrHost, ticket: string): string {
  // GitHub plays only a bare attachment URL on its own line; a poster linked to the mp4 is downloaded instead.
  if (host === 'github') return '{{VIDEO_URL}}';

  return `![Evidence video: ${ticket}]({{VIDEO_URL}})`;
}

/** The description block: heading, summary, viewports, preview (when written), video. */
export function prBlock(input: PrBlockInput): string {
  const ticket = markdownText(input.ticket);
  const compares = input.viewports.length === 0 || input.viewports.some((viewport) => !isWalkthrough(viewport));
  const previewAlt = compares ? 'Before and after, looping' : 'Walkthrough, looping';
  const parts = [
    `### Evidence: ${ticket}`,
    input.summary ? markdownText(input.summary) : '',
    viewportsLine(input.viewports),
    input.preview ? `![${previewAlt}]({{PREVIEW_URL}})` : '',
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

function viewportNames(listed: unknown): PrBlockInput['viewports'] {
  if (!Array.isArray(listed)) return [];

  return listed.flatMap((item) => {
    const viewport = item as { name?: unknown; mode?: unknown } | null;
    const name = text(viewport?.name);

    if (!name) return [];

    return [viewport?.mode === 'walkthrough' ? { name, walkthrough: true } : name];
  });
}

function ticketMessage(given: unknown): string {
  const got = given === undefined ? 'none' : JSON.stringify(given);

  return `--pr-block needs a ticket in the content: a non-empty string (got ${got}); write "482", not 482`;
}

/** The block's values from the render's content: `ticket`, `summary` and the `viewports[].name`. */
export function prBlockInputFrom(
  host: PrHost,
  fields: Record<string, FieldInput> | undefined,
  preview = false
): PrBlockInput {
  const ticket = text(fields?.ticket);

  if (!ticket) throw new Error(ticketMessage(fields?.ticket));

  const summary = text(fields?.summary);

  return {
    host,
    ticket,
    ...(summary && { summary }),
    viewports: viewportNames(fields?.viewports),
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
