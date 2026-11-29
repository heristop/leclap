import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { compile } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import type { RenderManifest } from '@/core/determinism/manifest';
import type { QcFinding, QcReport } from '@/core/qc/types';
import { testBuildDir } from './fixtures/build-dir';
import { compareFrames, frameCount } from './fixtures/pixel-compare';

// Output QC and the audio fixes on renders with real sound, from media synthesized on the fly (the kit's
// clips and music are LFS objects that a checkout may not have): a phone-style clip whose audio stops
// before its video, a music bed, and a hot tone through the loudnorm true-peak guard.

const buildDir = testBuildDir('render-qc-media');
const assetsDir = path.join(buildDir, 'media');
const clip = path.join(assetsDir, 'short-audio.mp4');

function ffmpeg(args: string[]): void {
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args]);
}

beforeAll(() => {
  fs.mkdirSync(path.join(assetsDir, 'musics'), { recursive: true });
  // 3 s of video, 2.6 s of audio: `-shortest` used to end the segment with the audio.
  const video = ['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=3'];
  const audio = ['-f', 'lavfi', '-i', 'sine=f=330:d=2.6:sample_rate=44100'];
  ffmpeg([...video, ...audio, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip]);
  // Percussive white-noise bursts: loudnorm's single pass holds -1.5 dBTP on the PCM, but the AAC encode
  // of such transients lands well above it.
  const bursts = "anoisesrc=d=8:c=white:a=0.9:seed=1:r=44100,volume='exp(-30*mod(t,0.25))':eval=frame";
  const mp3 = ['-ac', '2', '-c:a', 'libmp3lame', '-b:a', '192k', path.join(assetsDir, 'musics', 'hot.mp3')];
  ffmpeg(['-f', 'lavfi', '-i', bursts, ...mp3]);
});

const config = {
  buildDir,
  assetsDir,
  currentLocale: 'en',
  audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
  videoConfig: { orientation: 'landscape', scale: '640:360' },
  qc: { content: true },
} as unknown as ProjectConfig;

async function render(
  descriptor: TemplateDescriptor,
  extra: Partial<ProjectConfig> = {}
): Promise<{ qc: QcReport; manifest: RenderManifest }> {
  const captured: { qc?: QcReport; manifest?: RenderManifest; error?: Error } = {};
  const output = await compile({ ...config, ...extra }, descriptor, {
    onQc: (report) => (captured.qc = report),
    onManifest: (manifest) => (captured.manifest = manifest),
    onError: (error) => (captured.error = error),
  });

  expect(captured.error).toBeUndefined();
  expect(output).not.toBeNull();

  return { qc: captured.qc as QcReport, manifest: captured.manifest as RenderManifest };
}

function check(report: QcReport, name: string): QcFinding | undefined {
  return report.findings.find((finding) => finding.check === name);
}

