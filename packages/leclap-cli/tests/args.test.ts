import { describe, it, expect } from 'vitest';
import { rewriteArgv, KNOWN_COMMANDS } from '../src/args';

describe('rewriteArgv', () => {
  it('prepends "render" for a bare template path', () => {
    expect(rewriteArgv(['my-template.json'], KNOWN_COMMANDS)).toEqual(['render', 'my-template.json']);
  });

  it('prepends "render" for any non-command, non-flag first token', () => {
    expect(rewriteArgv(['typo'], KNOWN_COMMANDS)).toEqual(['render', 'typo']);
  });

  it('leaves known subcommands untouched', () => {
    expect(rewriteArgv(['render', 'x.json'], KNOWN_COMMANDS)).toEqual(['render', 'x.json']);
    expect(rewriteArgv(['init', 'foo'], KNOWN_COMMANDS)).toEqual(['init', 'foo']);
    expect(rewriteArgv(['diagnose'], KNOWN_COMMANDS)).toEqual(['diagnose']);
    expect(rewriteArgv(['validate', 'x.json'], KNOWN_COMMANDS)).toEqual(['validate', 'x.json']);
    expect(rewriteArgv(['samples', 'list'], KNOWN_COMMANDS)).toEqual(['samples', 'list']);
    expect(rewriteArgv(['reference', 'clip.mp4'], KNOWN_COMMANDS)).toEqual(['reference', 'clip.mp4']);
    expect(rewriteArgv(['attach', 'gitlab', 'out/evidence.mp4'], KNOWN_COMMANDS)).toEqual([
      'attach',
      'gitlab',
      'out/evidence.mp4',
    ]);
  });

  it('does not rewrite capture to render', () => {
    expect(rewriteArgv(['capture', 'after'], KNOWN_COMMANDS)).toEqual(['capture', 'after']);
  });

  it('leaves flags and empty argv untouched', () => {
    expect(rewriteArgv(['--help'], KNOWN_COMMANDS)).toEqual(['--help']);
    expect(rewriteArgv(['-v'], KNOWN_COMMANDS)).toEqual(['-v']);
    expect(rewriteArgv([], KNOWN_COMMANDS)).toEqual([]);
  });
});

describe('a --fillers without a language', () => {
  const rewrite = (...argv: string[]) => rewriteArgv(['transcribe', ...argv], KNOWN_COMMANDS).slice(1);

  it.each([
    ['last', ['take.mp4', '--fillers'], ['take.mp4', '--fillers=auto']],
    ['before another flag', ['take.mp4', '--fillers', '--autotrim'], ['take.mp4', '--fillers=auto', '--autotrim']],
    ['before the video', ['--fillers', 'take.mp4'], ['--fillers=auto', 'take.mp4']],
    ['before a path', ['--autotrim', '--fillers', './my takes/a'], ['--autotrim', '--fillers=auto', './my takes/a']],
  ])('detects it when it comes %s', (_place, argv, expected) => {
    expect(rewrite(...argv)).toEqual(expected);
  });

  it('keeps the language given, in both forms', () => {
    expect(rewrite('--fillers', 'fr', 'take.mp4')).toEqual(['--fillers', 'fr', 'take.mp4']);
    expect(rewrite('take.mp4', '--fillers=fr-CA')).toEqual(['take.mp4', '--fillers=fr-CA']);
  });
});
