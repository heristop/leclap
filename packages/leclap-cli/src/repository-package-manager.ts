// The package manager a repository uses, read from its lockfile. Pure: the probe is injected.
import path from 'node:path';
import type { FolderProbe } from './evidence-destination.js';
import { detectPackageManager, type PackageManager } from './starter-project.js';

const LOCKFILES: ReadonlyArray<readonly [string, PackageManager]> = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['package-lock.json', 'npm'],
];

/** The lockfile's package manager; without a lockfile, the one that ran leclap (`ua` is its user agent). */
export function repositoryPackageManager(
  root: string,
  probe: FolderProbe,
  ua = process.env.npm_config_user_agent
): PackageManager {
  const found = LOCKFILES.find(([file]) => probe(path.join(root, file)) === 'file');

  return found ? found[1] : detectPackageManager(ua);
}
