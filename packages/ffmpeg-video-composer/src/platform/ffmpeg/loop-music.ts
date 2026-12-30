import { container } from 'tsyringe';
import type AbstractFFmpeg from './AbstractFFmpeg';
import type AbstractMusic from './AbstractMusic';

interface LoopFormat {
  adapter: string;
  filename: string;
  command: (source: string, duration: number, output: string) => string;
  failure: string;
  completion: string;
}

// WASM and device builds probe and loop through the registered FFmpeg adapter. Only the output
// format and command depend on the muxers and encoders shipped by each runtime.
export function musicProcessor(format: LoopFormat): AbstractMusic['process'] {
  const tag = `[${format.adapter}]`;

  return async (logger, filesystem, totalLength, musicPath) => {
    try {
      const ffmpeg = container.resolve<AbstractFFmpeg>('ffmpegAdapter');
      const duration = (await ffmpeg.getInfos(musicPath)).duration ?? 0;
      logger.info(`${tag} Duration: ${duration} / ${totalLength}`);

      if (duration <= 0 || duration >= totalLength) return { rc: 0, musicPath };

      const loopPath = `${filesystem.getBuildDir() ?? '/tmp/build'}/${format.filename}`;
      const command = format.command(musicPath, totalLength, loopPath);
      logger.debug(`${tag}[Command] ffmpeg ${command}`);

      const result = await ffmpeg.execute(command);

      if (result.rc !== 0) throw new Error(format.failure);

      logger.info(`${tag}[Loop] ${format.completion}`);

      return { rc: 0, musicPath: loopPath };
    } catch (error) {
      logger.error(`${tag} ${error instanceof Error ? `Error: ${error.message}` : 'Unknown error occurred'}`);

      throw error;
    }
  };
}
