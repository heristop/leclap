import type { PacketTaker } from '@/core/footage/clock-jumps';
import { packetListArgs, packetReader } from '@/core/footage/packet-times';
import { inject, injectable } from 'tsyringe';
import type { FFMpegInfos } from '@/core/types';
import AbstractFFmpeg, { type FSNode, type VirtualFilesystemFFmpeg } from './AbstractFFmpeg';
import { loadCoreFromCdn, type FFmpegCoreLoader } from './ffmpeg-core';
import { parseCommand } from './parse-command';
import { FFmpegError } from '../../core/errors/FFmpegError';
import type AbstractFilesystem from '../filesystem/AbstractFilesystem';

export type { FSNode };
export { FFMPEG_CORE_VERSION, type FFmpegCoreLoader, type FFmpegCoreTarget } from './ffmpeg-core';

interface FFmpegWasm {
  load(config?: { coreURL: string; wasmURL: string }): Promise<void>;
  /** Resolves with FFmpeg's exit code. */
  exec(args: string[]): Promise<number>;
  writeFile(name: string, data: Uint8Array): Promise<void>;
  readFile(name: string): Promise<Uint8Array>;
  deleteFile(name: string): Promise<void>;
  createDir(path: string): Promise<void>;
  listDir(path: string): Promise<FSNode[]>;
  on(event: string, callback: (data: FFmpegLogData) => void): void;
  off(event: string, callback: (data: FFmpegLogData) => void): void;
}

type FFmpegLogData = { message?: string; progress?: number; time?: number };

@injectable()
class FFmpegWasmAdapter extends AbstractFFmpeg implements VirtualFilesystemFFmpeg {
  readonly usesVirtualFilesystem = true;
  private ffmpeg: FFmpegWasm | null = null;
  private isLoaded = false;
  // Settles once the core has loaded, or failed to: waitForReady() hands that failure straight back.
  private readonly initialization: Promise<void>;

  // `loadCore` decides where the ffmpeg.wasm core comes from; the pinned version from unpkg unless the host
  // serves its own.
  constructor(
    @inject('filesystemAdapter') private readonly fs: AbstractFilesystem,
    private readonly loadCore: FFmpegCoreLoader = loadCoreFromCdn
  ) {
    super();
    this.initialization = this.initializeFFmpeg();
    this.initialization.catch((error: unknown) => {
      console.error(
        '[FFmpegWasmAdapter] Initialization failed:',
        error instanceof Error ? error.message : String(error)
      );
    });
  }

