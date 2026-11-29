import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { timeline } from '../src/commands/timeline';

// Real engine, no mocks: `leclap timeline` times the video a render would make, so a template whose sections
// come from its content (a repeat over a list field) is never timed from a stand-in.
describe('leclap timeline', () => {
  let tmp: string;
  let out: string[];
  let previousExitCode: typeof process.exitCode;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'leclap-timeline-'));
    vi.spyOn(process, 'cwd').mockReturnValue(tmp);
    previousExitCode = process.exitCode;
    process.exitCode = undefined;
    out = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      out.push(String(chunk));

      return true;
    });
    await fs.writeFile(
      path.join(tmp, 'template.json'),
      JSON.stringify({
        global: {
          fields: {
            viewports: {
              type: 'list',
              required: true,
              items: { type: 'object', properties: { name: { type: 'text' } } },
            },
          },
        },
        sections: [{ name: 'cmp', type: 'color_background', repeat: { over: 'viewports' }, options: { duration: 2 } }],
      })
    );
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.exitCode = previousExitCode;
    await fs.rm(tmp, { recursive: true, force: true });
  });

  const run = async (content?: string) => {
    await timeline.run?.({ args: { template: 'template.json', json: true, content }, rawArgs: [] } as never);

    return JSON.parse(out.join('')) as { ok?: boolean; error?: string; duration?: number };
  };

  it('times the sections the content makes', async () => {
    await fs.writeFile(path.join(tmp, 'content.json'), JSON.stringify({ viewports: [{ name: 'a' }, { name: 'b' }] }));

    expect((await run('content.json')).duration).toBe(4);
  });

  it('refuses to time a template whose sections need content it was not given', async () => {
    const result = await run();

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/viewports/);
    expect(process.exitCode).toBe(1);
  });
});
