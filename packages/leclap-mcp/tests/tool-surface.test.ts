import 'reflect-metadata';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';

import { createServer } from '../src/server.js';

// Every tool's name and description is paid for on every agent turn, so the surface is pinned: a new
// tool has to be added here on purpose.
const ALWAYS = [
  'analyze_music',
  'analyze_sound',
  'compose_video',
  'edit_template',
  'extract_structure',
  'extract_style',
  'get_capabilities',
  'get_motion_catalog',
  'get_samples',
  'get_template_schema',
  'open_in_builder',
  'probe_media',
  'render_frames',
  'transcribe_media',
  'validate_template',
];

async function toolNames(allowNetwork = false): Promise<string[]> {
  const server = createServer({
    mediaDir: '/unused',
    outputDir: '/unused',
    renderTimeoutMs: 1000,
    allowNetwork,
  });
  const client = new Client({ name: 'surface-client', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);

  try {
    return (await client.listTools()).tools.map((tool) => tool.name).sort();
  } finally {
    await Promise.all([client.close(), server.close()]);
  }
}

describe('the MCP tool surface', () => {
  it('exposes exactly the 15 tools; no render_remotion_clip, get_effect_schema, render_preview', async () => {
    const names = await toolNames();

    expect(names).toEqual(ALWAYS);
    expect(names).toHaveLength(15);
    expect(names).not.toContain('render_remotion_clip');
    expect(names).not.toContain('get_effect_schema');
    expect(names).not.toContain('render_preview');
  });

  it('adds extract_brand only when the network is allowed', async () => {
    expect(await toolNames(true)).toEqual([...ALWAYS, 'extract_brand'].sort());
  });
});
