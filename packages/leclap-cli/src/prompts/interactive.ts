// When a command may ask questions. Shared by `init` and `init --evidence`: a person at a terminal is asked,
// a script, a CI job or an agent never is, so it cannot hang on a prompt nobody will answer.

/**
 * Environment variables an agent CLI sets in the shell commands it runs. Only variables the vendor documents:
 * - CLAUDECODE: "Set to 1 in subprocesses Claude Code spawns" (https://code.claude.com/docs/en/env-vars)
 * - GEMINI_CLI: "Set to 1 when run_shell_command executes a command"
 *   (https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/shell.md)
 */
export const AGENT_ENV_VARS = ['CLAUDECODE', 'GEMINI_CLI'] as const;

export type Env = Record<string, string | undefined>;

export interface TerminalState {
  /** `process.stdin.isTTY`: it is `undefined`, not `false`, when the stream is not a terminal. */
  stdinTTY: boolean | undefined;
  stdoutTTY: boolean | undefined;
  env: Env;
  yes: boolean;
}

// An empty value, `0` and `false` all mean "off", the way CI systems and agents use these variables.
function isSet(value: string | undefined): boolean {
  return value !== undefined && value !== '' && value !== 'false' && value !== '0';
}

export function isCI(env: Env): boolean {
  return isSet(env.CI);
}

export function isAgent(env: Env): boolean {
  return AGENT_ENV_VARS.some((name) => isSet(env[name]));
}

/** Questions are asked only on a terminal, outside CI and agents, and without `--yes`. */
export function isInteractive({ stdinTTY, stdoutTTY, env, yes }: TerminalState): boolean {
  return !yes && !isCI(env) && !isAgent(env) && stdinTTY === true && stdoutTTY === true;
}
