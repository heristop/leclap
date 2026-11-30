import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');

// Remotion is not integrated anywhere: no flag, tool, starter, backend or doc may send a reader to it.
// Case-sensitive on purpose: `prepareMotion` contains "reMotion" and must not match.
const REMOTION = /remotion|Remotion|REMOTION/;

const SKIPPED_BINARY = /\.(mp4|png|webm|webp|mp3|apng|jpe?g|gif|ico|woff2?|ttf|otf|wav|mov|zip|gz|tgz|ai|svg)$/;

// Whole files where Remotion is allowed to appear.
const ALLOWED_FILES: Array<{ match: RegExp; why: string }> = [
  { match: /(^|\/)CHANGELOG\.md$/, why: 'history' },
  { match: /^docs\/plans\//, why: 'historical plans' },
  { match: /^pnpm-lock\.yaml$/, why: 'lockfile' },
  { match: /^docs\/comparison\.md$/, why: 'comparison content' },
  { match: /^apps\/leclap-web\/src\/i18n\/locales\/[a-z]{2}\/compare\.json$/, why: 'comparison copy' },
  { match: /^apps\/leclap-web\/src\/presentation\/pages\/compare-remotion\.tsx$/, why: 'comparison page' },
  // The /compare/remotion route, its SEO entry and the links to it are comparison plumbing.
  {
    match:
      /^apps\/leclap-web\/(e2e\/marketing-prerender\.spec\.ts|scripts\/(render-marketing\.tsx|seo-prerender\.ts)|src\/(App\.tsx|config\/(site|site\.test|marketing-prerender\.test)\.tsx?|hooks\/use-smooth-scroll\.ts|lib\/seo-title\.test\.ts|presentation\/components\/error-scene\/not-found\.logic(\.test)?\.ts|presentation\/pages\/About\.tsx|i18n\/locales\/[a-z]{2}\/(about|seo)\.json)|tests\/structured-data\.test\.ts)$/,
    why: 'route and SEO plumbing for /compare/remotion',
  },
  // Guards that prove the removal: the error text, the ignored flag and the "never mentions" assertions.
  {
    match:
      /^packages\/(leclap-cli\/(src\/commands\/init\.ts|tests\/(init|starter-skill)\.test\.ts|README\.md)|leclap-mcp\/(src\/config\.ts|tests\/(config|compose-guide|tool-surface)\.test\.ts)|ffmpeg-video-composer\/tests\/samples\.test\.ts)$/,
    why: 'removal guards',
  },
  {
    match: /^apps\/leclap-web\/src\/presentation\/components\/doc\/mcpDocs\.test\.ts$/,
    why: 'proves the removed MCP surface stays gone',
  },
  { match: /^tests\/repo\/(no-remotion-integration|package-metadata|readme-structure)\.test\.ts$/, why: 'guards' },
];

// Files where only the comparison lines may name Remotion.
const ALLOWED_LINES: Array<{ file: RegExp; line: RegExp }> = [
  { file: /^README\.md$/, line: /^\||compare\/remotion|Remotion wins/ },
  { file: /^apps\/leclap-web\/public\/llms\.txt$/, line: /compare\/remotion|Instead of a React-based renderer/ },
];

function trackedTextFiles(): string[] {
  return execFileSync('git', ['ls-files', '-z'], { cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0')
    .filter((file) => file && !SKIPPED_BINARY.test(file));
}

function offendingLines(file: string): string[] {
  if (ALLOWED_FILES.some(({ match }) => match.test(file))) return [];
  let text: string;
  try {
    text = readFileSync(join(repoRoot, file), 'utf8');
  } catch {
    return [];
  }
  if (text.includes('\0')) return [];
  const lineRules = ALLOWED_LINES.filter((rule) => rule.file.test(file));

  return text
    .split('\n')
    .map((line, index) => ({ line, n: index + 1 }))
    .filter(({ line }) => REMOTION.test(line))
    .filter(({ line }) => !lineRules.some((rule) => rule.line.test(line)))
    .map(({ line, n }) => `${file}:${n}: ${line.trim().slice(0, 140)}`);
}

describe('no Remotion integration', () => {
  it('names Remotion only in comparison content and removal guards', () => {
    const offenders = trackedTextFiles().flatMap(offendingLines);
    expect(offenders).toEqual([]);
  });
});
