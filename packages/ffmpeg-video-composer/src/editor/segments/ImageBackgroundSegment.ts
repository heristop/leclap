import { injectable } from 'tsyringe';
import SegmentBuilder from '../SegmentBuilder';

@injectable()
class ImageBackground extends SegmentBuilder {
  // A blank-audio input is always prepended, so the image source (and its video) is input 1.
  protected override videoInputIndex(): number {
    return 1;
  }

  override configure = (): void => {
    this.command =
      ` -y ${this.addBlankAudio()} ` +
      ` -loop 1 ${this.hwaccelArg} ${this.sources.join(' ')} -t ${this.section.options?.duration} ` +
      ` -r ${this.fps()} ` +
      ` -shortest ${this.pixFmtArg()} ${this.colorMetadataArgs()} -c:v ${this.videoCodec()}${this.levelArg()} -c:a aac -ac 2 ` +
      ` ${this.filters} -map 0:a? ${this.buildAudioFadeArg()}${this.destination} `;
  };
}

export default ImageBackground;
