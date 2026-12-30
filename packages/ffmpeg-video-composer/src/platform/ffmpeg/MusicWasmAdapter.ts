import { injectable } from 'tsyringe';
import type AbstractMusic from './AbstractMusic';
import { musicProcessor } from './loop-music';

@injectable()
export default class MusicWasmAdapter implements AbstractMusic {
  process = musicProcessor({
    adapter: 'MusicWasmAdapter',
    filename: 'loop_music.mp3',
    command: (source, duration, output) => ` -y -stream_loop -1 -i ${source} -t ${duration} -c copy ${output} `,
    failure: 'Failed to loop music in browser',
    completion: 'ffmpeg process completed',
  });
}
