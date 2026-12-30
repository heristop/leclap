import PinoLogAdapter from './logging/PinoLogAdapter';
import FFmpegNodeAdapter from './ffmpeg/FFmpegNodeAdapter';
import FFmpegStaticAdapter from './ffmpeg/FFmpegStaticAdapter';
import FFmpegWasmAdapter from './ffmpeg/FFmpegWasmAdapter';
import type AbstractFFmpeg from './ffmpeg/AbstractFFmpeg';
import MusicNodeAdapter from './ffmpeg/MusicNodeAdapter';
import FilesystemNodeAdapter from './filesystem/FilesystemNodeAdapter';
import { FFmpegDetector, FFmpegAvailability, type FFmpegDetectionResult } from './ffmpeg/FFmpegDetector';
import { Terminal } from '../utils/terminal';
import pc from 'picocolors';

// Only the Node entry point uses this bridge. Browser and native entries register their own adapters.
const adapters = new Map<string, new () => object>([
  ['logger', PinoLogAdapter],
  ['filesystem', FilesystemNodeAdapter],
  ['music', MusicNodeAdapter],
]);

function resolveFFmpegSuggestions(platform: string): string[] {
  const fallback = 'pnpm add ffmpeg-static';

  if (platform.includes('darwin')) return ['brew install ffmpeg', fallback];

  if (platform.includes('linux')) return ['sudo apt install ffmpeg', fallback];

  if (platform.includes('win32')) return ['Download from https://ffmpeg.org/download.html', fallback];

  return [fallback];
}

class PlatformBridge {
  private ffmpegAdapterCache: AbstractFFmpeg | null = null;

  create = async (adapter: string): Promise<object> => {
    if (adapter === 'ffmpeg') return await this.createFFmpegAdapter();

    const AdapterClass = adapters.get(adapter);

    if (!AdapterClass) throw new TypeError(`Wrong adapter: ${adapter}`);

    if (!this.isNodeEnvironment() && !this.isBrowserEnvironment() && !this.isReactNativeEnvironment()) {
      throw new Error('Unsupported platform');
    }

    return new AdapterClass();
  };

  private async detectWithSpinner(): Promise<FFmpegDetectionResult> {
    if (!this.ffmpegAdapterCache && this.shouldShowInteractiveSetup()) {
      console.log(pc.cyan('\n🎬 Welcome to FFmpeg Video Composer (by LeClap) 🎬\n'));
      Terminal.startSpinner('Detecting FFmpeg…');
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }

    const detection = await FFmpegDetector.detect();

    if (!this.ffmpegAdapterCache && this.shouldShowInteractiveSetup()) {
      Terminal.stopSpinner('success', 'Detection complete');
    }

    return detection;
  }

  private buildAdapterFromDetection(detection: FFmpegDetectionResult): AbstractFFmpeg {
    const showUI = this.shouldShowInteractiveSetup();

    function announce(name: string, color: typeof pc.green) {
      if (showUI) console.log(`${color('✓')} ${name} FFmpeg ${pc.dim(`(${detection.version})`)}\n`);
    }

    switch (detection.availability) {
      case FFmpegAvailability.SYSTEM:
        announce('system', pc.green);

        return new FFmpegNodeAdapter();
      case FFmpegAvailability.STATIC:
        announce('static', pc.yellow);

        return new FFmpegStaticAdapter();
      case FFmpegAvailability.WASM:
        announce('WebAssembly', pc.magenta);

        // FFmpegWasmAdapter requires AbstractFilesystem via DI; use the Node adapter directly here.
        return new FFmpegWasmAdapter(new FilesystemNodeAdapter(new PinoLogAdapter()));
      default:
        throw new Error(
          `No FFmpeg implementation available. ${detection.error}\n\n${FFmpegDetector.getInstallationInstructions()}`
        );
    }
  }

  private readonly createFFmpegAdapter = async () => {
    if (this.ffmpegAdapterCache) return this.ffmpegAdapterCache;

    try {
      const detection = await this.detectWithSpinner();

      if (detection.availability === FFmpegAvailability.NONE && this.shouldShowInteractiveSetup()) {
        return await this.handleFirstRunSetup();
      }

      this.ffmpegAdapterCache = this.buildAdapterFromDetection(detection);

      return this.ffmpegAdapterCache;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error during FFmpeg detection';

      if (!this.shouldShowInteractiveSetup()) {
        console.error('[PlatformBridge] FFmpeg adapter creation failed:', message);

        throw new Error(`Failed to create FFmpeg adapter: ${message}`);
      }

      Terminal.showError(message, [
        'Check FFmpeg installation',
        'Run diagnostic: pnpm diagnose',
        'Install static fallback: pnpm add ffmpeg-static',
      ]);

      throw new Error(`Failed to create FFmpeg adapter: ${message}`);
    }
  };

  private async handleFirstRunSetup(): Promise<AbstractFFmpeg> {
    const systemInfo = FFmpegDetector.getSystemInfo();
    Terminal.showSystemInfo(systemInfo);

    Terminal.showError('No FFmpeg implementation found', resolveFFmpegSuggestions(systemInfo.os.toLowerCase()));
    Terminal.showInstallationCommands(systemInfo.os);

    throw new Error('FFmpeg setup required. Please follow the installation instructions above.');
  }

  // Returns false in CI, test, and non-TTY contexts so interactive UI is suppressed. Also false when a
  // host owns the terminal (the `leclap` CLI sets LECLAP_CLI_UI=1) so the engine stays silent and the
  // host renders its own branded banner/detection without a duplicate, mis-ordered engine banner.
  private shouldShowInteractiveSetup(): boolean {
    if (process.env.LECLAP_CLI_UI === '1' || process.env.CI || process.env.NODE_ENV === 'test') return false;

    if (!process.stdout.isTTY) return false;

    return true;
  }

  isNodeEnvironment = () =>
    typeof globalThis.process !== 'undefined' && typeof globalThis.process.versions.node === 'string';

  isBrowserEnvironment = () => typeof window !== 'undefined' && typeof document !== 'undefined';

  isReactNativeEnvironment = () => navigator.product === 'ReactNative';
}

export default PlatformBridge;
