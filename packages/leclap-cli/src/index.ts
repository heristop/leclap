// @leclap/cli entry point, built by tsdown into dist/index.js (shebang added via the `banner` option).
// `leclap` is an umbrella dev tool — subcommands (render / diagnose / …) plus a bare-path shorthand
// so `leclap my-template.json` still renders.

import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { defineCommand, runMain } from 'citty';
import { rewriteArgv, KNOWN_COMMANDS } from './args.js';
import { wordmark } from './theme.js';
import { subCommands } from './commands/sub-commands.js';
import { inNewRequestBudget } from 'ffmpeg-video-composer';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

const main = defineCommand({
  meta: { name: 'leclap', version, description: 'create videos from JSON templates' },
  subCommands,
});

const rawArgs = rewriteArgv(process.argv.slice(2), KNOWN_COMMANDS);
// Brand the root help/version screen with the wordmark. The subcommands print their own, so only do it
// here when no subcommand runs — empty argv or a top-level flag (`--help`, `-h`, `--version`).
const showsRootScreen = rawArgs.length === 0 || rawArgs[0].startsWith('-');

if (showsRootScreen) {
  process.stdout.write(wordmark());
}

try {
  // A command is one request: its passes share one expansion budget (a render's watch passes each get their own).
  await inNewRequestBudget(() => runMain(main, { rawArgs }));
} catch (error) {
  console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exit(1);
}
