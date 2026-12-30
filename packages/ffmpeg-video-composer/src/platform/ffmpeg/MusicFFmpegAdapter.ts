import { injectable } from 'tsyringe';
import { assertSafeArgToken } from '../../core/arg-guard';
import type AbstractMusic from './AbstractMusic';
import { musicProcessor } from './loop-music';

@injectable()
export default class MusicFFmpegAdapter implements AbstractMusic {
  // The device ships AAC and the mp4/mov muxers. Map only audio so cover images cannot break the m4a muxer.
  process = musicProcessor({
    adapter: 'MusicFFmpegAdapter',
    filename: 'loop_music.m4a',
    command: (source, duration, output) =>
      ` -y -stream_loop -1 -i ${assertSafeArgToken(source, 'music path')} -t ${duration} -map 0:a -c:a aac -b:a 192k ${output} `,
    failure: 'Failed to loop music on device',
    completion: 'completed',
  });
}
