import { describe, expect, it } from 'vitest';
import { runsPackage, terminalCommand, terminalScript } from './terminal.logic';

describe('terminal commands', () => {
  it('swaps the npx runner for the reader package manager', () => {
    expect(terminalCommand('npx @leclap/cli diagnose', 'npm')).toBe('npx @leclap/cli diagnose');
    expect(terminalCommand('npx @leclap/cli diagnose', 'pnpm')).toBe('pnpm dlx @leclap/cli diagnose');
    expect(terminalCommand('npx @leclap/cli diagnose', 'yarn')).toBe('yarn dlx @leclap/cli diagnose');
    expect(terminalCommand('npx @leclap/cli diagnose', 'bun')).toBe('bunx @leclap/cli diagnose');
  });

  it('drops the npx confirmation flag the other runners never ask for', () => {
    expect(terminalCommand('npx -y @leclap/mcp', 'npm')).toBe('npx -y @leclap/mcp');
    expect(terminalCommand('npx -y @leclap/mcp', 'pnpm')).toBe('pnpm dlx @leclap/mcp');
    expect(terminalCommand('npx -y @leclap/mcp', 'bun')).toBe('bunx @leclap/mcp');
  });

  it('leaves bare commands and mid-line words alone', () => {
    expect(terminalCommand('leclap render template.json', 'pnpm')).toBe('leclap render template.json');
    expect(terminalCommand('node dist/index.js --npx', 'bun')).toBe('node dist/index.js --npx');
  });

  it('computes a command per manager when the row asks for it', () => {
    expect(terminalCommand((pm) => `${pm} run render`, 'bun')).toBe('bun run render');
  });

  it('knows which rows run a package', () => {
    expect(runsPackage(['leclap init', 'npx @leclap/cli init'])).toBe(true);
    expect(runsPackage(['leclap init', (pm: string) => pm])).toBe(true);
    expect(runsPackage(['leclap init', 'node a.js'])).toBe(false);
  });

  it('copies the whole terminal as a script, a line each', () => {
    expect(terminalScript(['npx @leclap/cli init x', 'leclap render'], 'pnpm')).toBe(
      'pnpm dlx @leclap/cli init x\nleclap render'
    );
  });
});