  private async initializeFFmpeg(): Promise<void> {
    try {
      const { FFmpeg } = await import('@ffmpeg/ffmpeg');

      this.ffmpeg = new FFmpeg() as unknown as FFmpegWasm;

      this.ffmpeg.on('log', ({ message }) => {
        console.log('[FFmpegWasm]', message);
      });

      // ffmpeg-core's own `progress` ratio is unreliable — for the per-segment compile passes the input has
      // no parseable Duration, so it comes back as garbage (huge negative). Derive the 0..1 fraction from the
      // reliable elapsed `time` (microseconds) over the director-supplied expected duration instead, the same
      // way the on-device CLI adapter does (FFmpegDeviceAdapter.pollProgress).
      this.ffmpeg.on('progress', ({ time }) => {
        const duration = this.expectedDurationSeconds;

        if (!this.progressListener || duration === undefined || duration <= 0 || time === undefined) return;

        this.progressListener(Math.min(1, Math.max(0, time / 1_000_000 / duration)));
      });

      await this.loadCore(this.ffmpeg);

      this.isLoaded = true;
    } catch (error) {
      throw new Error(
        `Failed to initialize FFmpeg WebAssembly: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }

  private getFFmpeg(): FFmpegWasm {
    if (!this.ffmpeg || !this.isLoaded) {
      throw new FFmpegError('FFmpeg WebAssembly not loaded. Call await ffmpeg.load() first.');
    }

    return this.ffmpeg;
  }

  // A load that failed (the core couldn't be fetched offline, say) rejects right away with its own error;
  // only one that hangs runs into the timeout.
  waitForReady = (): Promise<void> => {
    // execute() awaits this before every command: once loaded, don't arm a timer each time.
    if (this.isLoaded) {
      return Promise.resolve();
    }

    const maxWaitTime = 30000; // 30 seconds
    let timer: ReturnType<typeof setTimeout> | undefined;

    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new FFmpegError('Timeout waiting for FFmpeg WebAssembly to load'));
      }, maxWaitTime);
    });

    return Promise.race([this.initialization, timeout]).finally(() => {
      clearTimeout(timer);
    });
  };

  // The WASM core can log "Aborted()" even on success. Keep the first real error and the six
  // most recent non-banner lines, since exec() itself often rejects with an opaque error.
  private attachLogCapture(ffmpeg: FFmpegWasm) {
    let firstError: string | undefined;
    const tail: string[] = [];

    function capture({ message }: FFmpegLogData): void {
      if (!message) return;

      const banner = /ffmpeg version|configuration:|^  lib/.test(message);

      if (!banner) {
        tail.push(message);

        if (tail.length > 6) tail.shift();
      }

      const lower = message.toLowerCase();
      const error = !banner && lower.includes('error');

      if (error && !lower.includes('abort')) firstError ??= message;

      if (error || /Aborted\(\)|abort/.test(message)) {
        console.error('[FFmpegWasm Error]', message);
      }
    }

    ffmpeg.on('log', capture);

    function detail(): string {
      return firstError ?? tail.join(' / ');
    }

    return {
      detail,
      failure: (error: unknown) => detail() || (error instanceof Error && error.message) || 'Unknown error',
      detach: () => {
        ffmpeg.off('log', capture);
      },
    };
  }

  execute = async (command: string): Promise<{ rc: number }> => {
    await this.waitForReady();
    const ffmpeg = this.getFFmpeg();
    const log = this.attachLogCapture(ffmpeg);

    try {
      const args = parseCommand(command);
      const output = FFmpegWasmAdapter.resolveOutputPath(args);

      await this.bridgeInputsToMemfs(ffmpeg, args);

      if (output !== undefined) await this.readyMemfsOutput(ffmpeg, args, output);

      await ffmpeg.exec(args);

      // Verify the file itself, since log messages are unreliable. Probe-only commands have no output.
      if (output !== undefined && !(await this.bridgeOutputFromMemfs(ffmpeg, output))) {
        throw new FFmpegError('FFmpeg WASM execution failed', `${log.detail()} (while writing ${output})`);
      }

      return { rc: 0 };
    } catch (error) {
      if (error instanceof FFmpegError) throw error;

      throw new FFmpegError('FFmpeg WebAssembly command failed', log.failure(error));
    } finally {
      log.detach();
    }
  };

  /**
   * Collect every file path the command references that must exist in MEMFS:
   * the `-i` inputs plus any absolute `/tmp/...` path embedded in another arg
   * (e.g. a drawtext `fontfile=/tmp/build/fonts/X.ttf` inside -filter_complex).
   */
  private static collectReferencedPaths(args: string[]): string[] {
    const paths = new Set<string>();

    for (let i = 0; i < args.length; i++) {
      const arg = args[i];

      if (arg === '-i' && i + 1 < args.length) {
        paths.add(args[i + 1] ?? '');
      }

      for (const match of arg.match(/\/tmp\/[^\s'":,]+/g) ?? []) paths.add(match);
    }

    return [...paths].filter(Boolean);
  }

  /**
   * The concat-demuxer lists a command reads: the `-i` following each `-f concat` (other input options,
   * such as `-safe 0`, may sit between them). A segment command can read one after other `-f` inputs.
   */
  static concatListPaths(args: string[]): string[] {
    return args.flatMap((arg, index) => {
      if (arg !== '-f' || args[index + 1] !== 'concat') return [];

      const input = args.indexOf('-i', index);

      return input === -1 || input + 1 >= args.length ? [] : [args[input + 1]];
    });
  }

  /**
   * For a concat-demuxer command (`-f concat -i <list>`), read each list from the filesystem adapter and
   * return the files it references (`file '<path>'` lines). These are not present in the command args, so
   * without this they never reach MEMFS and the concat aborts.
   */
  private async collectConcatSegmentPaths(args: string[]): Promise<string[]> {
    const lists = await Promise.all(FFmpegWasmAdapter.concatListPaths(args).map((list) => this.readConcatList(list)));

    return lists.flat();
  }

  private async readConcatList(listPath: string): Promise<string[]> {
    try {
      if (!(await this.fs.stat(listPath))) {
        return [];
      }

      return FFmpegWasmAdapter.parseConcatList(await this.fs.read(listPath));
    } catch (error) {
      console.warn(
        `[FFmpegWasmAdapter] Could not read concat list ${listPath}: ${error instanceof Error ? error.message : String(error)}`
      );

      return [];
    }
  }

  /**
   * Parse a concat-demuxer list into the segment file paths it references. Lines look like
   * `file '/tmp/build/intro_output.mp4'` (quoted) or `file /tmp/build/intro_output.mp4`; other
   * directives (comments, `duration`, blanks) are ignored.
   */
  static parseConcatList(content: string): string[] {
    return content
      .split('\n')
      .map((line) => line.match(/^\s*file\s+'?(.+?)'?\s*$/)?.[1]?.trim())
      .filter((path): path is string => Boolean(path));
  }

  /**
   * The output file is the final positional argument of an FFmpeg command.
   */
  private static resolveOutputPath(args: string[]): string | undefined {
    const last = args.at(-1);

    return last !== undefined && !last.startsWith('-') ? last : undefined;
  }

  /**
   * Ready an output path in MEMFS: create its parent directories, and drop any file an earlier command
   * left there. MEMFS outlives a render, so a stale file would pass for this command's output: a run that
   * fails to write it would still have "produced" it, and a clip FFmpeg couldn't read would render as the
   * previous render's clip. A path the command also reads is left alone.
   */
  private async readyMemfsOutput(ffmpeg: FFmpegWasm, args: string[], outputPath: string): Promise<void> {
    await this.ensureMemfsDir(ffmpeg, outputPath);

    const readsIt = args.some((arg, index) => arg === outputPath && args[index - 1] === '-i');

    if (readsIt) {
      return;
    }

    await this.dropFromMemfs(ffmpeg, outputPath);
  }

  private async dropFromMemfs(ffmpeg: FFmpegWasm, path: string): Promise<void> {
    try {
      await ffmpeg.deleteFile(path);
    } catch {
      // Nothing there: the usual case.
    }
  }

  /**
   * Recursively create the parent directories of a file path inside MEMFS.
   */
  private async ensureMemfsDir(ffmpeg: FFmpegWasm, filePath: string): Promise<void> {
    const segments = filePath.split('/').slice(0, -1).filter(Boolean);

    // Create each prefix in order. The parent must exist before its children.
    await segments.reduce(async (parent, segment) => {
      const dir = `${await parent}/${segment}`;

      try {
        await ffmpeg.createDir(dir);
      } catch {
        // Already created by another input.
      }

      return dir;
    }, Promise.resolve(''));
  }

  /**
   * Mirror every input file referenced by the command from the filesystem
   * adapter into ffmpeg's MEMFS at the same path.
   */
  private async bridgeInputsToMemfs(ffmpeg: FFmpegWasm, args: string[]): Promise<void> {
    const direct = FFmpegWasmAdapter.collectReferencedPaths(args);
    // A `-f concat -i list.txt` command only names the list in its args; the segment files the
    // list points at must also be mirrored into MEMFS or the concat demuxer aborts. This is what
    // makes multi-section templates (intro + clip + outro) render in the browser, not just
    // single-section ones.
    const concatSegments = await this.collectConcatSegmentPaths(args);
    const inputs = [...new Set([...direct, ...concatSegments])];

    await Promise.all(inputs.map((input) => this.copyInput(ffmpeg, input)));
  }

  // Probes read a basename in MEMFS, renders read the original path including its directories.
  private async copyInput(ffmpeg: FFmpegWasm, source: string, filename?: string): Promise<void> {
    try {
      if (!(await this.fs.stat(source))) return;

      if (filename === undefined) await this.ensureMemfsDir(ffmpeg, source);
      await ffmpeg.writeFile(filename ?? source, await this.fs.readFile(source));
    } catch (error) {
      const action =
        filename === undefined ? `Could not bridge input ${source}` : 'Failed to load file from filesystem';
      console.warn(`[FFmpegWasmAdapter] ${action}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * Mirror the command's output file from MEMFS back into the filesystem adapter.
   * Returns true when an output file was actually produced and copied.
   */
  private async bridgeOutputFromMemfs(ffmpeg: FFmpegWasm, output: string): Promise<boolean> {
    try {
      const data = await ffmpeg.readFile(output);
      await this.fs.writeFile(output, data);

      return true;
    } catch {
      // Output not present in MEMFS (e.g. a probe-only command, or a failure).
      return false;
    }
  }

  private parseMediaInfoFromLog(info: FFMpegInfos, message: string): void {
    const duration = message.match(/Duration: (\d{2}):(\d{2}):(\d{2}\.\d{2})/);

    if (duration) {
      info.duration = Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]);
    }

    info.videoCodec = message.match(/Video: ([^,]+)/)?.[1].trim() ?? info.videoCodec;
    info.audioCodec = message.match(/Audio: ([^,]+)/)?.[1].trim() ?? info.audioCodec;
  }

  override packetTimes = async (source: string, take: PacketTaker): Promise<void> => {
    await this.waitForReady();

    const ffmpeg = this.getFFmpeg();
    const list = `${source}.packets`;
    const args = ['-y', ...packetListArgs(source), list];

    // At the path a render reads it from, so the clip is held once.
    await this.bridgeInputsToMemfs(ffmpeg, args);
    await this.readyMemfsOutput(ffmpeg, args, list);

    const log = this.attachLogCapture(ffmpeg);

    try {
      const code = await ffmpeg.exec(args);

      if (code !== 0) throw new Error(`exit code ${code}`);

      packetReader(take)(new TextDecoder().decode(await ffmpeg.readFile(list)));
    } catch (error) {
      throw new FFmpegError(`FFmpeg WebAssembly could not read the timestamps of ${source}`, log.failure(error));
    } finally {
      log.detach();
      await this.dropFromMemfs(ffmpeg, list);
    }
  };

  getInfos = async (source: string): Promise<FFMpegInfos> => {
    const ffmpeg = this.getFFmpeg();

    const filename = source.split('/').pop() ?? source;
    const info: FFMpegInfos = { duration: null, videoCodec: null, audioCodec: null, sampleRate: null };
    const capture = ({ message }: FFmpegLogData) => {
      if (message) this.parseMediaInfoFromLog(info, message);
    };

    await this.copyInput(ffmpeg, source, filename);
    ffmpeg.on('log', capture);

    try {
      await ffmpeg.exec(['-i', filename]);

      return info;
    } catch (error) {
      throw new FFmpegError(
        `FFmpeg WebAssembly analysis failed for ${source}`,
        error instanceof Error ? error.message : 'Unknown error'
      );
    } finally {
      ffmpeg.off('log', capture);
    }
  };

  writeFile = async (name: string, data: Uint8Array): Promise<void> => this.getFFmpeg().writeFile(name, data);

  readFile = async (name: string): Promise<Uint8Array> => this.getFFmpeg().readFile(name);

  deleteFile = async (name: string): Promise<void> => this.getFFmpeg().deleteFile(name);

  listDir = async (path: string): Promise<FSNode[]> => this.getFFmpeg().listDir(path);
}

export default FFmpegWasmAdapter;
