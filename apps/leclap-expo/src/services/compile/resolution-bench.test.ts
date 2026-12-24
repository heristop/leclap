import { TemplateDescriptorSchema } from 'ffmpeg-video-composer/src/schemas/template.schemas.ts';
import {
  BENCH_MAX_REALTIME_FACTOR,
  BENCH_SECONDS,
  benchDescriptor,
  benchMatrix,
  benchVerdict,
  buildBenchReport,
  classifyBenchError,
  formatH264Level,
  parseBenchProbe,
  primaryEncoder,
  serializeBenchReport,
  type BenchCaseResult,
  type BenchReport,
} from './resolution-bench';

declare const jest: { mock(moduleName: string, factory: () => unknown): void; fn(): unknown };

// The smoke template pulls in the compile service and the native module: the bench only reads its sections.
jest.mock('./compileOnDevice', () => ({ compileOnDevice: jest.fn() }));
jest.mock('@/modules/leclap-ffmpeg', () => ({ probe: jest.fn() }));

describe('benchMatrix', () => {
  it('covers each Android encoder at 1080p and 2160p in both orientations', () => {
    const cases = benchMatrix('android');

    expect(cases.map((c) => c.id)).toEqual([
      'openh264-1080p-landscape',
      'openh264-1080p-portrait',
      'openh264-2160p-landscape',
      'openh264-2160p-portrait',
      'mpeg4-1080p-landscape',
      'mpeg4-1080p-portrait',
      'mpeg4-2160p-landscape',
      'mpeg4-2160p-portrait',
    ]);
  });

  it('swaps openh264, which iOS does not ship, for the VideoToolbox encoder it really uses', () => {
    expect(new Set(benchMatrix('ios').map((c) => c.encoder))).toEqual(new Set(['videotoolbox', 'mpeg4']));
  });

  it('names the exact frame each case must produce', () => {
    const frames = Object.fromEntries(benchMatrix('android').map((c) => [c.id, [c.width, c.height]]));

    expect(frames['openh264-1080p-landscape']).toEqual([1920, 1080]);
    expect(frames['openh264-1080p-portrait']).toEqual([1080, 1920]);
    expect(frames['mpeg4-2160p-landscape']).toEqual([3840, 2160]);
    expect(frames['mpeg4-2160p-portrait']).toEqual([2160, 3840]);
  });

  it('maps each encoder to the codec name the engine takes', () => {
    const codecs = Object.fromEntries(benchMatrix('android').map((c) => [c.encoder, c.codec]));

    expect(codecs).toEqual({ openh264: 'libopenh264', mpeg4: 'mpeg4' });
    expect(benchMatrix('ios').find((c) => c.encoder === 'videotoolbox')?.codec).toBe('h264_videotoolbox');
  });

  it('keeps the production encoder first', () => {
    expect(primaryEncoder('android')).toBe('openh264');
    expect(primaryEncoder('ios')).toBe('videotoolbox');
    expect(benchMatrix('ios')[0].encoder).toBe('videotoolbox');
  });
});

describe('benchDescriptor', () => {
  const cases = benchMatrix('android');

  it.each(cases)('is a valid template for $id', (c) => {
    expect(() => TemplateDescriptorSchema.parse(benchDescriptor(c))).not.toThrow();
  });

  it('asks for the case resolution and orientation, with 2160p written as the schema names it', () => {
    const find = (id: string) => benchDescriptor(cases.find((c) => c.id === id)!);

    expect(find('openh264-1080p-portrait').global).toMatchObject({ resolution: '1080p', orientation: 'portrait' });
    expect(find('mpeg4-2160p-landscape').global).toMatchObject({ resolution: '4k', orientation: 'landscape' });
  });

  it('lasts about five seconds and has no music, so the frame is the only variable', () => {
    const descriptor = benchDescriptor(cases[0]);
    const total = descriptor.sections.reduce((sum, s) => sum + s.options.duration, 0);

    expect(total).toBe(BENCH_SECONDS);
    expect(JSON.stringify(descriptor)).not.toContain('music');
  });
});

