import type { ProjectConfig } from './project-config';

export default class DefaultConfig {
  static readonly VIDEO_CODEC: string = '';
  static readonly AUDIO_CODEC: string = '';
  static readonly HWACCEL: string | null = null;
  static readonly PRESET: string = 'ultrafast';

  static readonly SAMPLE_RATE: number = 44100;
  static readonly CHANNEL_LAYOUT: string = 'stereo';
  static readonly ORIENTATION: string = 'landscape';
  static readonly SCALE: string = '1280:720';
  // The 1:1 square preset (a fixed resolution, not derived from the 1280/720 family).
  static readonly SQUARE_SCALE: string = '1080:1080';
  static readonly SETSAR: string = '1/1';
  // Output frame rate for every re-encode pass (segments + final assembly). Overridable per template
  // via global.fps (resolved once by TemplateDirector into videoConfig.fps).
  static readonly FPS: number = 30;
  static readonly CURRENT_LOCALE: string = 'en';
}

export function audioFormat(config: ProjectConfig): { sampleRate: number; channelLayout: string } {
  return {
    sampleRate: config.audioConfig?.sampleRate ?? DefaultConfig.SAMPLE_RATE,
    channelLayout: config.audioConfig?.channelLayout ?? DefaultConfig.CHANNEL_LAYOUT,
  };
}
