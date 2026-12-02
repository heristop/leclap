import { describe, expect, it } from 'vitest';
import {
  buildColorMetadataArgs,
  buildColorMetadataFilter,
  buildVideoEncoderArgs,
  usesLgplEngine,
} from '@/core/encoding';
import type { ProjectConfig } from '@/core/types';

const config = (videoCodec: string): ProjectConfig =>
  ({ codecConfig: { videoCodec, audioCodec: 'aac' } }) as unknown as ProjectConfig;

describe('buildVideoEncoderArgs', () => {
  // OpenH264 only encodes Constrained Baseline. `-profile:v main`/`high` is rejected by the device's
  // static openh264 (Android), so the libopenh264 args must never carry a profile flag.
  it('encodes libopenh264 without a -profile flag (Constrained Baseline only)', () => {
    const args = buildVideoEncoderArgs(config('libopenh264'));

    expect(args).toBe('-c:v libopenh264 -b:v 4M');
    expect(args).not.toContain('-profile:v');
  });

  it('encodes mpeg4 with quality, no libx264 flags', () => {
    expect(buildVideoEncoderArgs(config('mpeg4'))).toBe('-c:v mpeg4 -q:v 4');
  });

  it('drops libx264-only flags for hardware encoders', () => {
    expect(buildVideoEncoderArgs(config('h264_videotoolbox'))).toBe('-c:v h264_videotoolbox -b:v 8M');
  });
});

describe('buildColorMetadataArgs', () => {
  // Re-encoded output must be tagged Rec.709 / limited-range so browsers decode it with the right
  // matrix — untagged H.264 from some sources is read as bt470bg/full-range and renders frozen or
  // mis-coloured in real Chrome (the malformed-tag decode bug). The filtergraph already converts to
  // yuv420p; these flags tag the colour metadata to match.
  it('tags Rec.709 limited-range colour metadata', () => {
    expect(buildColorMetadataArgs()).toBe('-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv');
  });
});

describe('buildColorMetadataFilter', () => {
  // The output flags above only set matrix + range; a malformed source's primaries/transfer leak
  // through. The setparams filter forces all four fields on the frames, encoder-agnostically, so the
  // segment overrides a bt470bg/full-range source to a clean Rec.709 tag that downstream passes inherit.
  it('forces all four colour fields to Rec.709 via setparams', () => {
    expect(buildColorMetadataFilter()).toBe(
      'setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709'
    );
  });
});

describe('usesLgplEngine', () => {
  it('is true for the on-device encoders', () => {
    for (const codec of ['libopenh264', 'mpeg4', 'h264_mediacodec', 'h264_videotoolbox']) {
      expect(usesLgplEngine(config(codec))).toBe(true);
    }
  });

  it('is false for the GPL software default', () => {
    expect(usesLgplEngine(config('h264'))).toBe(false);
  });
});

describe('quality tiers', () => {
  const software = (tier?: string) =>
    ({ codecConfig: { videoCodec: '' }, qualityTier: tier }) as unknown as ProjectConfig;

  it('standard tier (and no tier) reproduce the historical software args', () => {
    const expected = '-c:v h264 -crf 23 -tune film -b:v 12M -profile:v high -preset medium';
    expect(buildVideoEncoderArgs(software())).toBe(expected);
    expect(buildVideoEncoderArgs(software('standard'))).toBe(expected);
  });

  it('draft and high tiers change crf/preset/bitrate', () => {
    expect(buildVideoEncoderArgs(software('draft'))).toBe(
      '-c:v h264 -crf 30 -tune film -b:v 6M -profile:v high -preset veryfast'
    );
    expect(buildVideoEncoderArgs(software('high'))).toBe(
      '-c:v h264 -crf 18 -tune film -b:v 16M -profile:v high -preset slow'
    );
  });

  it('falls back to standard for an unrecognised qualityTier value', () => {
    const config = { codecConfig: { videoCodec: '' }, qualityTier: 'ultra' as never } as unknown as ProjectConfig;
    const expected = '-c:v h264 -crf 23 -tune film -b:v 12M -profile:v high -preset medium';
    expect(buildVideoEncoderArgs(config)).toBe(expected);
  });

  it('an explicit hardwareConfig.preset still wins over the tier preset', () => {
    const c = {
      codecConfig: { videoCodec: '' },
      qualityTier: 'high',
      hardwareConfig: { preset: 'ultrafast' },
    } as unknown as ProjectConfig;
    expect(buildVideoEncoderArgs(c)).toContain('-preset ultrafast');
  });

  it('tiers scale the hardware and libopenh264 bitrates', () => {
    const hw = (tier: string) =>
      ({ codecConfig: { videoCodec: 'h264_videotoolbox' }, qualityTier: tier }) as unknown as ProjectConfig;
    expect(buildVideoEncoderArgs(hw('draft'))).toBe('-c:v h264_videotoolbox -b:v 4M');
    expect(buildVideoEncoderArgs(hw('standard'))).toBe('-c:v h264_videotoolbox -b:v 8M');
    expect(buildVideoEncoderArgs(hw('high'))).toBe('-c:v h264_videotoolbox -b:v 12M');

    const oh264 = (tier: string) =>
      ({ codecConfig: { videoCodec: 'libopenh264' }, qualityTier: tier }) as unknown as ProjectConfig;
    expect(buildVideoEncoderArgs(oh264('draft'))).toBe('-c:v libopenh264 -b:v 2M');
    expect(buildVideoEncoderArgs(oh264('high'))).toBe('-c:v libopenh264 -b:v 6M');

    const mpeg4 = (tier: string) =>
      ({ codecConfig: { videoCodec: 'mpeg4' }, qualityTier: tier }) as unknown as ProjectConfig;
    expect(buildVideoEncoderArgs(mpeg4('draft'))).toBe('-c:v mpeg4 -q:v 8');
    expect(buildVideoEncoderArgs(mpeg4('high'))).toBe('-c:v mpeg4 -q:v 2');
  });
});

