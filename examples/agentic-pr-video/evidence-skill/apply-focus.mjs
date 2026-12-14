// Write a focus log (see measure-focus.mjs) into a content file, after `leclap capture` has finished writing it.
//
//   node apply-focus.mjs --content pr/content.json --focus pr/focus.json
//
// Sets viewports[name].steps[i].focus from a rect, deletes it on null. Timing, text, cursor tracks, sides and every
// other viewport stay as they are, so running it again changes nothing.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function applyViewport(viewport, name, steps) {
  for (const [key, rect] of Object.entries(steps)) {
    const step = viewport.steps?.[Number(key)];

    if (!step) {
      throw new Error(
        `viewport "${name}" has no step ${key} (it has ${viewport.steps?.length ?? 0}): add the step to the content file, or drop it from the log`
      );
    }

    if (rect === null) delete step.focus;

    if (rect !== null) step.focus = rect;
  }
}

/** A copy of the content with the log applied. Throws on a viewport or a step the content does not have. */
export function applyFocus(content, log) {
  const next = structuredClone(content);

  for (const [name, steps] of Object.entries(log)) {
    const viewport = next.viewports?.find((item) => item.name === name);

    if (!viewport) throw new Error(`the content file has no viewport named "${name}" (the focus log has it)`);

    applyViewport(viewport, name, steps);
  }

  return next;
}

function flag(name) {
  const index = process.argv.indexOf(name);

  return index === -1 ? undefined : process.argv[index + 1];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const contentFile = flag('--content');
  const focusFile = flag('--focus');

  if (!contentFile || !focusFile) {
    console.error('usage: node apply-focus.mjs --content <content.json> --focus <focus.json>');
    process.exit(2);
  }

  try {
    const next = applyFocus(JSON.parse(readFileSync(contentFile, 'utf8')), JSON.parse(readFileSync(focusFile, 'utf8')));

    writeFileSync(contentFile, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`focus applied to ${contentFile}`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
