import { useEffect, useRef, type CSSProperties, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { DETERMINISM_RUNS, RUN_FPS, RUN_LENGTH, type DeterminismRun } from './determinism-runs.logic';
import { LOWER_THIRD, REGIONS, type Region } from './determinism-regions';
import { runTime, type RegionName, type StageState } from './determinism-stage.logic';
import { useSampleScrub } from './use-sample-scrub';
import { STICKY_TOP } from './use-scroll-driver';

/** A region as the four custom properties a bracket set or a hotspot is placed by. */
const placed = ({ x, y, w, h }: Region) => ({ '--rx': x, '--ry': y, '--rw': w, '--rh': h }) as CSSProperties;

/** The four corners of a bracket set: the hero's viewfinder corners, drawn around a region of the frame. */
const Corners = () => (
  <>
    <span className="det-corner" data-corner="tl" />
    <span className="det-corner" data-corner="tr" />
    <span className="det-corner" data-corner="bl" />
    <span className="det-corner" data-corner="br" />
  </>
);

/** At rest, the three parts of run 1 the template draws, bracketed and tagged with the slot that fills them. */
const REST_MARKS: readonly { tag: string; region: Region }[] = [
  { tag: '{{ clip }}', region: REGIONS[1].frame },
  { tag: '{{ name }}', region: REGIONS[1].name },
  { tag: '{{ role }}', region: REGIONS[1].role },
];

/** Each scrubbed render's clock against the stage's progress (determinism-stage.logic.ts runTime); run 3 has none. */
const CLOCKS: Partial<Record<number, (progress: number) => number>> = {
  1: (progress) => runTime(1, progress),
  2: (progress) => runTime(2, progress),
};

/** The run's line as captions for "Play with sound", where the voice sits in the render (1.6 s to 4.4 s); the
 * render burns the same words in, so the track is off unless a viewer turns it on. */
const captionsOf = (run: DeterminismRun) =>
  `data:text/vtt;charset=utf-8,${encodeURIComponent(`WEBVTT\n\n00:00:01.600 --> 00:00:04.400\n${run.inputs.line}\n`)}`;

/**
 * One render of the three, stacked in the frame: its still (the talk frame, an image the browser fetches only as the
 * stage comes near, so the page's first load carries none of the three) under a <video> that paints nothing until
 * the scroll scrubs it (use-sample-scrub.ts), muted. Run 3 is never scrubbed: it is run 2 with one new accent, so
 * its still is the frame the wipe reveals.
 */
const RunLayer = ({
  run,
  scrubbing,
  track,
}: {
  run: DeterminismRun;
  scrubbing: boolean;
  track: RefObject<HTMLDivElement | null>;
}) => {
  const { t } = useTranslation('home');
  const video = useRef<HTMLVideoElement>(null);
  const clock = CLOCKS[run.run];

  useSampleScrub({
    mode: scrubbing && clock ? 'pinned' : null,
    root: track,
    screen: track,
    video,
    length: RUN_LENGTH,
    fps: RUN_FPS,
    stickyTop: STICKY_TOP,
    pin: { track: '.det-track', from: 0, to: 1 },
    clock,
  });

  return (
    <>
      <img
        src={run.poster}
        alt=""
        aria-hidden="true"
        width={1920}
        height={1080}
        loading="lazy"
        decoding="async"
        data-run={run.run}
        className="det-still"
      />
      <video
        ref={video}
        muted
        playsInline
        disableRemotePlayback
        preload="none"
        data-run={run.run}
        aria-label={t('determinism.proof.alt', { n: run.run, name: run.inputs.name, show: run.inputs.show })}
        className="det-run"
      >
        <source src={run.video} type="video/mp4" />
      </video>
    </>
  );
};

/** The lower third's next input when it is pressed: the name first, then the role, then the colour it paints. */
const nextInLowerThird = (region: RegionName | undefined): RegionName => {
  if (region === 'name') return 'role';

  if (region === 'role') return 'accent';

  return 'name';
};

/**
 * "Play with sound": the run on show's whole render, in real time, with its voice, its subtitles and its ducked music,
 * on a press only (the button sits under the frame, determinism-ledger.tsx). It plays in its own player over the
 * frame, so the silent scrub underneath is never disturbed; scrolling the page on by more than half a screen, the
 * button again, or the end of the film stops it.
 */
const SoundPlayer = ({ run, playing, onStop }: { run: DeterminismRun; playing: boolean; onStop: () => void }) => {
  const player = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = player.current;

    if (!playing || !video) return () => {};

    const from = globalThis.scrollY;
    const onScroll = () => {
      if (Math.abs(globalThis.scrollY - from) > globalThis.innerHeight / 2) onStop();
    };

    video.currentTime = 0;
    video.muted = false;
    video.play().catch(onStop);
    globalThis.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      globalThis.removeEventListener('scroll', onScroll);
      video.pause();
    };
  }, [playing, run.video, onStop]);

  return (
    <video
      ref={player}
      playsInline
      disableRemotePlayback
      preload="none"
      src={playing ? run.video : undefined}
      aria-hidden="true"
      tabIndex={-1}
      onEnded={onStop}
      className="det-sound"
      data-playing={playing ? '' : undefined}
    >
      <track kind="captions" srcLang="en" label={run.inputs.name} src={captionsOf(run)} />
    </video>
  );
};

