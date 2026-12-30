import { execFile, type ExecException } from 'node:child_process';
import { promisify } from 'node:util';
import type { FFMpegInfos } from '../../core/types';
import AbstractFFmpeg from './AbstractFFmpeg';
import { FFmpegError } from '../../core/errors/FFmpegError';
import type { PacketTaker } from '../../core/footage/clock-jumps';
import { listPacketTimes } from './packet-times-node';
import { reportedTraits } from '../../core/footage/media-traits';
import { parseCommand } from './parse-command';
import { spawnFailure, tailStderr } from './tail-stderr';
import { optionFileSyntaxOf, withFilterScripts } from './filter-scripts-node';
import { measureLoudness } from './analyze-node';
import { FFPROBE_MISSING_MESSAGE } from './resolve-ffprobe';
import { getPerfTimer } from '../../utils/perf-timer';

const execFileAsync = promisify(execFile);

interface FFProbeStream {
  codec_type: string;
  codec_name: string | null;
  duration: string;
  sample_rate?: string;
}

function probeInfos(stdout: string): FFMpegInfos {
  const { streams } = JSON.parse(stdout) as { streams: FFProbeStream[] };
  const video = streams.find((s) => s.codec_type === 'video');
  const audio = streams.find((s) => s.codec_type === 'audio');
  // WebM/MKV may omit the duration or report 'N/A'. Only null triggers the declared-duration fallback.
  const duration = video ? parseFloat(video.duration) : NaN;

  return {
    duration: Number.isFinite(duration) ? duration : null,
    videoCodec: video?.codec_name ?? null,
    audioCodec: audio?.codec_name ?? null,
    sampleRate: audio?.sample_rate ? parseInt(audio.sample_rate, 10) : null,
    ...reportedTraits(video, streams),
  };
}

// Both Node adapters spawn independent CLI processes. Only the system adapter records performance spans.
export default abstract class AbstractFFmpegCli extends AbstractFFmpeg {
  protected abstract readonly ffmpegPath: string | null;
  protected abstract readonly ffprobePath: string | null;
  protected abstract readonly isStatic: boolean;

  override get supportsConcurrentExecute(): boolean {
    return true;
  }

  private run<T>(label: string, command: () => Promise<T>): Promise<T> {
    return this.isStatic ? command() : getPerfTimer().span(label, command);
  }

  execute = async (command: string): Promise<{ rc: number }> => {
    const binary = this.ffmpegPath;

    if (!binary) throw new FFmpegError('FFmpeg static binary not available');

    try {
      // Keep only errors so banners and stream dumps cannot bury the failure.
      await this.run('ffmpeg:execute', () =>
        withFilterScripts(
          ['-loglevel', 'error', ...parseCommand(command)],
          (args) => execFileAsync(binary, args),
          () => optionFileSyntaxOf(binary)
        )
      );

      return { rc: 0 };
    } catch (error) {
      const failure = error as ExecException & { stderr: string };

      // Spawn failures (E2BIG, ENOENT) have no FFmpeg stderr.
      throw new FFmpegError(
        `FFmpeg command failed${this.isStatic ? ' (static)' : ''}`,
        tailStderr(failure.stderr) || spawnFailure(failure)
      );
    }
  };

  override measureTruePeak = async (file: string): Promise<number | null> => {
    const binary = this.ffmpegPath;

    return binary ? (await measureLoudness(binary, file)).truePeak : null;
  };

  override packetTimes = async (file: string, take: PacketTaker): Promise<void> => {
    const binary = this.ffmpegPath;

    if (!binary) throw new FFmpegError('ffmpeg-static binary not found');

    await listPacketTimes(file, take, binary);
  };

  getInfos = async (source: string): Promise<FFMpegInfos> => {
    const probe = this.ffprobePath;

    if (!probe) throw new FFmpegError(FFPROBE_MISSING_MESSAGE);

    try {
      const { stdout } = await this.run('ffmpeg:getInfos', () =>
        execFileAsync(probe, ['-v', 'quiet', '-print_format', 'json', '-show_streams', source])
      );

      return probeInfos(stdout);
    } catch (error) {
      throw new FFmpegError(
        `FFprobe analysis failed for ${source}${this.isStatic ? ' (static)' : ''}`,
        (error as ExecException).stderr?.toString()
      );
    }
  };
}