describe('render QC with sound', () => {
  it('keeps every video frame of a clip whose audio ends first', async () => {
    const { qc } = await render(
      {
        meta: { name: 'short-audio' },
        global: { musicEnabled: false },
        sections: [{ type: 'project_video', name: 'clip', options: { duration: 3 } }],
      } as unknown as TemplateDescriptor,
      { userVideoPaths: { clip } }
    );

    expect(check(qc, 'duration')).toMatchObject({ status: 'pass', expected: 3 });
    expect(check(qc, 'frame_count')).toMatchObject({ status: 'pass', value: 90, expected: 90 });
    expect(check(qc, 'av_drift')?.status).toBe('pass');
    expect(check(qc, 'audio_present')).toMatchObject({ status: 'pass', expected: 'present' });
    expect(qc.verified).toBe(true);
  }, 240000);

  it('mixes music to the exact video length and holds the loudnorm true-peak ceiling', async () => {
    const { qc, manifest } = await render({
      meta: { name: 'music-mix' },
      global: { musicEnabled: true, music: { name: 'hot' }, audio: { normalize: 'loudnorm' } },
      sections: [
        { type: 'color_background', name: 'one', options: { backgroundColor: '#204060', duration: 2 } },
        { type: 'color_background', name: 'two', options: { backgroundColor: '#406020', duration: 2 } },
      ],
    } as unknown as TemplateDescriptor);

    expect(check(qc, 'duration')?.status).toBe('pass');
    expect(check(qc, 'frame_count')?.status).toBe('pass');
    expect(check(qc, 'av_drift')?.status).toBe('pass');
    expect(check(qc, 'silence')?.status).toBe('pass');
    // The first pass overshoots after AAC, so the guard re-ran the mix with lower ceilings (at most twice)
    // and recorded every pass. How far the peak drops per pass depends on the encoder, so only the
    // guard's own behaviour is asserted.
    const loudness = manifest.loudness;
    const attempts = loudness?.attempts ?? [];
    const ceilings = attempts.map((attempt) => attempt.ceiling);

    expect(loudness).toMatchObject({ filter: 'loudnorm', target: -1.5, retries: attempts.length - 1 });
    expect(attempts[0]).toMatchObject({ ceiling: -1.5 });
    expect(attempts[0].measured).toBeGreaterThan(-1.4);
    expect(attempts.length).toBeGreaterThan(1);
    expect(attempts.length).toBeLessThanOrEqual(3);
    expect(ceilings).toEqual([...ceilings].sort((a, b) => b - a));
    expect(new Set(ceilings).size).toBe(ceilings.length);
    expect(loudness?.ceiling).toBe(ceilings.at(-1));
    // QC reports the peak the guard ended on, against the requested ceiling (a format finding).
    const settled = (loudness?.measured ?? 0) <= -1.4;
    expect(check(qc, 'true_peak')).toMatchObject({ status: settled ? 'pass' : 'warn', kind: 'format' });
    expect(qc.verified).toBe(settled);
  }, 240000);

  // Each segment's AAC audio decodes up to one frame past its last picture; joined end to end, the
  // excess used to add up section after section while xfade placed the picture by the video lengths.
  it('the audio of a three-section assembly ends with its picture', async () => {
    const section = (name: string, backgroundColor: string, duration: number) => ({
      type: 'color_background',
      name,
      options: { backgroundColor, duration },
    });
    const { qc: report } = await render(
      {
        meta: { name: 'three-fades' },
        global: { musicEnabled: false, transition: { type: 'fade', duration: 0.5 } },
        sections: [section('one', '#204060', 4), section('two', '#406020', 8.4), section('three', '#602040', 3.4)],
      } as unknown as TemplateDescriptor,
      { videoConfig: { orientation: 'landscape', scale: '640:360', fps: 30 }, qc: true }
    );
    const drift = report.findings.find((finding) => finding.check === 'av_drift');

    expect(drift?.status).toBe('pass');
    expect(Math.abs(Number(drift?.value))).toBeLessThan(0.03);
  }, 240000);

  const coverSection = (name: string, backgroundColor: string, duration: number) => ({
    type: 'color_background',
    name,
    options: { backgroundColor, duration },
  });
  const coverSections = [
    coverSection('one', '#204060', 4),
    coverSection('two', '#406020', 4),
    coverSection('three', '#602040', 2),
  ];
  const buildCover = async (
    name: string,
    fps: number,
    global: Record<string, unknown>,
    sections: object[] = coverSections
  ) => {
    const dir = path.join(buildDir, name);
    const descriptor = { meta: { name }, global: { musicEnabled: false, ...global }, sections };
    const captured: { qc?: QcReport } = {};
    const video = await compile(
      {
        ...config,
        videoConfig: { orientation: 'landscape', scale: '640:360', fps },
        qc: true,
        buildDir: dir,
        userVideoPaths: { clip },
      },
      descriptor as unknown as TemplateDescriptor,
      { onQc: (report) => (captured.qc = report) }
    );

    return { video: video as string, qc: captured.qc as QcReport };
  };
  const fade = { transition: { type: 'fade', duration: 0.5 } };

  it.each([15, 24, 30, 60])(
    'the cover changes frame 0 only at %i fps: same frame count, audio still ends with the picture',
    async (fps) => {
      const plain = await buildCover(`cover-plain-${fps}`, fps, fade);
      const covered = await buildCover(`cover-on-${fps}`, fps, { ...fade, cover: { at: 3 } });
      const last = 3 * fps;

      expect(frameCount(covered.video)).toBe(frameCount(plain.video));
      expect(
        compareFrames(covered.video, covered.video, { frames: [0], framesB: [last], minPsnr: 35 }).failing
      ).toEqual([]);
      expect(compareFrames(plain.video, covered.video, { frames: [1, 5 * fps, 8 * fps], minPsnr: 35 }).failing).toEqual(
        []
      );
      expect(Math.abs(Number(check(covered.qc, 'av_drift')?.value))).toBeLessThanOrEqual(0.01);
    },
    240000
  );

  it('an all-cut template with a cover still opens on the cover frame', async () => {
    const moving = [
      { type: 'project_video', name: 'clip', options: { duration: 3 } },
      coverSection('two', '#406020', 3),
    ];
    const cuts = { transition: { type: 'cut', duration: 0.5 } };
    const plain = await buildCover('cover-cut-plain', 30, cuts, moving);
    const covered = await buildCover('cover-cut-on', 30, { ...cuts, cover: { at: 2 } }, moving);

    expect(frameCount(covered.video)).toBe(frameCount(plain.video));
    expect(compareFrames(covered.video, covered.video, { frames: [0], framesB: [60], minPsnr: 35 }).failing).toEqual(
      []
    );
    expect(compareFrames(plain.video, covered.video, { frames: [0], minPsnr: 35 }).failing).not.toEqual([]);
  }, 240000);

  it('a cover time before the start is clamped to the first frame', async () => {
    const plain = await buildCover('cover-neg-plain', 30, fade);
    const covered = await buildCover('cover-neg-on', 30, { ...fade, cover: { at: 'one.end-9' } });

    expect(frameCount(covered.video)).toBe(frameCount(plain.video));
    expect(compareFrames(plain.video, covered.video, { frames: [0, 60], minPsnr: 35 }).failing).toEqual([]);
  }, 240000);
});
