import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const SCRIPT = readFileSync(fileURLToPath(new URL('../assets/attach-github.js', import.meta.url)), 'utf8');

interface Page {
  appended: { id: string; type: string }[];
  files: File[];
}

// The script only touches `document` and `globalThis` at load time and in the file-input mode; no DOM library.
function load(): { page: Page; api: Record<string, (...args: unknown[]) => unknown> } {
  const page: Page = { appended: [], files: [] };
  const input = { id: '', type: '', style: {} as Record<string, string>, files: page.files };
  const document = {
    createElement: () => input,
    getElementById: (id: string) => (page.appended.some((el) => el.id === id) ? input : null),
    body: { appendChild: (el: { id: string; type: string }) => page.appended.push(el) },
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const context = vm.createContext({ document, setTimeout, window: { scrollTo() {} } });

  context.globalThis = context;
  vm.runInContext(SCRIPT, context);

  return { page, api: context as unknown as Record<string, (...args: unknown[]) => unknown> };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('attach-github.js', () => {
  it('exposes the five functions', () => {
    const { api } = load();

    for (const name of ['attachVideo', 'startAttachVideo', 'attachVideoResult', 'attachFileInput', 'startAttachFile']) {
      expect(typeof api[name]).toBe('function');
    }
  });

  it('adds one hidden file input and returns its selector', () => {
    const { api, page } = load();

    expect(api.attachFileInput()).toBe('#leclap-attach-file');
    expect(api.attachFileInput()).toBe('#leclap-attach-file');
    expect(page.appended).toHaveLength(1);
    expect(page.appended[0]).toMatchObject({ id: 'leclap-attach-file', type: 'file' });
  });

  it('reports an empty input as an error', async () => {
    const { api } = load();

    api.attachFileInput();

    expect(api.startAttachFile()).toBe('started');
    await settle();
    expect(api.attachVideoResult()).toBe(
      "error: no file in #leclap-attach-file: fill it with the browser tool's file upload first"
    );
  });

  it('answers busy while a run is pending', () => {
    const { api } = load();

    api.attachFileInput();

    expect(api.startAttachVideo('https://x/e.mp4')).toBe('started');
    expect(api.startAttachVideo('https://x/e.mp4')).toBe('busy');
    expect(api.attachVideoResult()).toBe('pending');
  });
});
