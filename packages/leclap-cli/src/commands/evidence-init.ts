import fs from 'node:fs/promises';
import path from 'node:path';
import pc from 'picocolors';
import { writeEvidenceStarter } from '../evidence-starter.js';
import { fail, hint, step, success } from '../ui.js';
import { wordmark } from '../theme.js';

/** `leclap init --evidence [dir]`: write the evidence skill into an existing repository (default: the current one). */
export async function runEvidenceInit(target: string | undefined, version?: string): Promise<void> {
  const dir = path.resolve(process.cwd(), target ?? '.');

  process.stdout.write(wordmark());

  const stat = await fs.stat(dir).catch(() => null);

  if (!stat?.isDirectory()) {
    console.error(fail(`${pc.bold(target ?? '.')} is not an existing directory`));
    process.exit(1);
  }

  const { written, skipped } = await writeEvidenceStarter(dir, version);

  for (const file of written) console.log(success(`Wrote ${pc.bold(file)}`));

  for (const file of skipped) console.log(hint(`Skipped ${file}: it already exists`));

  console.log('');
  console.log(hint('Next steps'));
  console.log(step('ask your agent to record the change with the leclap-evidence skill'));
  console.log('');
}
