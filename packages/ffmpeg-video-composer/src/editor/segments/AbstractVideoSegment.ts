import SegmentBuilder from '../SegmentBuilder';
import { footageArgs, keepAwareRetime } from '../footage/section-footage';
import { buildAudioFadeArg, buildAudioFadeChain } from '../utils/audio-fade';
import { footageAudio } from '../utils/footage-section';

interface ClipAudio {
  input: string | null;
  map: string;
  clipSound: boolean;
  pad?: boolean;
}

export default abstract class AbstractVideoSegment extends SegmentBuilder {
  // A prepended silent track shifts the clip to input 1. The two section types have opposite mute defaults.
  protected clipArgs(inputs: string, audio: ClipAudio) {
    const { project, section, segment, assetManager } = this;
    const { config, buildInfos, engineFeatures } = project;
    const videoIn = this.videoInputIndex();
    const prefix = videoIn === 1 ? ` -y ${this.addBlankAudio()} ` : ' -y ';
    const retime = footageAudio(section, { config, buildInfos, clipSound: audio.clipSound });

    // Keep windows, HDR and cutaways fold the audio processing into the complex graph. Otherwise
    // the clip's map and -af stay separate, with fades timed against the edited length.
    const footage = footageArgs({ section, project, segment, assetManager, videoIn }, prefix, inputs, {
      input: audio.input,
      pad: audio.pad,
      chain: (options) => buildAudioFadeChain(options, false, config, keepAwareRetime(options, retime), engineFeatures),
    });
    this.warnPitchUnavailable();
    const filters =
      footage?.filters ??
      ` ${this.filters} ${audio.map} ${buildAudioFadeArg(section.options, audio.pad, config, retime, engineFeatures)}`;

    return { inputs: prefix + (footage?.inputs ?? inputs), filters, duration: retime.duration };
  }
}
