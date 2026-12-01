// The phone runs the builder's frame helpers on Hermes, which has no ES2023 array copies (toSorted, toReversed,
// toSpliced, with) and none of the newest collection helpers: calling one throws "undefined is not a function"
// only in the Release app (the custom ratio crashed on `baseFormatOf`). Every engine module creative-kit imports
// at runtime, and everything those pull in, is scanned for the calls Hermes lacks.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const kitSrc = path.resolve(here, '../src');
const engineSrc = path.resolve(here, '../../ffmpeg-video-composer/src');

// Calls Hermes does not implement (see the engine's own notes in apps/leclap-expo/src/stores/useProjectStore.ts).
const HERMES_MISSING =
  /\.(toSorted|toReversed|toSpliced|findLast|findLastIndex)\(|\.with\(\s*\d|Object\.groupBy|Map\.groupBy/;

const code = (file: string): string =>
  readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');

const ENGINE_PREFIX = 'ffmpeg-video-composer/src/';

function baseOf(spec: string, from: string): string | undefined {
  if (spec.startsWith('@/')) return path.join(engineSrc, spec.slice(2));

  if (spec.startsWith(ENGINE_PREFIX)) return path.join(engineSrc, spec.slice(ENGINE_PREFIX.length));

  return spec.startsWith('.') ? path.resolve(path.dirname(from), spec) : undefined;
}

function resolveEngine(spec: string, from: string): string | undefined {
  const base = baseOf(spec, from);

  if (!base) return undefined;

  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
    if (existsSync(candidate) && /\.tsx?$/.test(candidate) && !candidate.endsWith('.d.ts')) return candidate;
  }

  return undefined;
}

// Runtime imports only: `import type` and type-only specifiers never reach the bundle.
function runtimeImports(file: string): string[] {
  const text = code(file);

  return [...text.matchAll(/(?:^|\n)\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
}

function kitFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);

    if (entry.isDirectory()) return kitFiles(file);

    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [file] : [];
  });
}

function engineGraph(): string[] {
  const seen = new Set<string>();
  const queue = kitFiles(kitSrc).flatMap((file) =>
    runtimeImports(file)
      .filter((spec) => spec.startsWith('ffmpeg-video-composer/src/'))
      .map((spec) => resolveEngine(spec, file))
      .filter((file): file is string => file !== undefined)
  );

  while (queue.length > 0) {
    const file = queue.pop() as string;

    if (seen.has(file)) continue;

    seen.add(file);

    for (const spec of runtimeImports(file)) {
      const next = resolveEngine(spec, file);

      if (next) queue.push(next);
    }
  }

  return [...seen].sort();
}

describe('engine code the phone runs from creative-kit', () => {
  const graph = engineGraph();

  it('finds the frame helpers in the graph (the scan is looking at the right files)', () => {
    const names = graph.map((file) => path.relative(engineSrc, file));

    expect(names).toEqual(expect.arrayContaining(['core/aspect.ts', 'core/resolution.ts', 'core/platforms.ts']));
  });

  it('calls nothing Hermes lacks', () => {
    const offenders = graph
      .filter((file) => HERMES_MISSING.test(code(file)))
      .map((file) => path.relative(engineSrc, file));

    expect(offenders).toEqual([]);
  });
});
