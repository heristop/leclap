import { describe, expect, it } from 'vitest';
import path from 'node:path';
import type { FolderProbe } from '../src/evidence-destination';
import { repositoryPackageManager } from '../src/repository-package-manager';

const ROOT = '/repo';

function probeWith(...files: string[]): FolderProbe {
  const present = new Set(files.map((file) => path.join(ROOT, file)));

  return (absolute) => (present.has(absolute) ? 'file' : 'none');
}

describe('repositoryPackageManager', () => {
  it.each([
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lock', 'bun'],
    ['bun.lockb', 'bun'],
    ['package-lock.json', 'npm'],
  ])('reads %s as %s', (lockfile, expected) => {
    expect(repositoryPackageManager(ROOT, probeWith(lockfile), 'pnpm/12.0.0')).toBe(expected);
  });

  it('prefers the lockfile to the package manager that ran leclap', () => {
    expect(repositoryPackageManager(ROOT, probeWith('yarn.lock'), 'pnpm/12.0.0')).toBe('yarn');
  });

  it('falls back to the package manager that ran leclap when there is no lockfile', () => {
    expect(repositoryPackageManager(ROOT, probeWith(), 'bun/1.2.0')).toBe('bun');
    expect(repositoryPackageManager(ROOT, probeWith(), '')).toBe('npm');
  });
});
