import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { compile } from '@/index';
import { assertSteadyClip, jumpMeter, type ClockStream, type PacketTaker } from '@/core/footage/clock-jumps';
import { packetReader, readProbedPackets } from '@/core/footage/packet-times';
import { resolveTrimSilence } from '@/core/footage/keep-ranges';
import type { ProjectConfig, SectionOptions, TemplateDescriptor } from '@/core/types';
import FFmpegDeviceAdapter from '@/platform/ffmpeg/FFmpegDeviceAdapter';
import { createFootageAnalyzer } from '@/services/footage-analysis-node';
import { planTakeTrim } from '@/services/transcribe-node/plan-take-trim-node';
import { testBuildDir } from './fixtures/build-dir';

// A few kilobytes whose timestamps jump hours ahead: filling the hole takes gigabytes for the sound, hours of repeated
// frames for the picture. Such a clip is refused before anything is decoded or encoded.

const dir = testBuildDir('clock-jumps');
const HOURS = 5 * 3600;
const REFUSED = /(sound jumps ahead by|picture stands still for) 5 h/;

const jumps = {
  sound: ['-bsf:a', `setts=ts='TS+if(gt(TS*TB,2),${HOURS}/TB,0)'`],
  picture: ['-bsf:v', `setts=ts='TS+if(gt(TS*TB,2),${HOURS}/TB,0)'`],
  'late picture': ['-bsf:v', `setts=ts='TS+${HOURS}/TB'`],
};

const clips = ['mkv', 'mp4'].flatMap((type) =>
  Object.entries(jumps).map(([what, jump]) => ({
    name: `${what}, ${type}`,
    jump,
    file: path.join(dir, `${what.replace(' ', '-')}.${type}`),
  }))
);

function write(file: string, args: string[] = []): string {
  const inputs = ['-f', 'lavfi', '-i', 'testsrc=s=320x180:r=30:d=4', '-f', 'lavfi', '-i', 'sine=r=48000:d=4'];
  const codecs = ['-c:v', 'libx264', '-bf', '0', '-pix_fmt', 'yuv420p', '-c:a', 'aac'];

  execFileSync('ffmpeg', ['-v', 'error', '-y', ...inputs, ...codecs, ...args, file]);

  return file;
}

async function render(options: SectionOptions, clip: { user?: string; url?: string }): Promise<string | null> {
  let failure: Error | undefined;
  const config = {
    buildDir: dir,
    assetsDir: dir,
    currentLocale: 'en',
    ...(clip.user && { userVideoPaths: { take: clip.user } }),
    videoConfig: { orientation: 'landscape', scale: '320:180', fps: 30 },
    skipValidation: true,
  };
  const section = clip.url
    ? { type: 'video', name: 'take', options: { ...options, duration: 2, videoUrl: '{{ clip }}' } }
    : { type: 'project_video', name: 'take', options };

  const output = await compile(
    config as unknown as ProjectConfig,
    {
      meta: { name: 'jump' },
      global: { musicEnabled: false, ...(clip.url && { variables: { clip: clip.url } }) },
      sections: [section],
    } as unknown as TemplateDescriptor,
    {
      onError: (error) => {
        failure = error;
      },
    }
  );

  if (failure) throw failure;

  return output;
}

beforeAll(() => {
  fs.mkdirSync(dir, { recursive: true });

  for (const { file, jump } of clips) write(file, jump);
});

describe('a small clip whose clock jumps hours ahead', () => {
  const keep: SectionOptions = {
    keep: [
      [0, 1],
      [1.5, 3],
    ],
  };

  it.each(clips)('is refused at once: $name', async ({ file }) => {
    const clip = { url: file };

    expect(fs.statSync(file).size).toBeLessThan(200_000);

    const started = Date.now();

    await expect(render({ trimSilence: true }, clip)).rejects.toThrow(REFUSED);
    await expect(render(keep, clip)).rejects.toThrow(REFUSED);
    // What `leclap transcribe --autotrim` runs first.
    await expect(planTakeTrim(file, { crossfade: true })).rejects.toThrow(REFUSED);
    expect(Date.now() - started).toBeLessThan(20_000);
  });

  it("is refused when it is the user's own", async () => {
    const own = clips.find(({ name }) => name === 'picture, mp4')?.file;

    await expect(render(keep, { user: own })).rejects.toThrow(REFUSED);
  });

  it('is refused by the silence detection on its own', async () => {
    const silences = createFootageAnalyzer('ffmpeg').silences(clips[0].file, resolveTrimSilence(true));

    await expect(silences).rejects.toThrow('jumps too far ahead');
  });

  it('renders when it holds nothing longer than it says', async () => {
    await expect(render(keep, { user: write(path.join(dir, 'plain.mp4')) })).resolves.toBeTruthy();
  });
});

describe('the phone, which lists the packets with ffprobe', () => {
  function engine(output: string): FFmpegDeviceAdapter {
    return new FFmpegDeviceAdapter({ run: () => ({ code: 0, log: '' }), probe: () => ({ code: 0, output }) });
  }

  it('reads them from the start of the file, whatever else ffprobe prints', async () => {
    const packets: unknown[] = [];
    const output = [
      'ffprobe version 8.0',
      'packet|stream_index=1|pts_time=1.400000|duration_time=0.021',
      'packet|stream_index=0|pts_time=1.900000|duration_time=0.033',
      'packet|stream_index=0|pts_time=N/A|duration_time=0.033',
      'stream|index=0|codec_type=video',
      'stream|index=1|codec_type=audio|sample_rate=48000|channels=2',
    ].join('\n');

    await engine(output).packetTimes('take.mp4', (stream, at, end) => packets.push([stream, at, end]));

    expect(packets).toEqual([
      [{ kind: 'sound', bytesPerSecond: 384000 }, 0, 0.021],
      [{ kind: 'picture' }, 0.5, 0.533],
      [{ kind: 'picture' }, Number.NaN, Number.NaN],
    ]);
  });
});

