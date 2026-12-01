import { describe, expect, it } from 'vitest';
import { STARTER_PRESETS, buildDescriptor } from '@leclap/creative-kit/editor';
import { BUILTIN_THEMES } from 'ffmpeg-video-composer/src/core/theme/themes.ts';
import { createFakePort, toolCaller } from './fake-port';
import { GLOBAL_TOOLS } from './global-tools';

async function setup() {
  const port = createFakePort(STARTER_PRESETS[0].build());
  const call = toolCaller(port);
  const revision = (await call('get_template')).data.revision as string;

  return { port, call, revision };
}

describe('set_theme', () => {
  it('sets a built-in theme as one undo step, and null removes it', async () => {
    const { port, call, revision } = await setup();
    const before = port.getState();
    const result = await call('set_theme', { expectedRevision: revision, theme: 'midnight' });

    expect(result.isError).toBeUndefined();
    expect(buildDescriptor(port.getState()).global?.theme).toBe('midnight');
    expect(port.commits).toHaveLength(1);

    const cleared = await call('set_theme', { expectedRevision: result.data.revision, theme: null });

    expect(cleared.isError).toBeUndefined();
    expect(buildDescriptor(port.getState()).global?.theme).toBeUndefined();
    port.undo();
    port.undo();
    expect(port.getState()).toBe(before);
  });

  it('names every built-in theme, and sets the newer ones too', async () => {
    const description = GLOBAL_TOOLS.find((tool) => tool.name === 'set_theme')?.description ?? '';

    for (const name of Object.keys(BUILTIN_THEMES)) expect(description).toContain(name);

    const { port, call, revision } = await setup();

    expect((await call('set_theme', { expectedRevision: revision, theme: 'sunset' })).isError).toBeUndefined();
    expect(buildDescriptor(port.getState()).global?.theme).toBe('sunset');
  });

  it('refuses a stale revision and an invalid theme without committing', async () => {
    const { port, call, revision } = await setup();

    expect((await call('set_theme', { expectedRevision: 'stale', theme: 'neon' })).data.code).toBe('revision_conflict');
    expect((await call('set_theme', { expectedRevision: revision, theme: { colors: { accent: 42 } } })).data.code).toBe(
      'invalid_template'
    );
    expect(port.commits).toHaveLength(0);
  });
});

