import type { JoinOutput, JoinSide } from './join-player';

/** Where each side of a join sits in the one file that holds them all. */
export interface JoinClip {
  before: { at: number; duration: number };
  after: { at: number; duration: number };
}

/** The joins through Web Audio, which starts and stops to the sample: the join is what is being judged. */
export function joinOutput(url: string, clips: readonly JoinClip[]): JoinOutput {
  let context: AudioContext | undefined;
  let sound: AudioBuffer | undefined;
  let loading: Promise<void> | undefined;

  const fetchSound = async (audio: AudioContext) => {
    const response = await fetch(url);

    if (!response.ok) throw new Error(`autotrim joins: ${response.status} for ${url}`);

    sound = await audio.decodeAudioData(await response.arrayBuffer());
  };

  return {
    load: async () => {
      // Created and resumed inside the press, where every browser allows sound.
      context ??= new AudioContext();
      const resumed = context.resume();

      loading ??= fetchSound(context).catch((error: unknown) => {
        // A failed load is not kept, so the next press tries again.
        loading = undefined;

        throw error;
      });
      await Promise.all([resumed, loading]);
    },
    play: (cut: number, side: JoinSide, onEnd: () => void) => {
      if (!context || !sound) throw new Error('autotrim joins: played before they were loaded');

      const source = context.createBufferSource();
      const { at, duration } = clips[cut][side];

      source.buffer = sound;
      source.connect(context.destination);
      source.addEventListener('ended', onEnd);
      source.start(0, at, duration);

      return () => {
        source.removeEventListener('ended', onEnd);
        source.stop();
      };
    },
  };
}