describe('bitrate by output resolution (libopenh264 only)', () => {
  const sized = (videoCodec: string, scale: string, qualityTier = 'standard') =>
    ({ codecConfig: { videoCodec }, videoConfig: { scale, fps: 30 }, qualityTier }) as unknown as ProjectConfig;

  it('keeps the 720p arguments exactly as they were, whatever the format', () => {
    for (const scale of ['1280:720', '720:1280', '720:900', '1680:720', '960:540']) {
      expect(buildVideoEncoderArgs(sized('libopenh264', scale))).toBe('-c:v libopenh264 -b:v 4M');
    }
  });

  it('doubles at 1080p and quadruples at 4K, by the short side of the frame', () => {
    expect(buildVideoEncoderArgs(sized('libopenh264', '1920:1080'))).toBe('-c:v libopenh264 -b:v 8M');
    expect(buildVideoEncoderArgs(sized('libopenh264', '1080:1920'))).toBe('-c:v libopenh264 -b:v 8M');
    expect(buildVideoEncoderArgs(sized('libopenh264', '1080:1080'))).toBe('-c:v libopenh264 -b:v 8M');
    expect(buildVideoEncoderArgs(sized('libopenh264', '3840:2160'))).toBe('-c:v libopenh264 -b:v 16M');
    expect(buildVideoEncoderArgs(sized('libopenh264', '2160:3840'))).toBe('-c:v libopenh264 -b:v 16M');
  });

  it('scales every tier', () => {
    expect(buildVideoEncoderArgs(sized('libopenh264', '3840:2160', 'draft'))).toBe('-c:v libopenh264 -b:v 8M');
    expect(buildVideoEncoderArgs(sized('libopenh264', '3840:2160', 'high'))).toBe('-c:v libopenh264 -b:v 24M');
  });

  it('leaves the hardware encoders on their tier bitrates (nothing is measured there)', () => {
    for (const scale of ['1280:720', '1920:1080', '3840:2160']) {
      expect(buildVideoEncoderArgs(sized('h264_videotoolbox', scale))).toBe('-c:v h264_videotoolbox -b:v 8M');
      expect(buildVideoEncoderArgs(sized('h264_mediacodec', scale, 'high'))).toBe('-c:v h264_mediacodec -b:v 12M');
      expect(buildVideoEncoderArgs(sized('h264_videotoolbox', scale, 'draft'))).toBe('-c:v h264_videotoolbox -b:v 4M');
    }
  });

  it('leaves mpeg4 (quality based) and an unknown frame alone', () => {
    expect(buildVideoEncoderArgs(sized('mpeg4', '3840:2160'))).toBe('-c:v mpeg4 -q:v 4');
    expect(buildVideoEncoderArgs(config('libopenh264'))).toBe('-c:v libopenh264 -b:v 4M');
  });

  it('does not pin a level on libopenh264: the encoder picks 5.1 itself for 4K', () => {
    expect(buildVideoEncoderArgs(sized('libopenh264', '3840:2160'))).not.toContain('-level');
  });
});
