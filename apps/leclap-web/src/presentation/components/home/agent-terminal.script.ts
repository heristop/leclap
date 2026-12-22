// The session the agent terminal plays, recorded rather than written: `pnpm dlx @leclap/cli init hello` and
// `pnpm install` in an empty folder, then an agent client on the project's .mcp.json driving the published
// @leclap/mcp over stdio. The tool names, findings, timings, render id and file size are that run's own; version
// numbers are left out, so the session does not age with each release.
// The preview template at /videos/home/agent-teaser.json includes a later copy edit to clarify token use.
// Commands and tool output stay in English in every language; the prompt and agent narration are translated.
import type { ScriptLine } from './agent-terminal.logic';

export interface AgentWords {
  prompt: string;
  schema: string;
  draft: string;
  fixFont: string;
  holdLonger: string;
  done: string;
}

/** Where the preview's video comes from, and the template that drew it. */
export const AGENT_TEASER = {
  mp4: '/videos/home/agent-teaser.mp4',
  webm: '/videos/home/agent-teaser.webm',
  poster: '/videos/home/agent-teaser.webp',
  template: '/videos/home/agent-teaser.json',
} as const;

/** The two commands a visitor can copy: the terminal's first lines. */
export const AGENT_COMMANDS = ['pnpm dlx @leclap/cli init hello', 'cd hello && pnpm install'] as const;

export const agentScript = (words: AgentWords): ScriptLine[] => [
  { kind: 'command', text: AGENT_COMMANDS[0] },
  { kind: 'output', text: '✓ Created hello', tone: 'ok' },
  { kind: 'command', text: AGENT_COMMANDS[1] },
  { kind: 'output', text: '+ @leclap/cli', tone: 'muted' },
  { kind: 'output', text: '◆ leclap connected · .mcp.json · 15 tools', tone: 'brand' },
  { kind: 'prompt', text: words.prompt },
  { kind: 'note', text: words.schema },
  { kind: 'tool', name: 'get_template_schema', result: 'schema and authoring guide', status: 'ok', ms: 46 },
  { kind: 'note', text: words.draft },
  {
    kind: 'tool',
    name: 'validate_template',
    result: '"Oswald" is not a bundled font → use "oswald"',
    status: 'error',
    ms: 19,
  },
  { kind: 'note', text: words.fixFont },
  {
    kind: 'tool',
    name: 'validate_template',
    result: 'valid · 2 motion findings: headline_hold_short',
    status: 'warn',
    ms: 515,
  },
  { kind: 'note', text: words.holdLonger },
  { kind: 'tool', name: 'validate_template', result: 'valid · 3 sections, portrait', status: 'ok', ms: 117 },
  {
    kind: 'tool',
    name: 'compose_video',
    result: 'build/1796258694754-ffca7f/output.mp4 · 6s · 749 KB · QC verified',
    status: 'ok',
    ms: 2363,
    render: true,
  },
  { kind: 'note', text: words.done },
];
