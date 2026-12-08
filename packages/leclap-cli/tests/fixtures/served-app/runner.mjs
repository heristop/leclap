// Runs withServedApp in its own process so a test can signal it: argv[2] is a JSON scenario.
import { withServedApp } from '../../../src/served-app.ts';

const { mode, env, ...options } = JSON.parse(process.argv[2]);

Object.assign(process.env, env);
function say(value) {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

try {
  await withServedApp(options, async (url) => {
    say({ url });

    if (mode === 'reject') throw new Error('run failed');

    if (mode === 'hang') {
      say({ ready: true });
      await new Promise(() => {});
    }
  });
  say({ done: true });
} catch (error) {
  say({ error: error.code ?? 'other', message: error.message });
  process.exitCode = 1;
}
