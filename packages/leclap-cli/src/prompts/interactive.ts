// When a command may ask questions. Shared by `init` and `init --evidence`: a person at a terminal is asked,
// a script, a CI job or an agent never is, so it cannot hang on a prompt nobody will answer. Agents are not
// recognised by name: whatever runs the command without a terminal on both streams, or with `--yes`, gets no prompt.

export type Env = Record<string, string | undefined>;

export interface TerminalState {
  /** `process.stdin.isTTY`: it is `undefined`, not `false`, when the stream is not a terminal. */
  stdinTTY: boolean | undefined;
  stdoutTTY: boolean | undefined;
  env: Env;
  yes: boolean;
}

// An empty value, `0` and `false` all mean "off", the way CI systems use the variable.
function isSet(value: string | undefined): boolean {
  return value !== undefined && value !== '' && value !== 'false' && value !== '0';
}

export function isCI(env: Env): boolean {
  return isSet(env.CI);
}

/** Questions are asked only on a terminal (both streams), outside CI, and without `--yes`. */
export function isInteractive({ stdinTTY, stdoutTTY, env, yes }: TerminalState): boolean {
  return !yes && !isCI(env) && stdinTTY === true && stdoutTTY === true;
}
