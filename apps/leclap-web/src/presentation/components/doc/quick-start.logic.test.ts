import { describe, expect, it } from 'vitest';
import { PACKAGE_MANAGERS, quickStartScript, quickStartSteps } from './quick-start.logic';

describe('quick start', () => {
  it('scaffolds, installs and renders with each package manager', () => {
    expect(quickStartSteps('npm').map(({ command }) => command)).toEqual([
      'npx @leclap/cli init my-video',
      'cd my-video && npm install',
      'npm run render',
    ]);
    expect(quickStartSteps('pnpm').map(({ command }) => command)).toEqual([
      'pnpm dlx @leclap/cli init my-video',
      'cd my-video && pnpm install',
      'pnpm render',
    ]);
    expect(quickStartSteps('yarn').map(({ command }) => command)).toEqual([
      'yarn dlx @leclap/cli init my-video',
      'cd my-video && yarn',
      'yarn render',
    ]);
    expect(quickStartSteps('bun').map(({ command }) => command)).toEqual([
      'bunx @leclap/cli init my-video',
      'cd my-video && bun install',
      'bun run render',
    ]);
  });

  it('names every step the same way whatever the package manager', () => {
    for (const pm of PACKAGE_MANAGERS) {
      expect(quickStartSteps(pm).map(({ id }) => id)).toEqual(['scaffold', 'install', 'render']);
    }
  });

  it('copies the three steps as one script, a line each', () => {
    expect(quickStartScript('npm')).toBe('npx @leclap/cli init my-video\ncd my-video && npm install\nnpm run render');
  });
});
