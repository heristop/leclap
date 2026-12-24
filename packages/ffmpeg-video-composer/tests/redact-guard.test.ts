import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compile, container, loadConfig } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import type { RenderManifest } from '@/core/determinism/manifest';
import type AbstractFFmpeg from '@/platform/ffmpeg/AbstractFFmpeg';
import { DryRunFFmpeg } from './fixtures/dry-run-ffmpeg';
import { footageFilterArgs } from '@/editor/footage/footage-graph';
import { assertRedactedGraph } from '@/editor/utils/redact-guard';
import { testBuildDir } from './fixtures/build-dir';

// Privacy invariant: whenever options.redact is non-empty, the redact chain is in the command or the compile
// fails with redact_unavailable. It is never silently dropped, whatever else the section does with its source.

const buildDir = testBuildDir('redact-guard');
const footage = path.join(buildDir, 'fixtures', 'capture.mp4');
const here = path.dirname(fileURLToPath(import.meta.url));
const library = path.resolve(here, '../../leclap-creative-kit/src/library');
const still = 'backgrounds/cafe-table.jpg';
const REDACT = [{ x: 401, y: 201, w: 399, h: 240 }];
let realAdapter: AbstractFFmpeg;

const image = { name: 'card', type: 'image', url: still, options: { position: '10:10', scale: '120:60' } };

const SHAPES: Record<string, { section: Record<string, unknown>; options?: Record<string, unknown> }> = {
  plain: { section: {} },
  'fit off': { section: {}, options: { fit: 'off' } },
  letterbox: { section: {}, options: { fit: 'letterbox' } },
  blur: { section: {}, options: { fit: 'blur' } },
  'image input': { section: { inputs: [image] } },
  'image input, fit off': { section: { inputs: [image] }, options: { fit: 'off' } },
  chromaKey: { section: { chromaKey: { color: '#00ff00' } } },
  'unmuted clip': { section: {}, options: { muteSection: false } },
  'clip range': { section: {}, options: { clip: { from: 0.2, to: 1.2 } } },
  'one kept window': { section: {}, options: { keep: [[0, 0.6]] } },
  'two kept windows': {
    section: {},
    options: {
      keep: [
        [0, 0.4],
        [0.8, 1.2],
      ],
    },
  },
  'more kept windows than one split takes': {
    section: {},
    options: { keep: Array.from({ length: 12 }, (_, i) => [i * 0.15, i * 0.15 + 0.1]) },
  },
  'authored map on the raw clip (muted: 1:v)': {
    section: { maps: [{ inputs: ['1:v'], filters: [{ type: 'scale', value: '100:100' }], outputs: ['leak'] }] },
  },
  'authored map on the raw clip (unmuted: 0:v)': {
    section: { maps: [{ inputs: ['0:v'], filters: [{ type: 'scale', value: '100:100' }], outputs: ['leak'] }] },
    options: { muteSection: false },
  },
  'authored maps mixing @video and the raw index': {
    section: {
      inputs: [image],
      maps: [
        { inputs: ['@video'], filters: [{ type: 'scale', value: '100:100' }], outputs: ['one'] },
        { inputs: ['1:v'], filters: [{ type: 'scale', value: '100:100' }], outputs: ['two'] },
      ],
    },
  },
  cutaway: { section: { cutaways: [{ url: still, at: 0.2, duration: 0.3 }] } },
  'cutaway with keep': {
    section: { cutaways: [{ url: still, at: 0.2, duration: 0.3 }] },
    options: { keep: [[0, 0.9]] },
  },
  'cutaway with trimSilence': {
    section: { cutaways: [{ url: still, at: 0.2, duration: 0.3 }] },
    options: { trimSilence: { gaps: { minSilence: 0.6, margin: 0.15, threshold: -35 } } },
  },
  project_video: { section: { type: 'project_video' } },
  'project_video with input': { section: { type: 'project_video', inputs: [image] }, options: { fit: 'off' } },
};

beforeAll(async () => {
  fs.mkdirSync(path.dirname(footage), { recursive: true });
  fs.writeFileSync(footage, '');
  await loadConfig(path.resolve(buildDir, 'none.json')).catch(() => undefined);
  realAdapter = container.resolve<AbstractFFmpeg>('ffmpegAdapter');
  const probe = { duration: 2, videoCodec: 'h264', audioCodec: 'aac', sampleRate: 44100, width: 1280, height: 720 };
  container.registerInstance('ffmpegAdapter', new DryRunFFmpeg(probe));
});

afterAll(() => {
  container.registerInstance('ffmpegAdapter', realAdapter);
});

