import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { injectable } from 'tsyringe';
import type { FFmpegBinaries } from './AbstractFFmpeg';
import AbstractFFmpegCli from './AbstractFFmpegCli';
import { FFPROBE_MISSING_MESSAGE, resolveStaticFfprobe } from './resolve-ffprobe';

const requireModule = createRequire(import.meta.url);

@injectable()
export default class FFmpegStaticAdapter extends AbstractFFmpegCli {
  protected readonly isStatic = true;
  protected readonly ffmpegPath: string | null;
  protected readonly ffprobePath: string | null;

  constructor() {
    super();

    try {
      this.ffmpegPath = requireModule('ffmpeg-static') as string | null;
    } catch {
      throw new Error('ffmpeg-static package not found. Please install it as an optional dependency.');
    }

    // Cuts-only cards can render without a probe. Report the gap only when the template needs one.
    this.ffprobePath = resolveStaticFfprobe(this.ffmpegPath, { requireModule, exists: existsSync });
  }

  override get probeUnavailableReason(): string | null {
    return this.ffprobePath ? null : FFPROBE_MISSING_MESSAGE;
  }

  override get binaries(): FFmpegBinaries | null {
    return this.ffmpegPath ? { ffmpeg: this.ffmpegPath, ffprobe: this.ffprobePath } : null;
  }
}
