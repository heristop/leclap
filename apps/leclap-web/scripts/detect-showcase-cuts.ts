// Detects where the picture really cuts in each showcase film (public/videos/showcase/<id>.mp4) and writes them to
// public/videos/showcase/scene-cuts.json as { "<id>": [seconds...] }. The sample dialog snaps the template's
// computed section boundaries onto these (showcase/section-timing.logic.ts): a recorded clip declares only its
// maximum length, so the template alone cannot say where the footage ends. Run it again after a film changes:
//   eval "$(mise env -s bash)" && node scripts/detect-showcase-cuts.ts [id...]
// Ids given on the command line are re-detected and merged into the existing file; none means every film.
import { execFile } from 'node:child_process';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const directory = fileURLToPath(new URL('../public/videos/showcase/', import.meta.url));
const output = path.join(directory, 'scene-cuts.json');

// The scene score above which a frame counts as a cut; a dissolve or push spreads its change over many frames
// and stays under it, which is why the logic keeps its computed boundary when no cut is near.
const SCENE_THRESHOLD = 0.25;
// Detection runs on a small, low-rate copy: a cut is as visible there and it is several times faster.
const FILTER = `fps=12,scale=320:-2,select='gt(scene,${SCENE_THRESHOLD})',showinfo`;
// Few at a time: the host is often busy, and ffmpeg already uses several threads on each film.
const PARALLEL = 2;

const PTS_TIME = /pts_time:([0-9.]+)/g;

export function parseCuts(log: string): number[] {
  return [...log.matchAll(PTS_TIME)].map((match) => Math.round(Number(match[1]) * 100) / 100);
}

async function detect(id: string): Promise<number[]> {
  const { stderr } = await run(
    'ffmpeg',
    ['-hide_banner', '-nostats', '-i', path.join(directory, `${id}.mp4`), '-vf', FILTER, '-an', '-f', 'null', '-'],
    { maxBuffer: 64 * 1024 * 1024 }
  );

  return parseCuts(stderr);
}

async function existing(): Promise<Record<string, number[]>> {
  try {
    return JSON.parse(await readFile(output, 'utf8')) as Record<string, number[]>;
  } catch {
    return {};
  }
}

async function main(): Promise<void> {
  const requested = process.argv.slice(2);
  const all = (await readdir(directory))
    .filter((file) => file.endsWith('.mp4'))
    .map((file) => path.basename(file, '.mp4'));
  const ids = requested.length > 0 ? requested : all;
  const cuts = requested.length > 0 ? await existing() : {};
  const queue = [...ids];

  const worker = async (): Promise<void> => {
    const id = queue.shift();

    if (id === undefined) return;

    cuts[id] = await detect(id);
    process.stdout.write(`${id}: ${cuts[id].length} cuts\n`);

    await worker();
  };

  await Promise.all(Array.from({ length: PARALLEL }, worker));

  const sorted = Object.fromEntries(Object.entries(cuts).sort(([a], [b]) => a.localeCompare(b)));

  await writeFile(output, `${JSON.stringify(sorted)}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
