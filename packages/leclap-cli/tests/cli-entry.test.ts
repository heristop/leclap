import 'reflect-metadata';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The commands look for a leclap.config.json from the working directory up. These tests mock the file reads, so a
// real project file above the package (the repository's own) would be parsed from mocked text: run them from an
// empty temporary directory instead.
const isolatedCwd = mkdtempSync(path.join(os.tmpdir(), 'leclap-cli-cwd-'));

beforeEach(() => {
  vi.spyOn(process, 'cwd').mockReturnValue(isolatedCwd);
});

const compileMock = vi.fn();
const nodeLabelFitMock = vi.fn(async (..._args: unknown[]): Promise<{ errors: unknown[]; warnings: unknown[] }> => ({
  errors: [],
  warnings: [],
}));

vi.mock('ffmpeg-video-composer', () => ({
  whisperNeeds: () => [],
  compile: (...args: unknown[]) => compileMock(...args),
  nodeLabelFit: (...args: unknown[]) => nodeLabelFitMock(...args),
  nodeGlyphWarnings: async () => [],
  evidenceBackdrop: () => null,
  nodeGeometryWarnings: async () => [],
  TemplateValidator: class {
    validateTemplate() {
      return { success: true };
    }
    getMotionWarnings() {
      return [];
    }
  },
  Terminal: {
    showError: vi.fn(),
    showSuccess: vi.fn(),
    startSpinner: vi.fn(),
    stopSpinner: vi.fn(),
  },
}));

vi.mock('node:fs/promises', () => ({
  default: {
    readFile: vi.fn(async () => '{"sections":[]}'),
    mkdir: vi.fn(async () => undefined),
  },
}));

vi.mock('picocolors', () => {
  const passthrough = (value: string) => value;

  return {
    default: {
      blue: passthrough,
      bold: passthrough,
      cyan: passthrough,
      dim: passthrough,
      green: passthrough,
      red: passthrough,
      yellow: passthrough,
    },
  };
});

// The engine's compile() resolves null on failure and reports why through the reporter's onError.
const failWith =
  (reason: string) =>
  async (_config: unknown, _template: unknown, reporter?: { onError?: (error: Error) => void }): Promise<null> => {
    reporter?.onError?.(new Error(reason));

    return null;
  };

describe('render command', () => {
  let exitSpy: ReturnType<typeof vi.spyOn>;
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    compileMock.mockResolvedValue('/build/final.mp4');
    exitSpy = vi.spyOn(process, 'exit').mockImplementation(((): never => undefined as never) as never);
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    exitSpy.mockRestore();
    logSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it('exits with failure when compilation resolves without an output path', async () => {
    compileMock.mockResolvedValue(null);

    const { render } = await import('../src/commands/render');
    await render.run?.({ args: { template: 'x.json' } } as never);

    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Compilation failed to produce output'));
    expect(logSpy).not.toHaveBeenCalledWith(expect.stringContaining('Rendered'));
  });

  // The engine resolves null on failure and hands the cause to the reporter's onError; the CLI must
  // print that cause (which names the failing section), not the generic "no output" line.
  function failWithSectionError() {
    compileMock.mockImplementation(failWith('Section "broken" failed: font Nope.ttf could not be resolved'));
  }

  it('exits 1 with the section failure reported by the engine', async () => {
    failWithSectionError();

    const { render } = await import('../src/commands/render');
    await render.run?.({ args: { template: 'x.json' } } as never);

    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Section "broken" failed: font Nope.ttf'));
    expect(logSpy).not.toHaveBeenCalledWith(expect.stringContaining('Rendered'));
  });

  it('prints the reason the engine reported without FFmpeg install hints', async () => {
    compileMock.mockImplementation(failWith("FFmpeg command failed\nNo such filter: 'definitelynotafilter'"));

    const { render } = await import('../src/commands/render');
    await render.run?.({ args: { template: 'x.json' } } as never);

    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("No such filter: 'definitelynotafilter'"));
    expect(errorSpy).not.toHaveBeenCalledWith(expect.stringContaining('leclap diagnose'));
    expect(errorSpy).not.toHaveBeenCalledWith(expect.stringContaining('npm i ffmpeg-static'));
  });

  it('refuses to render copy that does not fit, naming the authored field', async () => {
    nodeLabelFitMock.mockResolvedValueOnce({
      errors: [
        {
          path: 'sections[2].layout.panes[0].label',
          message: 'the label is 132px wide, 64px available at size 20: shorten it or lower labels.size',
        },
      ],
      warnings: [],
    });

    const { render } = await import('../src/commands/render');
    await render.run?.({ args: { template: 'x.json' } } as never);

    expect(compileMock).not.toHaveBeenCalled();
    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('sections[2].layout.panes[0].label: the label is 132px wide')
    );
  });

  it('keeps the FFmpeg install hints for an engine that fails to start', async () => {
    compileMock.mockRejectedValue(new Error('FFmpeg not found'));

    const { render } = await import('../src/commands/render');
    await render.run?.({ args: { template: 'x.json' } } as never);

    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('FFmpeg not found'));
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('leclap diagnose'));
  });

  it('puts the section failure in the --json error payload', async () => {
    failWithSectionError();
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

    const { render } = await import('../src/commands/render');
    await render.run?.({ args: { template: 'x.json', json: true } } as never);

    const out = writeSpy.mock.calls.map((c) => String(c[0])).join('');
    writeSpy.mockRestore();
    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(JSON.parse(out.trim())).toEqual({
      ok: false,
      error: 'Section "broken" failed: font Nope.ttf could not be resolved',
    });
  });

  it('emits a machine-readable JSON error (not human stderr) in --json mode when the template is missing', async () => {
    const fsMod = (await import('node:fs/promises')).default;
    vi.mocked(fsMod.readFile).mockRejectedValueOnce(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
    // Halt at the first exit(1) so the assertion sees only the error output, not a later render.
    exitSpy.mockImplementation(((code?: number): never => {
      throw new Error(`exit:${code}`);
    }) as never);
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

    const { render } = await import('../src/commands/render');
    await expect(render.run?.({ args: { template: 'missing.json', json: true } } as never)).rejects.toThrow('exit:1');

    const out = writeSpy.mock.calls.map((c) => String(c[0])).join('');
    expect(out).toContain('"ok":false');
    expect(out).toContain('missing.json');
    expect(errorSpy).not.toHaveBeenCalled();
    writeSpy.mockRestore();
  });
});