describe('set_format', () => {
  it('sets the orientation and the delivery platform', async () => {
    const { port, call, revision } = await setup();
    const result = await call('set_format', {
      expectedRevision: revision,
      orientation: 'portrait',
      platform: 'tiktok',
    });

    expect(result.isError).toBeUndefined();
    expect(port.getState().orientation).toBe('portrait');
    expect(buildDescriptor(port.getState()).global).toMatchObject({ orientation: 'portrait', platform: 'tiktok' });

    await call('set_format', { expectedRevision: result.data.revision, platform: null });
    expect(buildDescriptor(port.getState()).global?.platform).toBeUndefined();
  });

  it('takes the added formats and an export resolution', async () => {
    const { port, call, revision } = await setup();
    const result = await call('set_format', { expectedRevision: revision, orientation: 'feed', resolution: '1080p' });

    expect(result.isError).toBeUndefined();
    expect(port.getState()).toMatchObject({ orientation: 'portrait', format: 'feed', resolution: '1080p' });
    expect(buildDescriptor(port.getState()).global).toMatchObject({ orientation: 'feed', resolution: '1080p' });

    await call('set_format', { expectedRevision: result.data.revision, orientation: 'cinema' });
    expect(port.getState()).toMatchObject({ orientation: 'landscape', format: 'cinema' });
  });

  it('takes a custom aspect "W:H", frames it by the nearest base and lets a named format replace it', async () => {
    const { port, call, revision } = await setup();
    const result = await call('set_format', { expectedRevision: revision, aspect: '3:1' });

    expect(result.isError).toBeUndefined();
    expect(port.getState()).toMatchObject({ aspect: '3:1', orientation: 'landscape' });
    expect(buildDescriptor(port.getState()).global?.aspect).toBe('3:1');
    // The engine authors in global.orientation first: it must not sit beside the aspect.
    expect(buildDescriptor(port.getState()).global?.orientation).toBeUndefined();

    const tall = await call('set_format', { expectedRevision: result.data.revision, aspect: '2:5' });

    expect(port.getState()).toMatchObject({ aspect: '2:5', orientation: 'portrait' });

    await call('set_format', { expectedRevision: tall.data.revision, orientation: 'square' });
    expect(buildDescriptor(port.getState()).global?.aspect).toBeUndefined();
    expect(buildDescriptor(port.getState()).global?.orientation).toBe('square');
  });

  it('says so when a new ratio re-authors an imported template, and only then', async () => {
    const port = createFakePort({ ...STARTER_PRESETS[0].build(), aspect: '3:1', authoredBase: 'landscape' });
    const call = toolCaller(port);
    const revision = (await call('get_template')).data.revision as string;

    const kept = await call('set_format', { expectedRevision: revision, resolution: '1080p' });

    expect(kept.data.warnings).toBeUndefined();

    const changed = await call('set_format', { expectedRevision: kept.data.revision, aspect: '5:4' });
    const warnings = changed.data.warnings as Array<{ code: string; message: string }>;

    expect(warnings.map((warning) => warning.code)).toContain('authored_frame_changed');
    expect(warnings[0].message).toContain('landscape');
    expect(port.getState().authoredBase).toBeUndefined();
    expect(JSON.stringify(changed.content)).toContain('laid out again');
  });

  it('does not warn when the new frame is the authored one', async () => {
    const port = createFakePort({ ...STARTER_PRESETS[0].build(), aspect: '3:1', authoredBase: 'landscape' });
    const call = toolCaller(port);
    const revision = (await call('get_template')).data.revision as string;
    const same = await call('set_format', { expectedRevision: revision, orientation: 'landscape' });

    expect(same.isError).toBeUndefined();
    expect(same.data.warnings).toBeUndefined();

    const again = createFakePort({ ...STARTER_PRESETS[0].build(), aspect: '3:1', authoredBase: 'landscape' });
    const sixteenNine = await toolCaller(again)('set_format', {
      expectedRevision: (await toolCaller(again)('get_template')).data.revision as string,
      aspect: '16:9',
    });

    expect(sixteenNine.data.warnings).toBeUndefined();
  });

  it('refuses a custom aspect the engine would, with its code', async () => {
    const { call, revision } = await setup();
    const range = await call('set_format', { expectedRevision: revision, aspect: '9:1' });
    const shape = await call('set_format', { expectedRevision: revision, aspect: '16/9' });

    expect(range.data.code).toBe('invalid_input');
    expect(range.data.message).toContain('aspect_out_of_range');
    expect(shape.data.message).toContain('aspect_invalid');
  });

  it('clears a custom aspect with null, and refuses an orientation and an aspect together', async () => {
    const { port, call, revision } = await setup();
    const both = await call('set_format', { expectedRevision: revision, orientation: 'feed', aspect: '3:1' });
    const set = await call('set_format', { expectedRevision: revision, aspect: '3:1' });

    expect(both.data.code).toBe('invalid_input');
    await call('set_format', { expectedRevision: set.data.revision, aspect: null });
    expect(port.getState().aspect).toBeUndefined();
    expect(buildDescriptor(port.getState()).global).toMatchObject({ orientation: 'landscape' });
  });

  it('refuses 4k, which the browser cannot render', async () => {
    const { call, revision } = await setup();

    expect((await call('set_format', { expectedRevision: revision, resolution: '4k' })).data.code).toBe(
      'invalid_input'
    );
  });

  it('needs at least one setting and a known platform', async () => {
    const { call, revision } = await setup();

    expect((await call('set_format', { expectedRevision: revision })).data.code).toBe('invalid_input');
    expect((await call('set_format', { expectedRevision: revision, platform: 'myspace' })).data.code).toBe(
      'invalid_input'
    );
  });
});

describe('set_music', () => {
  it('adds library tracks, volumes and ducking as one step, with the music scene highlighted', async () => {
    const { port, call, revision } = await setup();
    const result = await call('set_music', {
      expectedRevision: revision,
      tracks: ['lofi-cafe', 'point-being'],
      musicVolume: 0.3,
      ducking: true,
    });

    expect(result.isError).toBeUndefined();
    const global = buildDescriptor(port.getState()).global;

    expect(global).toMatchObject({ musicEnabled: true, allowedMusic: ['lofi-cafe', 'point-being'] });
    expect(global?.audio).toMatchObject({ musicVolume: 0.3 });
    expect(global?.audio?.ducking).toBeTruthy();
    expect(port.getState().sections.some((section) => section.kind === 'music')).toBe(true);
    expect(port.commits).toHaveLength(1);
    expect(port.commits[0].changed.length).toBeGreaterThan(0);
  });

  it('refuses unknown track ids with the valid ones, and an empty call', async () => {
    const { port, call, revision } = await setup();
    const unknown = await call('set_music', { expectedRevision: revision, tracks: ['not-a-track'] });

    expect(unknown.data.code).toBe('not_found');
    expect(String(unknown.data.hint)).toContain('lofi-cafe');
    expect((await call('set_music', { expectedRevision: revision })).data.code).toBe('invalid_input');
    expect(port.commits).toHaveLength(0);
  });

  it('asks first when the user wants every edit confirmed; a decline changes nothing', async () => {
    const { port, call, revision } = await setup();
    port.ask = true;
    port.answers = [false];

    expect((await call('set_music', { expectedRevision: revision, musicVolume: 0.2 })).data.code).toBe('user_declined');
    expect(port.confirms[0]).toMatchObject({ tool: 'set_music', kind: 'edit' });
    expect(port.commits).toHaveLength(0);
  });
});