describe('formatH264Level', () => {
  it.each([
    [51, '5.1'],
    [40, '4.0'],
    [52, '5.2'],
    [31, '3.1'],
  ])('writes %s as %s', (value, label) => expect(formatH264Level(value)).toBe(label));

  it.each([0, -1, Number.NaN, undefined])('has no label for %s', (value) => expect(formatH264Level(value)).toBeNull());
});

describe('parseBenchProbe', () => {
  const output = JSON.stringify({
    streams: [
      {
        codec_type: 'video',
        codec_name: 'h264',
        profile: 'Constrained Baseline',
        level: 51,
        width: 3840,
        height: 2160,
        pix_fmt: 'yuv420p',
        bit_rate: '4000000',
        r_frame_rate: '30/1',
        duration: '5.033',
      },
      { codec_type: 'audio', codec_name: 'aac' },
    ],
    format: { duration: '5.04', size: '2500000' },
  });

  it('reads the codec, profile, level, frame size, bit rate, frame rate and duration', () => {
    expect(parseBenchProbe(output)).toEqual({
      codec: 'h264',
      profile: 'Constrained Baseline',
      level: '5.1',
      width: 3840,
      height: 2160,
      pixFmt: 'yuv420p',
      bitRate: 4000000,
      fps: 30,
      durationSeconds: 5.033,
    });
  });

  it('keeps nulls for what ffprobe does not report, as mpeg4 has no level', () => {
    const probe = parseBenchProbe(JSON.stringify({ streams: [{ codec_type: 'video', codec_name: 'mpeg4' }] }));

    expect(probe).toMatchObject({ codec: 'mpeg4', level: null, bitRate: null, fps: null, width: null });
  });

  it('falls back to the container duration', () => {
    const probe = parseBenchProbe(JSON.stringify({ streams: [{ codec_type: 'video' }], format: { duration: '4.9' } }));

    expect(probe?.durationSeconds).toBe(4.9);
  });

  it.each(['', 'not json', '{}', JSON.stringify({ streams: [{ codec_type: 'audio' }] })])(
    'is null when there is no video stream (%s)',
    (text) => expect(parseBenchProbe(text)).toBeNull()
  );
});

describe('classifyBenchError', () => {
  it.each([
    ['rc=-22\n[libopenh264 @ 0x1] Unsupported level 5.1 for frame size', 'level_or_size_limit'],
    ['Picture size 3840x2160 is invalid, maximum supported 1920x1088', 'level_or_size_limit'],
    ['[libopenh264] Resolution too large', 'level_or_size_limit'],
    ['Cannot allocate memory', 'out_of_memory'],
    ['rc=-12 ENOMEM', 'out_of_memory'],
    ['Unknown encoder libopenh264', 'encoder_unavailable'],
    ['Encoder (codec h264_videotoolbox) not found', 'encoder_unavailable'],
    ['Compilation cancelled.', 'cancelled'],
    ['rc=1 something else broke', 'other'],
  ])('reads "%s" as %s', (message, kind) => expect(classifyBenchError(message)).toBe(kind));
});

const MPEG4_RESULT_DEFAULTS = { error: undefined, errorKind: undefined };

function result(partial: Partial<BenchCaseResult> & Pick<BenchCaseResult, 'id'>): BenchCaseResult {
  const matrix = benchMatrix('android').find((c) => c.id === partial.id)!;

  return {
    ...MPEG4_RESULT_DEFAULTS,
    encoder: matrix.encoder,
    resolution: matrix.resolution,
    orientation: matrix.orientation,
    expectedWidth: matrix.width,
    expectedHeight: matrix.height,
    outcome: 'ok',
    renderMs: 8000,
    outputBytes: 2_000_000,
    probe: {
      codec: matrix.encoder === 'mpeg4' ? 'mpeg4' : 'h264',
      profile: null,
      level: null,
      width: matrix.width,
      height: matrix.height,
      pixFmt: 'yuv420p',
      bitRate: null,
      fps: 30,
      durationSeconds: 5,
    },
    dimensionsMatch: true,
    memory: {
      source: 'proc-status',
      rssBeforeKb: 300_000,
      peakRssKb: 900_000,
      rssAfterKb: 320_000,
      processPeakKb: 950_000,
    },
    ...partial,
  };
}

