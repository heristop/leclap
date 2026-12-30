import { injectable } from 'tsyringe';
import SegmentBuilder from '../SegmentBuilder';

@injectable()
class ImageBackground extends SegmentBuilder {
  // A blank-audio input is always prepended, so the image source (and its video) is input 1.
  protected override videoInputIndex(): number {
    return 1;
  }

  override configure = (): void => {
    this.configureBackground(true);
  };
}

export default ImageBackground;
