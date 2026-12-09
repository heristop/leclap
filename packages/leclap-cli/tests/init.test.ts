import { describe, it, expect } from 'vitest';
import { TemplateDescriptorSchema, TemplateValidator } from 'ffmpeg-video-composer';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { starterFiles, detectPackageManager, resolveInitChoices } from '../src/commands/init';
import { runCli } from './helpers/ffmpeg-without-drawtext';

describe('starterFiles (base)', () => {
  const files = starterFiles('demo');

  it('includes the core starter files', () => {
    expect(Object.keys(files).sort()).toEqual([
      '.agents/skills/authoring-leclap-videos/SKILL.md',
      'AGENTS.md',
      'CLAUDE.md',
      'README.md',
      'assets/.gitkeep',
      'package.json',
      'pnpm-workspace.yaml',
      'template.json',
    ]);
  });

  // The agent guidance ships on every path, MCP or not: without it a --no-mcp project carries no
  // LeClap context at all, which is the case that needs it most.
  it('always scaffolds the agent skill and its pointer', () => {
    expect(files['.agents/skills/authoring-leclap-videos/SKILL.md']).toContain('name: authoring-leclap-videos');
    expect(files['AGENTS.md']).toContain('.agents/skills/authoring-leclap-videos/SKILL.md');
    expect(files['CLAUDE.md']).toContain('@AGENTS.md');
  });

  it('produces a compile-valid template descriptor', () => {
    const descriptor: unknown = JSON.parse(files['template.json']);
    expect(TemplateDescriptorSchema.safeParse(descriptor).success).toBe(true);
  });

  it('wires a render script + the project name into package.json', () => {
    const pkg = JSON.parse(files['package.json']) as { name: string; scripts: { render: string } };
    expect(pkg.name).toBe('demo');
    expect(pkg.scripts.render).toContain('leclap render template.json');
  });

  it('keeps every path inside the project (no escape)', () => {
    for (const rel of Object.keys(files)) {
      expect(rel.startsWith('/')).toBe(false);
      expect(rel.includes('..')).toBe(false);
    }
  });
});

describe('starter creative direction', () => {
  it('embeds a supplied brief without substituting it for rendered copy', () => {
    const files = starterFiles('demo', { creativeDirection: '  Quiet editorial. Hold the final line.  ' });
    const descriptor = JSON.parse(files['template.json']);
    expect(descriptor.meta.creativeDirection).toBe('Quiet editorial. Hold the final line.');
    expect(descriptor.sections[0].inputs[0].html).toContain('Hello, LeClap');
    expect(TemplateDescriptorSchema.safeParse(descriptor).success).toBe(true);
  });

  it('provides direction in the starter', () => {
    const files = starterFiles('demo');
    expect(JSON.parse(files['template.json']).meta.creativeDirection.length).toBeGreaterThan(0);
    expect(files['README.md']).toContain('meta.creativeDirection');
    expect(files['README.md']).toContain(
      'Needs FFmpeg on your PATH. Run `npx leclap diagnose` if `leclap render` stops.'
    );
    expect(files['README.md']).not.toMatch(/drawtext|libfreetype/);
  });

  it('draws the starter title as an html layer, with no drawtext filter', () => {
    const section = JSON.parse(starterFiles('demo')['template.json']).sections[0];
    expect(section.filters).toBeUndefined();
    expect(section.inputs).toHaveLength(1);
    expect(section.inputs[0].type).toBe('html');
    expect(section.inputs[0].css).toContain('Bebas Neue');
  });

  it.each([' ', 'x'.repeat(4001)])('rejects a supplied brief that cannot validate', (creativeDirection) => {
    expect(() => starterFiles('demo', { creativeDirection })).toThrow();
  });
});

describe('starterFiles (mcp)', () => {
  const files = starterFiles('demo', { mcp: true, projectDir: '/abs/demo' });

  it('adds the .mcp.json', () => {
    expect(Object.keys(files).sort()).toEqual([
      '.agents/skills/authoring-leclap-videos/SKILL.md',
      '.mcp.json',
      'AGENTS.md',
      'CLAUDE.md',
      'README.md',
      'assets/.gitkeep',
      'package.json',
      'pnpm-workspace.yaml',
      'template.json',
    ]);
  });

  it('points the MCP at the project dirs', () => {
    const config = JSON.parse(files['.mcp.json']) as { mcpServers: { leclap: { env: Record<string, string> } } };
    const { env } = config.mcpServers.leclap;
    expect(env.LECLAP_MCP_MEDIA_DIR).toBe('/abs/demo');
    expect(env.LECLAP_MCP_OUTPUT_DIR).toBe('/abs/demo/build');
  });
});

describe('starterFiles (mcp, zero-install)', () => {
  const files = starterFiles('demo', { mcp: true, projectDir: '/abs/demo' });

  it('runs the MCP zero-install (`npx -y`) and adds no @leclap/mcp devDependency', () => {
    const config = JSON.parse(files['.mcp.json']) as { mcpServers: { leclap: { args: string[] } } };
    expect(config.mcpServers.leclap.args).toEqual(['-y', '@leclap/mcp']);

    const pkg = JSON.parse(files['package.json']) as { devDependencies: Record<string, string> };
    expect(pkg.devDependencies['@leclap/mcp']).toBeUndefined();
    expect(pkg.devDependencies['@leclap/cli']).toBeDefined();
  });
});

