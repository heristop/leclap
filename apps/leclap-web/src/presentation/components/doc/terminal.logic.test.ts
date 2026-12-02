import { describe, expect, it } from 'vitest';
import { runsPackage, shellRows, terminalCommand, terminalScript } from './terminal.logic';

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

  it("runs a project's own bin with the manager's exec, not a one-off download", () => {
    expect(terminalCommand('npx leclap diagnose', 'npm')).toBe('npx leclap diagnose');
    expect(terminalCommand('npx leclap diagnose', 'pnpm')).toBe('pnpm exec leclap diagnose');
    expect(terminalCommand('npx leclap diagnose', 'yarn')).toBe('yarn leclap diagnose');
    expect(terminalCommand('npx leclap diagnose', 'bun')).toBe('bunx leclap diagnose');
  });

  it('follows the manager for installs and package scripts', () => {
    expect(terminalCommand('npm install', 'pnpm')).toBe('pnpm install');
    expect(terminalCommand('npm install', 'yarn')).toBe('yarn');
    expect(terminalCommand('npm run render', 'pnpm')).toBe('pnpm render');
    expect(terminalCommand('npm run render', 'bun')).toBe('bun run render');
    expect(runsPackage(['cd hello', 'npm install'])).toBe(true);
  });
});

describe('shell blocks as terminal rows', () => {
  it('turns each command line into a row, a comment above it into its label', () => {
    expect(shellRows('# scaffold\nnpx @leclap/cli init hello\n\ncd hello\n$ npm install\n')).toEqual([
      { command: 'npx @leclap/cli init hello', label: 'scaffold' },
      { command: 'cd hello' },
      { command: 'npm install' },
    ]);
  });

  it('joins a backslash-continued command into one row', () => {
    expect(shellRows('leclap render a.json \\\n  --manifest')).toEqual([
      { command: 'leclap render a.json --manifest' },
    ]);
  });
});