async function build(shape: { section: Record<string, unknown>; options?: Record<string, unknown> }) {
  const config = {
    buildDir,
    assetsDir: library,
    currentLocale: 'en',
    audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
    videoConfig: { orientation: 'landscape', scale: '640:360' },
    userVideoPaths: { shot: footage },
    skipValidation: true,
  } as unknown as ProjectConfig;
  const projectVideo = shape.section.type === 'project_video';
  const descriptor = {
    global: { orientation: 'landscape', musicEnabled: false, fps: 25 },
    sections: [
      {
        name: 'shot',
        type: 'video',
        ...shape.section,
        options: { duration: 1, ...(projectVideo ? {} : { videoUrl: footage }), redact: REDACT, ...shape.options },
      },
    ],
  } as unknown as TemplateDescriptor;
  let manifest: RenderManifest | undefined;
  let failure: Error | undefined;
  const output = await compile(config, descriptor, {
    onManifest: (m) => (manifest = m),
    onError: (e) => (failure = e),
  });

  return { output, failure, commands: manifest?.graph.commands.join('\n') ?? '' };
}

// Shapes that must render (redacted), and shapes that must refuse: a cutaway frames the clip before the redact
// could see capture pixels, and two legs cannot share one redacted pad.
const RENDERS = [
  'plain',
  'image input',
  'chromaKey',
  'authored map on the raw clip (muted: 1:v)',
  'one kept window',
  'two kept windows',
  'more kept windows than one split takes',
];
const REFUSED = [
  'cutaway',
  'cutaway with keep',
  'cutaway with trimSilence',
  'authored maps mixing @video and the raw index',
];

describe('options.redact is never silently dropped', () => {
  for (const [name, shape] of Object.entries(SHAPES)) {
    it(
      name,
      async () => {
        const { output, failure, commands } = await build(shape);

        if (RENDERS.includes(name)) expect(output, 'renders').not.toBeNull();

        if (REFUSED.includes(name)) expect(failure?.message ?? '', 'refused').toMatch(/\[redact_unavailable\]/);

        if (name.startsWith('cutaway')) expect(output, 'refused, no output').toBeNull();

        if (!output) {
          expect(failure?.message ?? '').toMatch(/\[redact_unavailable\]/);

          return;
        }

        expect(commands).toContain('flags=neighbor');
        // The raw clip stream feeds the redact chain only (the clip is input 1 when muted: anullsrc leads).
        const raw = shape.options?.muteSection === false || shape.section.type === 'project_video' ? '0:v' : '1:v';
        const command = commands.split('\n').find((line) => line.includes('rd_base')) ?? '';
        const graph = /-filter_complex "([^"]*)"/.exec(command)?.[1] ?? '';
        const statements = graph.split(';');
        // The colour normalisation pass renames the raw clip (`[N:v]setparams…[bt709.K]`): the alias is the raw clip too.
        const renames = statements.filter((statement) => statement.startsWith(`[${raw}]setparams=colorspace=unknown[`));
        const labels = [`[${raw}]`, ...renames.map((statement) => `[${/\[([^\]]+)\]$/.exec(statement)?.[1]}]`)];
        // Engine nodes of a footage edit (trim windows, tone-map) keep the pixels: they may read the raw clip.
        const timing = /\[(fk\d*v|f[gw]v\d+|ftm)\]$/;
        const readers = statements
          .filter((statement) => labels.some((label) => statement.startsWith(label)))
          .filter((statement) => !renames.includes(statement) && !timing.test(statement));

        for (const statement of readers) expect(statement, 'a reader of the raw clip').toMatch(/\[rd_base\]/);
      },
      60000
    );
  }
});

// The joins of a take cut on its pauses or hesitations: the sound crossfaded, the picture blended.
describe('a redaction on a take with soft joins', () => {
  const REDACTED = ['[0:v]split=2[rd_base][rd_src]', '[rd_src]crop=9:9[rd]', '[rd_base][rd]overlay[out]'];

  function graph(windows: number, filtersMapList = REDACTED): string {
    return footageFilterArgs({
      videoIn: 0,
      audioIn: '0:a',
      keep: Array.from({ length: windows }, (_, i): [number, number] => [i * 2, i * 2 + 1]),
      joinFade: 0.01,
      dissolve: Array.from({ length: windows - 1 }, () => 3),
      cutaways: [],
      scale: '640:360',
      frameFit: 'cover',
      audioFormat: { sampleRate: 44100, channelLayout: 'stereo' },
      audioChain: '',
      padAudio: false,
      filtersList: [],
      filtersMapList,
      mapsList: ['out'],
    });
  }

  it.each([2, 12])('is proved to cover every one of %i windows', (windows) => {
    expect(() => assertRedactedGraph(graph(windows), '0:v', 'shot')).not.toThrow();
  });

  it('is refused when another leg shows the edited clip', () => {
    const leaking = graph(12, [...REDACTED.slice(0, 2), '[0:v]null[raw]', '[raw][rd]overlay[out]']);

    expect(() => assertRedactedGraph(leaking, '0:v', 'shot')).toThrow('redact_unavailable');
  });

  it('is refused when a leg shows one window of the clip', () => {
    const [head, ...rest] = graph(12).split('[fwv3]trim');
    const leaking = `${head}[fwv3]hflip[leak];[fwv3]trim${rest.join('[fwv3]trim')}`;

    expect(rest).toHaveLength(1);
    expect(() => assertRedactedGraph(leaking, '0:v', 'shot')).toThrow('redact_unavailable');
  });
});