describe('detectPackageManager', () => {
  it('reads the package manager from npm_config_user_agent', () => {
    expect(detectPackageManager('pnpm/9.0.0 npm/? node/v22')).toBe('pnpm');
    expect(detectPackageManager('yarn/4.1.0 npm/?')).toBe('yarn');
    expect(detectPackageManager('bun/1.1.0')).toBe('bun');
    expect(detectPackageManager('npm/10.0.0 node/v22')).toBe('npm');
  });

  it('defaults to npm for an unknown or empty agent', () => {
    // Pass an explicit value: a bare `undefined` would fall through to the default param
    // (`process.env.npm_config_user_agent`), which is set by whatever pm runs the test.
    expect(detectPackageManager('')).toBe('npm');
    expect(detectPackageManager('deno/2.0.0')).toBe('npm');
  });
});

describe('starterFiles — versions + package manager', () => {
  const pkgOf = (opts?: Parameters<typeof starterFiles>[1]) =>
    JSON.parse(starterFiles('demo', opts)['package.json']) as {
      devDependencies: Record<string, string>;
      pnpm?: unknown;
    };

  it('pins @leclap/cli to a caret on the given cli version', () => {
    expect(pkgOf({ cliVersion: '0.2.0' }).devDependencies['@leclap/cli']).toBe('^0.2.0');
  });

  it('falls back to `latest` when no cli version is given', () => {
    expect(pkgOf().devDependencies['@leclap/cli']).toBe('latest');
  });

  it('approves pnpm dependency builds in pnpm-workspace.yaml so ffmpeg-static unpacks', () => {
    // pnpm 11+ reads build approvals only from pnpm-workspace.yaml's `allowBuilds` map and fails the
    // install (strictDepBuilds) on any unapproved build script — ffmpeg-static's postinstall is one.
    const workspace = starterFiles('demo', { mcp: true })['pnpm-workspace.yaml'];
    expect(workspace).toBe('allowBuilds:\n  ffmpeg-static: true\n');
  });

  it('drops the `pnpm` package.json field (ignored since pnpm 11)', () => {
    expect(pkgOf().pnpm).toBeUndefined();
  });

  it('renders the detected package manager in the README install steps', () => {
    const readme = (pm: 'npm' | 'pnpm' | 'yarn' | 'bun') => starterFiles('demo', { packageManager: pm })['README.md'];
    expect(readme('pnpm')).toContain('pnpm install');
    expect(readme('pnpm')).toContain('pnpm render');
    expect(readme('bun')).toContain('bun install');
    expect(readme('npm')).not.toContain('pnpm install');
  });
});

describe('resolveInitChoices', () => {
  it('defaults to MCP wiring on, nothing asked', () => {
    expect(resolveInitChoices({})).toEqual({ mcp: true });
  });

  it('keeps --yes as a synonym for the defaults', () => {
    expect(resolveInitChoices({ yes: true })).toEqual({ mcp: true });
  });

  it('turns the MCP wiring off with --no-mcp', () => {
    expect(resolveInitChoices({ mcp: false })).toEqual({ mcp: false });
  });

  it('ignores --no-remotion so old scripts keep working', () => {
    expect(resolveInitChoices({ remotion: false, mcp: false })).toEqual({ mcp: false });
    expect(resolveInitChoices({ remotion: false })).toEqual({ mcp: true });
  });
});

describe('default starter (no flags)', () => {
  const files = starterFiles('demo', { ...resolveInitChoices({}), projectDir: '/abs/demo' });

  it('writes the zero-install .mcp.json', () => {
    const config = JSON.parse(files['.mcp.json']) as { mcpServers: { leclap: { args: string[] } } };
    expect(config.mcpServers.leclap.args).toEqual(['-y', '@leclap/mcp']);
  });

  it('never mentions remotion in any generated file', () => {
    for (const [file, contents] of Object.entries(files)) {
      expect(file.toLowerCase(), file).not.toContain('remotion');
      expect(contents.toLowerCase(), file).not.toContain('remotion');
    }
  });
});

describe('leclap init --remotion', () => {
  const REMOVED =
    'The Remotion starter was removed. Animated intros are HTML layers now: see the "Animated cards (motion)" section at https://leclap.dev/doc/sections.';

  it('fails with the removal message before writing any file', async () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-init-remotion-'));
    const result = await runCli(['init', 'demo', '--remotion'], { cwd });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(REMOVED);
    expect(fs.existsSync(path.join(cwd, 'demo'))).toBe(false);
  });

  it('accepts --no-remotion and changes nothing', async () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-init-no-remotion-'));
    const result = await runCli(['init', 'demo', '--no-remotion'], { cwd });
    expect(result.code, result.stderr).toBe(0);
    expect(fs.existsSync(path.join(cwd, 'demo', 'template.json'))).toBe(true);
  });
});

describe('starterFiles (pacing)', () => {
  it('renders a starter the pacing lint has nothing to say about', () => {
    const template = JSON.parse(starterFiles('demo')['template.json']);

    expect(new TemplateValidator().getMotionWarnings(template)).toEqual([]);
  });
});
