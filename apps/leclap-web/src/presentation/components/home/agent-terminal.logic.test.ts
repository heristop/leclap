import { describe, expect, it } from 'vitest';
import { frameAt, scheduleScript, type ScriptLine } from './agent-terminal.logic';

const script: ScriptLine[] = [
  { kind: 'command', text: 'pnpm dlx @leclap/cli init hello' },
  { kind: 'output', text: '✓ Created hello', tone: 'ok' },
  { kind: 'prompt', text: 'Make a six second teaser' },
  { kind: 'tool', name: 'validate_template', result: 'valid', status: 'ok', ms: 117 },
  { kind: 'tool', name: 'compose_video', result: 'build/output.mp4', status: 'ok', ms: 2363, render: true },
];

describe('scheduleScript', () => {
  it('lays the lines out in order inside 0..end, each cue after the last', () => {
    const cues = scheduleScript(script, 0.8);

    expect(cues).toHaveLength(script.length);
    expect(cues[0].at).toBeGreaterThanOrEqual(0);
    expect(cues.at(-1)?.end).toBeCloseTo(0.8, 5);
    for (const [index, cue] of cues.slice(1).entries()) expect(cue.at).toBeGreaterThanOrEqual(cues[index].end);
  });

  it('gives a typed line more of the scroll than a printed one', () => {
    const [command, output] = scheduleScript(script, 0.8);

    expect(command.end - command.at).toBeGreaterThan(output.end - output.at);
  });
});

describe('frameAt', () => {
  const cues = scheduleScript(script, 0.8);

  it('shows nothing typed before the first cue starts', () => {
    const frame = frameAt(cues, 0);

    expect(frame.rows[0].text).toBe('');
    expect(frame.rows).toHaveLength(1);
    expect(frame.phase).toBe('idle');
  });

  it('types a command a whole character at a time', () => {
    const command = cues[0];
    const mid = (command.at + command.end) / 2;
    const row = frameAt(cues, mid).rows[0];

    expect(row.typing).toBe(true);
    expect('pnpm dlx @leclap/cli init hello'.startsWith(row.text)).toBe(true);
    expect(row.text.length).toBeGreaterThan(0);
    expect(row.text.length).toBeLessThan('pnpm dlx @leclap/cli init hello'.length);
  });

  it('streams a prompt a whole word at a time', () => {
    const prompt = cues[2];
    const text = frameAt(cues, (prompt.at + prompt.end) / 2).rows[2].text;

    expect('Make a six second teaser'.startsWith(text)).toBe(true);
    expect(text.endsWith(' ')).toBe(false);
  });

  it('runs a tool before it reports, then reports its result', () => {
    const tool = cues[3];
    const running = frameAt(cues, tool.at + 0.0001).rows[3];
    const done = frameAt(cues, tool.end).rows[3];

    expect(running.typing).toBe(true);
    expect(done.typing).toBe(false);
  });

  it('renders while the render tool runs, then has a video ready', () => {
    const render = cues[4];

    expect(frameAt(cues, render.at + 0.0001).phase).toBe('rendering');
    expect(frameAt(cues, render.end).phase).toBe('ready');
    expect(frameAt(cues, 1).phase).toBe('ready');
  });

  it('reports the render progress between 0 and 1 while it runs', () => {
    const render = cues[4];
    const mid = (render.at + render.end) / 2;

    expect(frameAt(cues, mid).render).toBeGreaterThan(0);
    expect(frameAt(cues, mid).render).toBeLessThan(1);
    expect(frameAt(cues, 1).render).toBe(1);
  });

  it('shows every line in full at the end', () => {
    const frame = frameAt(cues, 1);

    expect(frame.rows).toHaveLength(script.length);
    expect(frame.rows.every((row) => !row.typing)).toBe(true);
    expect(frame.rows[0].text).toBe('pnpm dlx @leclap/cli init hello');
  });
});
