// What is heard when a cut is pressed on the autotrim page: one join at a time, before and then after. The sound
// itself is an output handed in (join-output.ts), so nothing is fetched until the first press.

export type JoinSide = 'before' | 'after';

export type JoinState = { status: 'idle' | 'error' } | { status: 'loading' | 'playing'; cut: number; side: JoinSide };

export interface JoinOutput {
  /** Resolves once the sound is ready; called on every press, so it keeps what it already has. */
  load: () => Promise<void>;
  /** Plays one side of a cut, calls `onEnd` when it ends by itself, and returns what stops it. */
  play: (cut: number, side: JoinSide, onEnd: () => void) => () => void;
}

export interface JoinPlayer {
  read: () => JoinState;
  subscribe: (listener: () => void) => () => void;
  /** Plays one side of a cut, or stops it if it is the one playing. */
  press: (cut: number, side: JoinSide) => void;
  /** Plays a cut before and then after, or stops if that cut is playing. */
  compare: (cut: number) => void;
  stop: () => void;
}

export function createJoinPlayer(output: JoinOutput): JoinPlayer {
  let state: JoinState = { status: 'idle' };
  let silence = () => {};
  // Every press takes a number: a load or a clip that ends under an older one has nothing left to say.
  let turn = 0;
  const listeners = new Set<() => void>();

  const update = (next: JoinState) => {
    state = next;

    for (const listener of listeners) listener();
  };

  const hush = () => {
    turn += 1;
    silence();
    silence = () => {};
  };

  const stop = () => {
    hush();
    update({ status: 'idle' });
  };

  const play = (cut: number, side: JoinSide, then?: JoinSide) => {
    const mine = turn;
    update({ status: 'playing', cut, side });
    silence = output.play(cut, side, () => {
      if (mine !== turn) return;

      silence = () => {};

      if (then) {
        play(cut, then);

        return;
      }

      stop();
    });
  };

  const start = (cut: number, side: JoinSide, then?: JoinSide) => {
    hush();
    const mine = turn;
    update({ status: 'loading', cut, side });
    output.load().then(
      () => {
        if (mine === turn) play(cut, side, then);
      },
      () => {
        if (mine === turn) update({ status: 'error' });
      }
    );
  };

  const isOn = (cut: number, side?: JoinSide) =>
    'cut' in state && state.cut === cut && (side === undefined || state.side === side);

  return {
    read: () => state,
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    press: (cut, side) => {
      if (isOn(cut, side)) {
        stop();

        return;
      }

      start(cut, side);
    },
    compare: (cut) => {
      if (isOn(cut)) {
        stop();

        return;
      }

      start(cut, 'before', 'after');
    },
    stop,
  };
}
