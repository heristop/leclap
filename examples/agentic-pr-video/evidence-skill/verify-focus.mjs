// Check each step's focus on the recording: two PNG frames per step with the rect drawn, one after the focus ramp
// and one just before the next step. Needs ffmpeg on PATH.
//
//   node verify-focus.mjs --content pr/content.json --out pr/focus-frames
//
// Look at them: the box must sit on the panel in both. A box that crosses a row at the second frame is the rect of
// a loading state, measured too early.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const RAMP = 0.3;
const EPSILON = 0.05;

/**
 * The two source times to sample for a step: `trim + at + ramp` (the focus has arrived) and just before the next
 * step, or before the end of the clip for the last one.
 */
export function frameTimes(viewport, step, { ramp = RAMP } = {}) {
  const trim = viewport.sides?.[0]?.trim ?? 0;
  const at = viewport.steps[step]?.at;
  const next = viewport.steps[step + 1]?.at ?? viewport.clipSeconds;

  if (![at, next].every(Number.isFinite)) {
    throw new Error(`step ${step} of "${viewport.name}" needs numeric at and clipSeconds to be sampled`);
  }

  return { settled: trim + at + ramp, beforeNext: trim + next - EPSILON };
}

function flag(name) {
  const index = process.argv.indexOf(name);

  return index === -1 ? undefined : process.argv[index + 1];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const contentFile = flag('--content');
  const out = path.resolve(flag('--out') ?? 'focus-frames');

  if (!contentFile) {
    console.error('usage: node verify-focus.mjs --content <content.json> [--out <folder>]');
    process.exit(2);
  }

  const content = JSON.parse(readFileSync(contentFile, 'utf8'));
  const base = path.dirname(path.resolve(contentFile));

  mkdirSync(out, { recursive: true });

  for (const viewport of content.viewports ?? []) {
    const capture = viewport.sides?.[0]?.capture;
    const zoom = content.evidence?.motion?.focus === 'zoom';
    const ramp = zoom ? (content.evidence?.motion?.zoom?.ramp ?? 0.4) : (content.evidence?.motion?.ramp ?? RAMP);

    for (const [index, step] of (viewport.steps ?? []).entries()) {
      const { x, y, w, h } = step.focus ?? {};

      if (!step.focus || !capture) continue;

      const times = frameTimes(viewport, index, { ramp });

      for (const [label, time] of Object.entries({ settled: times.settled, before_next: times.beforeNext })) {
        const file = path.join(out, `${viewport.name}-step${index}-${label}.png`);

        execFileSync(
          'ffmpeg',
          [
            '-y',
            '-v',
            'error',
            '-ss',
            String(time),
            '-i',
            path.resolve(base, capture),
            '-frames:v',
            '1',
            '-vf',
            `drawbox=x=${x}:y=${y}:w=${w}:h=${h}:c=red:t=3`,
            file,
          ],
          { stdio: 'inherit' }
        );
        console.log(file);
      }
    }
  }
}
