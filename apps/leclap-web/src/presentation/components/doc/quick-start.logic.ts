// The CLI quick start for the reader's package manager: scaffold, install, render. Each manager differs in its
// one-off runner (npx / pnpm dlx / yarn dlx / bunx), its install verb and how it runs a package script. Commands are
// what you type, so they are never translated.

export const PACKAGE_MANAGERS = ['pnpm', 'npm', 'yarn', 'bun'] as const;
export type PackageManager = (typeof PACKAGE_MANAGERS)[number];

export type QuickStartStepId = 'scaffold' | 'install' | 'render';

export interface QuickStartStep {
  id: QuickStartStepId;
  command: string;
}

const RUNNER: Record<PackageManager, string> = { npm: 'npx', pnpm: 'pnpm dlx', yarn: 'yarn dlx', bun: 'bunx' };
const INSTALL: Record<PackageManager, string> = {
  npm: 'npm install',
  pnpm: 'pnpm install',
  yarn: 'yarn',
  bun: 'bun install',
};
const RENDER: Record<PackageManager, string> = {
  npm: 'npm run render',
  pnpm: 'pnpm render',
  yarn: 'yarn render',
  bun: 'bun run render',
};

export const quickStartSteps = (pm: PackageManager): readonly QuickStartStep[] => [
  { id: 'scaffold', command: `${RUNNER[pm]} @leclap/cli init my-video` },
  { id: 'install', command: `cd my-video && ${INSTALL[pm]}` },
  { id: 'render', command: RENDER[pm] },
];

// What the third command prints when it is done: the CLI's own result line (`summaryLine` in @leclap/cli), less the
// file size and the seconds, which are the reader's machine's to state. Terminal output, so never translated.
export const RENDER_OUTCOME = { status: 'Rendered', path: 'build/output.mp4' } as const;

export const isPackageManager = (value: string | null): value is PackageManager =>
  PACKAGE_MANAGERS.some((pm) => pm === value);
