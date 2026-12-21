// Adding dependencies to a package.json without reformatting it: the indentation, the line endings, the trailing
// newline and the key order stay as they were. Pure: the text comes in, the new text goes out.

export class PackageJsonError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message);
    this.cause = cause;
    this.name = 'PackageJsonError';
  }
}

export interface DependencyEdit {
  text: string;
  /** Names written to `devDependencies`. */
  added: string[];
  /** Names already in `dependencies` or `devDependencies`, left as they are. */
  kept: string[];
}

type Manifest = Record<string, unknown> & {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

const DEFAULT_INDENT = '  ';

function indentOf(text: string): string | undefined {
  return /^([ \t]+)"/m.exec(text)?.[1];
}

function parse(text: string): Manifest {
  try {
    const value: unknown = JSON.parse(text);

    if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Manifest;
  } catch (error) {
    throw new PackageJsonError(`package.json is not valid JSON: ${(error as Error).message}`, error);
  }

  throw new PackageJsonError('package.json is not a JSON object');
}

// Insert `name` before the first key that sorts after it, as the package managers do, without moving the others.
function insertSorted(entries: Record<string, string>, name: string, version: string): Record<string, string> {
  const list = Object.entries(entries);
  const at = list.findIndex(([existing]) => existing > name);

  list.splice(at === -1 ? list.length : at, 0, [name, version]);

  return Object.fromEntries(list);
}

// The index just after the string that starts at `from`.
function stringEnd(text: string, from: number): number {
  let at = from + 1;

  while (text[at] !== '"') at += text[at] === '\\' ? 2 : 1;

  return at + 1;
}

// The `{ ... }` span of the top-level key `key`, found without parsing again: only the strings and the braces matter.
function objectSpan(text: string, key: string): { start: number; end: number } | undefined {
  let depth = 0;
  let at = 0;

  while (at < text.length) {
    const char = text[at];

    if (char === '"') {
      const end = stringEnd(text, at);
      const after = /^\s*:\s*\{/.exec(text.slice(end));

      if (depth === 1 && text.slice(at, end) === JSON.stringify(key) && after) {
        const start = end + after[0].length - 1;

        return { start, end: closingBrace(text, start) + 1 };
      }

      at = end;
      continue;
    }

    if (char === '{' || char === '[') depth += 1;

    if (char === '}' || char === ']') depth -= 1;

    at += 1;
  }

  return undefined;
}

function closingBrace(text: string, open: number): number {
  let depth = 0;
  let at = open;

  while (at < text.length) {
    if (text[at] === '"') {
      at = stringEnd(text, at);
      continue;
    }

    if (text[at] === '{') depth += 1;

    if (text[at] === '}') depth -= 1;

    if (depth === 0) return at;

    at += 1;
  }

  return at;
}

// `value` as the file would write it at the first nesting level.
function block(value: Record<string, string>, indent: string, eol: string): string {
  return JSON.stringify(value, null, indent).replaceAll('\n', `\n${indent}`).replaceAll('\n', eol);
}

// A text edit that touches only the new lines: a `devDependencies` the file lacks is appended as its last key, one it
// has is rewritten in place. Everything else, a `scripts` written on one line included, stays byte for byte.
function spliceDevDependencies(text: string, manifest: Manifest, devDependencies: Record<string, string>): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const indent = indentOf(text);

  // A file written on one line has no layout to keep: it is written out in full, with two spaces.
  if (indent === undefined) {
    return `${JSON.stringify({ ...manifest, devDependencies }, null, DEFAULT_INDENT).replaceAll('\n', eol)}${eol}`;
  }

  const existing = objectSpan(text, 'devDependencies');

  if (existing) {
    return `${text.slice(0, existing.start)}${block(devDependencies, indent, eol)}${text.slice(existing.end)}`;
  }

  const close = text.lastIndexOf('}');
  const before = text.slice(0, close).trimEnd();
  const comma = Object.keys(manifest).length > 0 ? ',' : '';

  return `${before}${comma}${eol}${indent}"devDependencies": ${block(devDependencies, indent, eol)}${eol}${text.slice(close)}`;
}

/** `wanted` (name to exact version) added to `devDependencies`; a name the manifest already declares is kept. */
export function addDevDependencies(text: string, wanted: Record<string, string>): DependencyEdit {
  const manifest = parse(text);
  const declared = { ...manifest.dependencies, ...manifest.devDependencies };
  const added: string[] = [];
  const kept: string[] = [];
  let devDependencies = manifest.devDependencies ?? {};

  for (const [name, version] of Object.entries(wanted)) {
    if (name in declared) {
      kept.push(name);
      continue;
    }

    devDependencies = insertSorted(devDependencies, name, version);
    added.push(name);
  }

  if (added.length === 0) return { text, added, kept };

  return { text: spliceDevDependencies(text, manifest, devDependencies), added, kept };
}