function allOk(): BenchCaseResult[] {
  return benchMatrix('android').map((c) => result({ id: c.id }));
}

function report(cases: BenchCaseResult[]): BenchReport {
  return buildBenchReport({
    startedAt: '2026-12-01T10:00:00.000Z',
    finishedAt: '2026-12-01T10:05:00.000Z',
    device: { platform: 'android', osVersion: '14', model: 'Pixel 3a', label: 'low-end' },
    engine: { ffmpegVersion: 'n8.0' },
    cases,
  });
}

describe('benchVerdict', () => {
  it('calls a device capable when the production encoder renders both 2160p frames in time', () => {
    const verdict = benchVerdict(report(allOk()));

    expect(verdict.device).toBe('capable');
    expect(verdict.reasons).toEqual([]);
  });

  it('reads the time budget as a multiple of the clip length', () => {
    const budget = BENCH_SECONDS * 1000 * BENCH_MAX_REALTIME_FACTOR;
    const slow = allOk().map((c) => (c.id === 'openh264-2160p-landscape' ? { ...c, renderMs: budget + 1 } : c));
    const edge = allOk().map((c) => (c.id === 'openh264-2160p-landscape' ? { ...c, renderMs: budget } : c));

    expect(benchVerdict(report(slow)).device).toBe('refuse');
    expect(benchVerdict(report(slow)).reasons[0]).toMatch(/too slow/i);
    expect(benchVerdict(report(edge)).device).toBe('capable');
  });

  it('refuses when a 2160p render fails, and says whether mpeg4 still worked', () => {
    const cases = allOk().map((c) =>
      c.id === 'openh264-2160p-portrait'
        ? {
            ...c,
            outcome: 'error' as const,
            error: 'Unsupported level',
            errorKind: 'level_or_size_limit' as const,
            probe: null,
            dimensionsMatch: null,
          }
        : c
    );
    const verdict = benchVerdict(report(cases));

    expect(verdict.device).toBe('refuse');
    expect(verdict.reasons.join(' ')).toContain('openh264-2160p-portrait');
    expect(verdict.mpeg4Renders2160p).toBe(true);
  });

  it('refuses when the app died during a 2160p render', () => {
    const cases = allOk().map((c) => (c.id === 'openh264-2160p-landscape' ? { ...c, outcome: 'crashed' as const } : c));

    expect(benchVerdict(report(cases)).device).toBe('refuse');
    expect(benchVerdict(report(cases)).reasons.join(' ')).toMatch(/crash|killed/i);
  });

  it('refuses a 2160p output that is not the frame asked for', () => {
    const cases = allOk().map((c) => (c.id === 'openh264-2160p-landscape' ? { ...c, dimensionsMatch: false } : c));

    expect(benchVerdict(report(cases)).device).toBe('refuse');
  });

  it('is inconclusive when the 1080p baseline did not render, since the bench itself is then broken', () => {
    const cases = allOk().map((c) => (c.id === 'openh264-1080p-landscape' ? { ...c, outcome: 'error' as const } : c));

    expect(benchVerdict(report(cases)).device).toBe('inconclusive');
  });

  it('is inconclusive while the production encoder has missing cases', () => {
    const cases = allOk().filter((c) => c.id !== 'openh264-2160p-portrait');

    expect(benchVerdict(report(cases)).device).toBe('inconclusive');
  });
});

describe('serializeBenchReport', () => {
  it('round-trips through JSON with the device, engine, every case and the verdict', () => {
    const original = report(allOk());
    const parsed = JSON.parse(serializeBenchReport(original)) as BenchReport;

    expect(parsed).toEqual(original);
    expect(parsed.device).toEqual({ platform: 'android', osVersion: '14', model: 'Pixel 3a', label: 'low-end' });
    expect(parsed.engine.ffmpegVersion).toBe('n8.0');
    expect(parsed.cases).toHaveLength(8);
    expect(parsed.verdict.device).toBe('capable');
    expect(parsed.schema).toBe(1);
  });

  it('is indented, so it reads when shared as text', () => {
    expect(serializeBenchReport(report(allOk()))).toContain('\n  "cases": [');
  });
});
