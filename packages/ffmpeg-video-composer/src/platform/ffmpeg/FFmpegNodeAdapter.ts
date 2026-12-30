import { injectable } from 'tsyringe';
import type { FFmpegBinaries } from './AbstractFFmpeg';
import AbstractFFmpegCli from './AbstractFFmpegCli';
import { ffmpegBinary, ffprobeBinary } from './binary-override';

@injectable()
export default class FFmpegNodeAdapter extends AbstractFFmpegCli {
  protected readonly isStatic = false;

  // The host can select different binaries for each render.
  protected get ffmpegPath(): string {
    return ffmpegBinary();
  }

  protected get ffprobePath(): string {
    return ffprobeBinary();
  }

  override get binaries(): FFmpegBinaries {
    return { ffmpeg: this.ffmpegPath, ffprobe: this.ffprobePath };
  }
}
