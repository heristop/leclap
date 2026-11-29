import { describe, expect, it } from 'vitest';
import { markExcerptLines, splitIndent, tokenizeJsonLine, tokenizeShellLine } from './code-tokens.logic';

const joined = (tokens: { text: string }[]) => tokens.map(({ text }) => text).join('');

describe('tokenizeJsonLine', () => {
  it('tells a key from a string value', () => {
    expect(tokenizeJsonLine('"type": "drawtext",')).toEqual([
      { type: 'key', text: '"type"' },
      { type: 'punct', text: ':' },
      { type: 'space', text: ' ' },
      { type: 'string', text: '"drawtext"' },
      { type: 'punct', text: ',' },
    ]);
  });

  it('reads numbers, literals and nested punctuation', () => {
    const tokens = tokenizeJsonLine('{ "fps": 30, "delay": 0.04, "loop": true, "x": -1.5e2, "y": null }');

    expect(tokens.filter(({ type }) => type === 'number').map(({ text }) => text)).toEqual(['30', '0.04', '-1.5e2']);
    expect(tokens.filter(({ type }) => type === 'literal').map(({ text }) => text)).toEqual(['true', 'null']);
    expect(tokens.filter(({ type }) => type === 'key').map(({ text }) => text)).toEqual([
      '"fps"',
      '"delay"',
      '"loop"',
      '"x"',
      '"y"',
    ]);
  });

  it('keeps escaped quotes inside one string', () => {
    expect(tokenizeJsonLine(String.raw`"say \"hi\""`)).toEqual([{ type: 'string', text: String.raw`"say \"hi\""` }]);
  });

  it('a key is a string followed by a colon, even after spaces', () => {
    expect(tokenizeJsonLine('"text" : { "en": "MOVE" }')[0]).toEqual({ type: 'key', text: '"text"' });
  });

  it('never loses a character', () => {
    for (const line of ['  "a": [1, 2],', '}', '', '"unterminated', '@ weird ~']) {
      expect(joined(tokenizeJsonLine(line))).toBe(line);
    }
  });
});

describe('tokenizeShellLine', () => {
  it('splits the command, its flags and its arguments', () => {
    expect(tokenizeShellLine('leclap render template.json --output out.mp4')).toEqual([
      { type: 'command', text: 'leclap' },
      { type: 'space', text: ' ' },
      { type: 'arg', text: 'render' },
      { type: 'space', text: ' ' },
      { type: 'arg', text: 'template.json' },
      { type: 'space', text: ' ' },
      { type: 'flag', text: '--output' },
      { type: 'space', text: ' ' },
      { type: 'arg', text: 'out.mp4' },
    ]);
  });

  it('never loses a character', () => {
    const line = 'leclap verify out.mp4.manifest.json  --rerender';

    expect(joined(tokenizeShellLine(line))).toBe(line);
  });
});

describe('splitIndent', () => {
  it('separates the leading spaces from the content', () => {
    expect(splitIndent('      "type": "x"')).toEqual({ indent: '      ', content: '"type": "x"' });
    expect(splitIndent('}')).toEqual({ indent: '', content: '}' });
  });
});

describe('markExcerptLines', () => {
  const lines = [
    '{',
    '  "options": {',
    '    "backgroundColor": "#141416",',
    '    "duration": 3.2',
    '  },',
    '  "values": {',
    '    "text": { "en": "MOVE" },',
    '    "fontsize": 250',
    '  },',
    '  "reveal": {',
    '    "type": "slide-right",',
    '    "duration": 0.38',
    '  }',
    '}',
  ];

  it('marks the section length, the title text and the whole reveal block, whose own duration is not the section', () => {
    expect(markExcerptLines(lines)).toEqual([
      null,
      null,
      null,
      'section',
      null,
      null,
      'text',
      null,
      null,
      'reveal',
      'reveal',
      'reveal',
      'reveal',
      null,
    ]);
  });

  it("marks a title card's headline as the title, not its style", () => {
    expect(markExcerptLines(['"headline": { "en": "GO" },', '"headlineStyle": { "font": "bebas" },'])).toEqual([
      'text',
      null,
    ]);
  });

  it("marks a title card's subtitle as text too, not its style", () => {
    expect(markExcerptLines(['"subtitle": { "en": "Soon" },', '"subtitleStyle": { "font": "oswald" },'])).toEqual([
      'text',
      null,
    ]);
  });

  it('marks a whole title block when the title spans lines', () => {
    expect(markExcerptLines(['"text": {', '  "en": "MOVE"', '},', '"fontsize": 250'])).toEqual([
      'text',
      'text',
      'text',
      null,
    ]);
  });

  it('closes the reveal block on its own brace, not the first one', () => {
    const nested = ['"reveal": {', '  "a": { "b": 1 },', '  "c": 2', '},', '"after": 1'];

    expect(markExcerptLines(nested)).toEqual(['reveal', 'reveal', 'reveal', 'reveal', null]);
  });
});
