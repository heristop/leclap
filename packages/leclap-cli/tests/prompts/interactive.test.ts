import { describe, expect, it } from 'vitest';
import { AGENT_ENV_VARS, isAgent, isCI, isInteractive } from '../../src/prompts/interactive';

describe('isInteractive', () => {
  const tty = { stdinTTY: true, stdoutTTY: true, env: {}, yes: false };

  it('asks with both streams on a terminal, outside CI and agents, without --yes', () => {
    expect(isInteractive(tty)).toBe(true);
  });

  it.each([
    ['stdin is piped', { stdinTTY: false }],
    ['stdout is piped', { stdoutTTY: false }],
    ['--yes is set', { yes: true }],
    ['CI is set', { env: { CI: 'true' } }],
    ['CI is 1', { env: { CI: '1' } }],
    ['Claude Code runs the command', { env: { CLAUDECODE: '1' } }],
    ['Gemini CLI runs the command', { env: { GEMINI_CLI: '1' } }],
  ])('never asks when %s', (_name, override) => {
    expect(isInteractive({ ...tty, ...override })).toBe(false);
  });

  it('treats CI=false, CI=0 and an empty CI or agent variable as unset', () => {
    expect(isInteractive({ ...tty, env: { CI: 'false' } })).toBe(true);
    expect(isInteractive({ ...tty, env: { CI: '0' } })).toBe(true);
    expect(isInteractive({ ...tty, env: { CI: '' } })).toBe(true);
    expect(isInteractive({ ...tty, env: { CLAUDECODE: '' } })).toBe(true);
  });
});

describe('isCI and isAgent', () => {
  it('detects CI', () => {
    expect(isCI({ CI: 'true' })).toBe(true);
    expect(isCI({})).toBe(false);
  });

  it('detects every documented agent variable, and nothing else', () => {
    for (const name of AGENT_ENV_VARS) expect(isAgent({ [name]: '1' })).toBe(true);

    expect(AGENT_ENV_VARS).toContain('CLAUDECODE');
    expect(isAgent({ SOME_OTHER_VAR: '1' })).toBe(false);
  });
});
