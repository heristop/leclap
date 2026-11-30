// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

const load = async () => {
  vi.resetModules();

  return import('./package-manager.store');
};

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('package manager store', () => {
  it('defaults to pnpm, on the server and on first read', async () => {
    const store = await load();

    expect(store.getServerSnapshot().pm).toBe('pnpm');
    expect(store.getSnapshot().pm).toBe('pnpm');
    expect(store.getSnapshot().switched).toBe(false);
  });

  it('notifies subscribers once per change and keeps a stable snapshot between changes', async () => {
    const store = await load();
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    const before = store.getSnapshot();

    expect(store.getSnapshot()).toBe(before);
    store.setPackageManager('bun');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toEqual({ pm: 'bun', switched: true });

    store.setPackageManager('bun');
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    store.setPackageManager('yarn');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('remembers the choice and restores it without flagging a switch', async () => {
    const first = await load();
    first.setPackageManager('yarn');

    const second = await load();

    expect(second.getSnapshot()).toEqual({ pm: 'yarn', switched: false });
  });

  it('ignores a stored value it does not know', async () => {
    localStorage.setItem('leclap:package-manager', 'cargo');
    const store = await load();

    expect(store.getSnapshot().pm).toBe('pnpm');
  });

  it('survives a storage that throws', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    const store = await load();

    expect(store.getSnapshot().pm).toBe('pnpm');
    expect(() => {
      store.setPackageManager('bun');
    }).not.toThrow();
    expect(store.getSnapshot().pm).toBe('bun');
  });
});
