import { injectable } from 'tsyringe';
import { assertSafeArgToken } from '@/core/arg-guard';
import { buildVideoEncoderArgs, usesLgplEngine } from '@/core/encoding';
import AbstractVideoSegment from './AbstractVideoSegment';

@injectable()
export default class ProjectVideo extends AbstractVideoSegment {
  protected override videoInputIndex(): number {
    return this.section.options?.muteSection === true ? 1 : 0;
  }

  protected override leadingInputCount(): number {
    return this.videoInputIndex() + 1;
  }

  private clipInputs() {
    const { name } = this.section;
    const { userVideoPaths } = this.project.config;
    this.logger.info(`[ProjectVideo] Configuring project_video section: ${name}`);

    if (userVideoPaths) {
      this.logger.info('[ProjectVideo] Available userVideoPaths:', { paths: Object.keys(userVideoPaths) });

      if (userVideoPaths[name]) this.source = userVideoPaths[name];
    }

    // Only a probed false means no audio. Append silence after the assets so existing [0:v] maps
    // stay valid. A muted clip already has silence at input 0.
    const muted = this.videoInputIndex() === 1;
    const hasAudio = this.project.buildInfos.sourceHasAudio[name] as boolean | undefined;
    const appendSilence = !muted && hasAudio === false;
    const silentInput = appendSilence ? this.addBlankAudio() : '';
    const input = appendSilence ? `${this.sources.length + 1}:a` : '0:a';
    const clipSound = !muted && !appendSilence;
    const source = assertSafeArgToken(this.source, 'source');

    return this.clipArgs(` ${this.hwaccelArg} -i ${source} ${this.sources.join(' ')} ${silentInput} `, {
      input,
      map: appendSilence ? `-map ${input}` : '-map 0:a?',
      clipSound,
      // Keep -shortest from cutting the picture early. The device filter set lacks apad.
      pad: clipSound && !usesLgplEngine(this.project.config),
    });
  }

  override configure = (): void => {
    const { inputs, filters } = this.clipInputs();
    const duration = this.section.options?.duration ?? 0;
    const limit = duration > 0 ? ` -t ${duration} ` : '';

    this.command =
      inputs +
      ` -r ${this.fps()} ${limit} ` +
      ` ${buildVideoEncoderArgs(this.project.config)} -c:a aac -ac 2 ${this.pixFmtArg()} ${this.colorMetadataArgs()} -movflags +faststart -shortest ` +
      `${filters}${this.destination} `;
  };
}
