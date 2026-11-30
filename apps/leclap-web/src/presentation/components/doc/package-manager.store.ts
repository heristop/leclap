import { isPackageManager, type PackageManager } from './quick-start.logic';

// The reader's package manager, shared by every terminal on the page: pick bun once and each terminal retypes.
// A module store read through useSyncExternalStore. The server snapshot is always pnpm, so the prerender is
// stable; the remembered choice is read lazily on the client, where React reconciles it after hydration.

export interface PackageManagerState {
  pm: PackageManager;
  /** True once the reader switched on this page: only then do the commands animate their change. */
  switched: boolean;
}

const STORAGE_KEY = 'leclap:package-manager';
const DEFAULT_STATE: PackageManagerState = { pm: 'pnpm', switched: false };

const readStored = (): PackageManager => {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);

    return isPackageManager(stored) ? stored : DEFAULT_STATE.pm;
  } catch {
    return DEFAULT_STATE.pm;
  }
};

const writeStored = (pm: PackageManager) => {
  try {
    localStorage.setItem(STORAGE_KEY, pm);
  } catch {
    // Storage can be blocked (private window, site data off): the choice then lasts for the page only.
  }
};

let state: PackageManagerState | null = null;
const listeners = new Set<() => void>();

export const getSnapshot = (): PackageManagerState => {
  state ??= { pm: readStored(), switched: false };

  return state;
};

export const getServerSnapshot = (): PackageManagerState => DEFAULT_STATE;

export const subscribe = (listener: () => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

export const setPackageManager = (pm: PackageManager) => {
  if (getSnapshot().pm === pm) return;

  state = { pm, switched: true };
  writeStored(pm);

  for (const listener of listeners) listener();
};