describe('jumpMeter', () => {
  const picture: ClockStream = { kind: 'picture' };
  const sound: ClockStream = { kind: 'sound', bytesPerSecond: 48000 * 2 * 4 };

  function measured(stream: ClockStream, times: number[], last = 0.03): string | null {
    const meter = jumpMeter();

    for (const at of times) meter.add(stream, at, at + last);

    return meter.refusal();
  }

  it('lets a recording pause, a slide stay on screen, and frames come out of order', () => {
    expect(measured(sound, [0, 1, 601])).toBeNull();
    expect(measured(picture, [0, 1, 3000])).toBeNull();
    expect(measured(picture, [0, 0.1, 0.033, 0.066])).toBeNull();
  });

  it('refuses a longer jump, a late start and a last frame that never ends', () => {
    expect(measured(sound, [0, 1, 801])).toBe('its sound jumps ahead by 13 min, and at most 11 min can be filled');
    expect(measured(picture, [4000])).toContain('its picture stands still for 67 min');
    expect(measured(picture, [0, 1], 4000)).toContain('its picture stands still for 67 min');
  });

  it('allows less for a sound that weighs more', () => {
    expect(measured({ kind: 'sound', bytesPerSecond: 192000 * 8 * 4 }, [0, 60])).toContain('at most 43 s');
  });

  const every = (gap: number, hours: number) => Array.from({ length: (hours * 3600) / gap }, (_, i) => i * gap);

  it.each([
    [0.9, sound],
    [0.9, picture],
    [59, sound],
    [59, picture],
    [600, sound],
    [600, picture],
  ])('refuses days of jumps that each pass: one every %s s', (gap, stream) => {
    expect(measured(stream, every(gap, 48))).toMatch(/^it lasts (47|48) h.*, and at most 6 h can be cut$/);
  });

  it('lets a long slideshow or a slow screen recording pass, up to 6 hours', () => {
    expect(measured(picture, every(300, 5.9))).toBeNull();
    expect(measured(picture, every(1, 5.9))).toBeNull();
    expect(measured(sound, every(0.02, 5.9))).toBeNull();
  });
});

describe('packetReader', () => {
  it('reads what FFmpeg lists, however the lines are cut', () => {
    const packets: unknown[] = [];
    const reader = packetReader((stream, at, end) => packets.push([stream.kind, at, end]));

    reader('#tb 0: 1/30\n#media_type 0: video\n#tb 1: 1/480');
    reader(
      '00\n#media_type 1: audio\n#sample_rate 1: 48000\n#channel_layout_name 1: stereo\n0,  0,  3,  1, 10, 0xab\n1, 48'
    );
    reader('00, 48000, 1024, 10, 0xab\n');

    expect(packets).toEqual([
      ['picture', 0.1, 4 / 30],
      ['sound', 1, 1 + 1024 / 48000],
    ]);
  });
});

describe('a listing that says nothing', () => {
  const sound = '#tb 1: 1/48000\n#media_type 1: audio\n#sample_rate 1: 48000\n#channel_layout_name 1: stereo\n';
  const readers = {
    'FFmpeg, no packet': (take: PacketTaker) => packetReader(take)(sound),
    'FFmpeg, no time base': (take: PacketTaker) =>
      packetReader(take)('#media_type 0: video\n0, 0, 0, 1, 10, 0xab\n0, 99999999, 99999999, 1, 10, 0xab\n'),
    'FFmpeg, a time base of zero': (take: PacketTaker) =>
      packetReader(take)('#tb 0: 0/0\n#media_type 0: video\n0, 0, 0, 1, 10, 0xab\n'),
    'FFmpeg, no time on any packet': (take: PacketTaker) =>
      packetReader(take)(`${sound}1, -9223372036854775808, -9223372036854775808, 0, 10, 0xab\n`),
    'ffprobe, nothing': (take: PacketTaker) => readProbedPackets('', take),
    'ffprobe, no time on any packet': (take: PacketTaker) =>
      readProbedPackets(
        'packet|stream_index=0|pts_time=N/A|dts_time=N/A|duration_time=N/A\nstream|index=0|codec_type=video',
        take
      ),
    'ffprobe, no stream for the packets': (take: PacketTaker) =>
      readProbedPackets('packet|stream_index=0|pts_time=1.0|dts_time=1.0|duration_time=0.03', take),
  };

  it.each(Object.entries(readers))('is an error, not a steady clip: %s', async (_name, read) => {
    const lister = {
      packetTimes: (_file: string, take: PacketTaker) => {
        read(take);

        return Promise.resolve();
      },
    };

    await expect(assertSteadyClip(lister, 'take.mp4', 'take')).rejects.toThrow(/take: .*(no packet|cannot be read)/);
  });

  it('counts the time a packet is decoded at when it has no other', () => {
    const packets: unknown[] = [];

    packetReader((stream, at) => packets.push([stream.kind, at]))(
      `${sound}1, 48000, -9223372036854775808, 1024, 10, 0xab\n`
    );
    readProbedPackets(
      'packet|stream_index=0|pts_time=N/A|dts_time=0.0\npacket|stream_index=0|pts_time=N/A|dts_time=2.0\nstream|index=0|codec_type=video',
      (stream, at) => packets.push([stream.kind, at])
    );

    expect(packets).toEqual([
      ['sound', 1],
      ['picture', 0],
      ['picture', 2],
    ]);
  });
});
