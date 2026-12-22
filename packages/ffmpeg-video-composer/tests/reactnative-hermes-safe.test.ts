import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findLast, findLastIndex, groupBy, reversed } from '@/core/array-compat';

// The phone compiles with the React Native entry on Hermes, which has none of the newest array helpers: calling
// `toSorted`, `toReversed`, `toSpliced`, `findLast`, `findLastIndex`, `with(i, v)` or `Map.groupBy` throws
// "undefined is not a function" in the Release app only (a custom aspect crashed on `baseFormatOf`). The source
// import graph of src/reactnative.ts (static and dynamic imports) is scanned for them. Use core/array-compat.ts,
// or `[...x].sort()` / `.reverse()`, instead.

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const HERMES_MISSING =
  /\.(toSorted|toReversed|toSpliced|findLast|findLastIndex)\(|\.with\(\s*\d|Object\.groupBy|Map\.groupBy/;

const code = (file: string): string =>
  readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');

function resolveSource(spec: string, from: string): string | undefined {
  const base = spec.startsWith('@/') ? path.join(src, spec.slice(2)) : path.resolve(path.dirname(from), spec);

  if (!spec.startsWith('@/') && !spec.startsWith('.')) return undefined;

  return [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')].find(
    (candidate) => existsSync(candidate) && statSync(candidate).isFile() && /\.tsx?$/.test(candidate)
  );
}

const IMPORT =
  /(?:import|export)\s+(?!type\b)[^;]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g;

function reactNativeGraph(): string[] {
  const seen = new Set<string>();
  const queue = [path.join(src, 'reactnative.ts')];

  while (queue.length > 0) {
    const file = queue.pop() as string;

    if (seen.has(file)) continue;

    seen.add(file);

    for (const match of code(file).matchAll(IMPORT)) {
      const next = resolveSource(match[1] || match[2] || match[3], file);

      if (next && !next.endsWith('.d.ts')) queue.push(next);
    }
  }

  return [...seen].sort();
}

describe('the React Native entry runs on Hermes', () => {
  const graph = reactNativeGraph();

  it('scans the whole entry graph (the scan is looking at the right files)', () => {
    const names = graph.map((file) => path.relative(src, file));

    expect(graph.length).toBeGreaterThan(300);
    expect(names).toEqual(expect.arrayContaining(['reactnative.ts', 'core/aspect.ts', 'core/captions/plan.ts']));
  });

  it('calls no array or map helper Hermes lacks', () => {
    const offenders = graph.filter((file) => HERMES_MISSING.test(code(file))).map((file) => path.relative(src, file));

    expect(offenders).toEqual([]);
  });

  // Metro has no Node built-ins: one static `import … from 'node:path'` in the graph fails the app's bundle.
  it('statically imports no Node built-in', () => {
    const STATIC_NODE_IMPORT = /(?:import|export)\s+(?!type\b)[^;]*?from\s+['"]node:[^'"]+['"]/;
    const offenders = graph
      .filter((file) => STATIC_NODE_IMPORT.test(code(file)))
      .map((file) => path.relative(src, file));

    expect(offenders).toEqual([]);
  });
});

describe('the Hermes-safe helpers behave as the standard ones', () => {
  it('reversed copies and leaves the original', () => {
    const items = [1, 2, 3];

    expect(reversed(items)).toEqual([3, 2, 1]);
    expect(items).toEqual([1, 2, 3]);
    expect(reversed([])).toEqual([]);
  });

  it('findLast and findLastIndex take the last match, with the index', () => {
    const items = [1, 2, 3, 4, 5];

    expect(findLast(items, (n) => n % 2 === 0)).toBe(4);
    expect(findLastIndex(items, (n) => n % 2 === 0)).toBe(3);
    expect(findLast(items, (n) => n > 9)).toBeUndefined();
    expect(findLastIndex(items, (n) => n > 9)).toBe(-1);
    expect(findLastIndex(items, (_n, i) => i === 1)).toBe(1);
  });

  it('groupBy keeps first-seen key order and item order, and passes the index', () => {
    const grouped = groupBy(['a1', 'b1', 'a2', 'c1', 'b2'], (item) => item[0]);

    expect([...grouped]).toEqual([
      ['a', ['a1', 'a2']],
      ['b', ['b1', 'b2']],
      ['c', ['c1']],
    ]);
    expect([...groupBy([5, 6, 7], (_n, i) => i % 2)]).toEqual([
      [0, [5, 7]],
      [1, [6]],
    ]);
  });
});
