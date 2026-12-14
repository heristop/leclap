// A `leclap capture` flow that records the focus fixture and measures each step's focus from its settled panel.
//
//   leclap capture before --flow evidence-skill/focus-flow.mjs --content pr/content.json
//   node evidence-skill/apply-focus.mjs --content pr/content.json --focus pr/focus.json
//   node evidence-skill/verify-focus.mjs --content pr/content.json
//
// Step 0 points at the panel once the rows have loaded and the sheet has grown; step 1 is an unframed transition, so
// its focus is cleared and the whole capture shows.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createFocusLog } from './measure-focus.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

export default async function flow({ page, viewport }) {
  const log = createFocusLog(path.resolve('pr/focus.json'));

  await page.goto(pathToFileURL(path.join(here, 'focus-fixture/index.html')).href);
  // Real content first: the locator would settle on the loading state otherwise.
  await page.getByText('Order 6').waitFor();
  await log.measure(viewport.name, 0, page.getByRole('region', { name: 'History' }), page);
  log.clear(viewport.name, 1);
  log.save();
}
