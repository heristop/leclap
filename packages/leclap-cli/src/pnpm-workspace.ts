// Approving or denying a dependency's build script in `pnpm-workspace.yaml` without reformatting the file: every
// other line, comments included, stays byte for byte. Pure: the text comes in, the new text goes out.

export class PnpmWorkspaceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PnpmWorkspaceError';
  }
}

export interface WorkspaceEdit {
  text: string;
  /** `added` when the entry was written; `kept` when `allowBuilds` already lists the package, whatever its value. */
  status: 'added' | 'kept';
}

const DEFAULT_INDENT = '  ';
const KEY = /^allowBuilds:(.*)$/;

function escaped(name: string): string {
  return name.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

function isComment(line: string): boolean {
  return /^\s*(#.*)?$/.test(line);
}

// The entries under the `allowBuilds` line at `start`: the indented lines after it, up to the next top-level key.
function childrenOf(lines: string[], start: number): string[] {
  const children: string[] = [];

  for (const line of lines.slice(start + 1)) {
    if (isComment(line)) continue;

    if (!/^\s/.test(line)) break;

    children.push(line);
  }

  return children;
}

function withBlock(source: string, eol: string, entry: string): WorkspaceEdit {
  const body = source === '' || source.endsWith('\n') ? source : `${source}${eol}`;

  return { text: `${body}allowBuilds:${eol}${DEFAULT_INDENT}${entry}${eol}`, status: 'added' };
}

/**
 * `name` set to `allowed` under `allowBuilds`, as its first entry; a package the block already lists is kept. A missing
 * file (`undefined`) or one without the key gets the block.
 */
export function setAllowBuild(text: string | undefined, name: string, allowed: boolean): WorkspaceEdit {
  const entry = `${name}: ${allowed}`;
  const source = text ?? '';
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.split(/\r?\n/);
  const start = lines.findIndex((line) => KEY.test(line));

  if (start === -1) return withBlock(source, eol, entry);

  if (!isComment((KEY.exec(lines[start]) as RegExpExecArray)[1])) {
    throw new PnpmWorkspaceError(
      'pnpm-workspace.yaml writes allowBuilds on one line: put its entries on their own lines, or add ffmpeg-static there'
    );
  }

  const children = childrenOf(lines, start);
  const listed = new RegExp(`^\\s+(["']?)${escaped(name)}\\1\\s*:`);

  if (children.some((line) => listed.test(line))) return { text: source, status: 'kept' };

  const indent = /^\s+/.exec(children[0] ?? '')?.[0] ?? DEFAULT_INDENT;

  lines.splice(start + 1, 0, `${indent}${entry}`);

  return { text: lines.join(eol), status: 'added' };
}
