import { describe, expect, it } from 'vitest';
import { isCI, isInteractive } from '../../src/prompts/interactive';

describe('isInteractive', () => {
  const tty = { stdinTTY: true, stdoutTTY: true, env: {}, yes: false };

  it('asks with both streams on a terminal, outside CI, without --yes', () => {
    expect(isInteractive(tty)).toBe(true);
  });

  it.each([
    ['stdin is piped', { stdinTTY: false }],
    ['stdout is piped', { stdoutTTY: false }],
    ['--yes is set', { yes: true }],
    ['CI is set', { env: { CI: 'true' } }],
    ['CI is 1', { env: { CI: '1' } }],
  ])('never asks when %s', (_name, override) => {
    expect(isInteractive({ ...tty, ...override })).toBe(false);
  });

  it('treats CI=false, CI=0 and an empty CI as unset', () => {
    expect(isInteractive({ ...tty, env: { CI: 'false' } })).toBe(true);
    expect(isInteractive({ ...tty, env: { CI: '0' } })).toBe(true);
    expect(isInteractive({ ...tty, env: { CI: '' } })).toBe(true);
  });
});

describe('isCI', () => {
  it('detects CI', () => {
    expect(isCI({ CI: 'true' })).toBe(true);
    expect(isCI({})).toBe(false);
  });

  // Agents are not recognised by name: one that runs the command at a terminal is asked like a person.
  it('names no agent: a vendor variable does not turn the questions off', () => {
    expect(
      isInteractive({ stdinTTY: true, stdoutTTY: true, env: { CLAUDECODE: '1', GEMINI_CLI: '1' }, yes: false })
    ).toBe(true);
  });
});
