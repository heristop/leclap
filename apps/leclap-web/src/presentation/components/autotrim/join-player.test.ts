import { describe, expect, it, vi } from 'vitest';
import { createJoinPlayer, type JoinOutput } from './join-player';

/** An output that plays nothing: it records what it is asked, and ends a clip when told to. */
const output = () => {
  const ends: (() => void)[] = [];
  const stop = vi.fn();
  const fake = {
    load: vi.fn<JoinOutput['load']>(() => Promise.resolve()),
    play: vi.fn<JoinOutput['play']>((_cut, _side, onEnd) => {
      ends.push(onEnd);

      return stop;
    }),
  };

  return { fake, stop, end: () => ends.at(-1)?.() };
};

/** Lets a load that has resolved, or failed, be heard of. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe('createJoinPlayer', () => {
  it('loads nothing until the first press', async () => {
    const { fake } = output();
    const player = createJoinPlayer(fake);

    expect(fake.load).not.toHaveBeenCalled();

    player.press(0, 'before');
    await settled();

    expect(fake.load).toHaveBeenCalledTimes(1);
    expect(player.read()).toEqual({ status: 'playing', cut: 0, side: 'before' });
  });

  it('plays a cut before and then after, and rests', async () => {
    const { fake, end } = output();
    const player = createJoinPlayer(fake);

    player.compare(2);
    await settled();
    end();

    expect(player.read()).toEqual({ status: 'playing', cut: 2, side: 'after' });

    end();

    expect(player.read()).toEqual({ status: 'idle' });
    expect(fake.play.mock.calls.map(([cut, side]) => [cut, side])).toEqual([
      [2, 'before'],
      [2, 'after'],
    ]);
  });

  it('plays one side alone when that side is pressed', async () => {
    const { fake, end } = output();
    const player = createJoinPlayer(fake);

    player.press(1, 'before');
    await settled();
    end();

    expect(player.read()).toEqual({ status: 'idle' });
    expect(fake.play).toHaveBeenCalledTimes(1);
  });

  it('stops the sound playing before it starts another', async () => {
    const { fake, stop } = output();
    const player = createJoinPlayer(fake);

    player.press(0, 'before');
    await settled();
    player.press(1, 'after');
    await settled();

    expect(stop).toHaveBeenCalledTimes(1);
    expect(player.read()).toEqual({ status: 'playing', cut: 1, side: 'after' });
  });

  it('stops on a second press of what is playing', async () => {
    const { fake, stop } = output();
    const player = createJoinPlayer(fake);

    player.press(0, 'before');
    await settled();
    player.press(0, 'before');
    await settled();

    expect(stop).toHaveBeenCalledTimes(1);
    expect(player.read()).toEqual({ status: 'idle' });

    player.compare(1);
    await settled();
    player.compare(1);
    await settled();

    expect(player.read()).toEqual({ status: 'idle' });
  });

  it('ignores the end of a clip that was already replaced', async () => {
    const ends: (() => void)[] = [];
    const player = createJoinPlayer({
      load: () => Promise.resolve(),
      play: (_cut, _side, onEnd) => {
        ends.push(onEnd);

        return () => {};
      },
    });

    player.compare(0);
    await settled();
    player.press(1, 'after');
    await settled();
    ends[0]();

    expect(player.read()).toEqual({ status: 'playing', cut: 1, side: 'after' });
  });

  it('plays only the last press when several land while the sound loads', async () => {
    let loaded = () => {};
    const { fake } = output();
    fake.load.mockReturnValue(new Promise<void>((resolve) => (loaded = resolve)));
    const player = createJoinPlayer(fake);

    player.press(0, 'before');
    player.press(3, 'after');

    expect(player.read()).toEqual({ status: 'loading', cut: 3, side: 'after' });

    loaded();
    await settled();

    expect(fake.play).toHaveBeenCalledTimes(1);
    expect(player.read()).toEqual({ status: 'playing', cut: 3, side: 'after' });
  });

  it('says so when the sound cannot load, and tries again on the next press', async () => {
    const { fake } = output();
    fake.load.mockRejectedValueOnce(new Error('offline'));
    const player = createJoinPlayer(fake);

    player.press(0, 'before');
    await settled();

    expect(player.read()).toEqual({ status: 'error' });

    player.press(0, 'before');
    await settled();

    expect(player.read()).toEqual({ status: 'playing', cut: 0, side: 'before' });
  });

  it('tells its subscribers, until they leave', async () => {
    const { fake } = output();
    const player = createJoinPlayer(fake);
    const listener = vi.fn();
    const leave = player.subscribe(listener);

    player.press(0, 'before');
    await settled();
    expect(listener).toHaveBeenCalledTimes(2);

    leave();
    player.stop();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
