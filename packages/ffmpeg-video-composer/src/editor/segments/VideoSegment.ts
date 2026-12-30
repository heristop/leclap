import { injectable } from 'tsyringe';
import AbstractVideoSegment from './AbstractVideoSegment';
import { assertSafeArgToken } from '@/core/arg-guard';
import {
  buildColorMetadataArgs,
  buildVideoEncoderArgs,
  buildPixFmtArg,
  usesLgplEngine,
  resolveSoftwareTier,
  h264LevelArg,
} from '@/core/encoding';
import type { ProjectConfig } from '@/core/types';
import { footagePlan } from '../footage/section-footage';
import { videoClipInputIndex } from '../utils/video-clip-input';

// Encoder args for a re-encoded video segment (bumper / videoUrl / useVideoSection). Routes through
// the shared codec resolution so the on-device LGPL engine uses libopenh264 — NOT libx264 (GPL),
// which `typeof window !== 'undefined'` wrongly selected on React Native (Hermes defines `window`).
function videoSegmentEncoding(config: ProjectConfig, ffmpegVersion: string | null): string {
  // Tag every re-encoded segment Rec.709/limited-range; the stream-copy concat inherits it.
  const colorArgs = buildColorMetadataArgs(config, ffmpegVersion);

  if (usesLgplEngine(config)) {
    return `${buildVideoEncoderArgs(config)} -c:a aac -ac 2 ${buildPixFmtArg(config)} ${colorArgs} -movflags +faststart`;
  }

  // Browser WASM: a light encode to stay within the in-memory FS budget. crf comes from the quality
  // tier (23 = standard, matching the historical hardcoded value); `preset ultrafast` stays fixed
  // regardless of tier — it's a WASM-speed choice (the in-browser encode must stay fast), not a
  // quality knob, so tiers don't touch it here.
  if (typeof window !== 'undefined') {
    const { crf } = resolveSoftwareTier(config);

    return `-c:v libx264 -c:a aac -ac 2 -pix_fmt yuv420p -crf ${crf} -preset ultrafast ${colorArgs} -movflags +faststart`;
  }

  // Node / server: high-quality software encode, tier-aware crf/bitrate/preset.
  const { crf, bitrate, preset: tierPreset } = resolveSoftwareTier(config);
  const preset = config.hardwareConfig?.preset ?? tierPreset;

  return `-c:v h264 -c:a aac -ac 2 -pix_fmt yuv420p -crf ${crf} -b:v ${bitrate} -profile:v high${h264LevelArg(config)} ${colorArgs} -movflags +faststart -preset ${preset}`;
}

@injectable()
export default class Video extends AbstractVideoSegment {
  // A blank-audio input is prepended (shifting the video to input 1) unless the section is explicitly
  // unmuted (`muteSection === false`), which drops the blank audio and leaves the video at input 0.
  protected override videoInputIndex(): number {
    return videoClipInputIndex(this.section.options);
  }

  // The source inputs of the three video variants: an asset videoUrl (staged as the first asset input),
  // a reused project clip, or the section's own uploaded clip.
  private videoInputs(): string {
    const options = this.section.options;

    if (options?.videoUrl) {
      return ` ${this.hwaccelArg} ${this.sources.join(' ')} `;
    }

    if (options?.useVideoSection) {
      // Resolved source path/url (useVideoSection -> getSource) interpolated unquoted as a `-i` token.
      const sourceVideo = `-i ${assertSafeArgToken(this.filesystemAdapter.getSource(options.useVideoSection), 'useVideoSection source')}`;

      return ` ${this.hwaccelArg} ${sourceVideo} ${this.sources.join(' ')} `;
    }

    // Default: drive the segment from its primary (e.g. uploaded) source video. Without this, a `video`
    // section that has neither videoUrl nor useVideoSection produced an input-only command (no output),
    // which FFmpeg rejects with "At least one output file must be specified".
    return ` ${this.hwaccelArg} -i ${assertSafeArgToken(this.source, 'source')} ${this.sources.join(' ')} `;
  }

  // Ahead of the sources: the blank audio (unless explicitly unmuted), then the clip itself unless it
  // comes from videoUrl (staged as the first section input, i.e. among the sources).
  protected override leadingInputCount(): number {
    return this.videoInputIndex() + (this.section.options?.videoUrl ? 0 : 1);
  }

  override configure = (): void => {
    const { project, section } = this;
    const encoding = videoSegmentEncoding(project.config, project.ffmpegVersion);
    const clipSound = this.videoInputIndex() === 0;
    const { inputs, filters, duration } = this.clipArgs(this.videoInputs(), {
      // Input 0 is the blank track or the clip itself. Generate silence for an unmuted clip without audio.
      input: clipSound && footagePlan({ project, section })?.hasAudio === false ? null : '0:a',
      map: '-map 0:a? ',
      clipSound,
    });

    this.command = `${inputs} -r ${this.fps()} -t ${duration}  ${encoding} ${filters}${this.destination} `;
  };
}