/** The frame's two presses: the picture goes to the clip, the bars step through their three inputs. */
const Hotspots = ({ state, onRegion }: { state: StageState | null; onRegion: (region: RegionName) => void }) => {
  const { t } = useTranslation('home');
  const onBars = state?.region === 'name' || state?.region === 'role' || state?.region === 'accent';

  return (
    <>
      <button
        type="button"
        aria-label={t('determinism.proof.showPicture')}
        aria-pressed={state?.region === 'frame'}
        onClick={() => {
          onRegion('frame');
        }}
        className="det-hotspot"
        data-hotspot="picture"
      />
      <button
        type="button"
        aria-label={t('determinism.proof.showLowerThird')}
        aria-pressed={onBars}
        onClick={() => {
          onRegion(nextInLowerThird(state?.region));
        }}
        className="det-hotspot"
        data-hotspot="lower-third"
        style={placed(LOWER_THIRD)}
      />
    </>
  );
};

export const DeterminismFrame = ({
  state,
  scrubbing,
  playing,
  onStop,
  onRegion,
}: {
  state: StageState | null;
  scrubbing: boolean;
  playing: boolean;
  onStop: () => void;
  onRegion: (region: RegionName) => void;
}) => {
  const zoom = useRef<HTMLDivElement>(null);
  const onShow = DETERMINISM_RUNS.at((state?.run ?? 1) - 1);

  // The stills load lazily, and a browser only fetches a lazy image it can see: run 3's is clipped away until the
  // wipe reveals it. So once the stage is a screen away, every still is asked for, and the wipe never opens on ink.
  useEffect(() => {
    const frame = zoom.current;

    if (!frame || !('IntersectionObserver' in globalThis)) return () => {};

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;

        for (const still of frame.querySelectorAll<HTMLImageElement>('.det-still')) still.loading = 'eager';
        observer.disconnect();
      },
      { rootMargin: '100% 0px' }
    );

    observer.observe(frame);

    return () => {
      observer.disconnect();
    };
  }, []);

  return (
    <div className="det-frame">
      <div ref={zoom} className="det-zoom">
        {DETERMINISM_RUNS.map((run) => (
          <RunLayer key={run.run} run={run} track={zoom} scrubbing={scrubbing} />
        ))}
        <span aria-hidden="true" className="det-wipe-edge" />
        <span aria-hidden="true" className="det-brackets">
          <Corners />
        </span>
        <span aria-hidden="true" className="det-marks">
          {REST_MARKS.map(({ tag, region }) => (
            <span key={tag} className="det-mark" style={placed(region)}>
              <Corners />
              <span className="det-mark-tag">{tag}</span>
            </span>
          ))}
        </span>
        <Hotspots state={state} onRegion={onRegion} />
      </div>
      {onShow && <SoundPlayer run={onShow} playing={playing} onStop={onStop} />}
    </div>
  );
};
