import { useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { useMediaQuery } from '@/hooks/use-media-query';
import { DeterminismFrame } from './determinism-frame';
import { DeterminismLedger } from './determinism-ledger';
import { DeterminismTemplate } from './determinism-template';
import {
  BEATS,
  CHAPTERS,
  beatForRun,
  beatMid,
  beatWindow,
  chapterOf,
  stageAt,
  stageFrame,
  type Beat,
  type RegionName,
  type RunNumber,
  type StageState,
} from './determinism-stage.logic';
import { PillarSection } from './pillar-section';
import { ScrollCue } from './scroll-cue';
import { STAGE_TALL } from './stage-queries';
import { StageTimeline } from './stage-timeline';
import { useDeterminismStage } from './use-determinism-stage';
import { useScrollDriver } from './use-scroll-driver';
import './determinism-stage.css';

/** The beat a press on the frame asks for: the picture is the clip; a bar is the input that draws it. */
const beatForRegion = (region: RegionName): Beat => {
  if (region === 'name' || region === 'role' || region === 'accent') return region;

  return 'clip';
};

/** What each beat gives you, in a line: one caption per beat. Pinned, they share one cell and the beat on show fades
 * in; at rest they read as the ordered list they are. */
const Captions = ({ beat }: { beat: Beat | null }) => {
  const { t } = useTranslation('home');

  return (
    <ol aria-label={t('determinism.proof.stepsLabel')} className="det-captions">
      {BEATS.map((step) => (
        <li key={step} data-beat={step} aria-current={step === beat ? 'step' : undefined} className="det-caption">
          {t(`determinism.steps.${step}`)}
        </li>
      ))}
    </ol>
  );
};

/** The clip the person swap flies from run 2's card into the frame: run 2's staged clip at the moment its render
 * takes over (determinism-runs.logic.ts records it). */
const FLY = '/images/determinism/podcast-host-clip-960.webp';

/** Where the stage is, as the readout under the timeline says it: the chapter on show and its place among them. */
const chapterReadout = (beat: Beat | null, label: (id: string) => string) => {
  if (beat === null) return null;

  const id = chapterOf(beat);

  return { label: label(id), index: CHAPTERS.findIndex((chapter) => chapter.id === id) + 1, count: CHAPTERS.length };
};

/** The custom properties of a beat's finished state, for a stage that stands still on it. */
const restingVars = (beat: Beat) => stageFrame(beatWindow(beat).to - 1e-6) as CSSProperties;

/** The stage root's state attributes: pinned (the hook writes the rest live), a beat pressed at rest, or at rest. */
const stageAttributes = (pinned: boolean, state: StageState | null) => {
  if (pinned) return { 'data-pinned': '' };

  if (state === null) return { 'data-rest': '' };

  return { 'data-beat': state.beat, 'data-run': String(state.run), style: restingVars(state.beat) };
};

/**
 * The template stage: a guided tour of one real template, your-clip.json, beside a large real render of it. Each beat
 * lights the part of the file that draws what the frame shows (the intro card, the transition, the clip, the lower
 * third's three inputs, the logo, the music, the outro card), bracketed on the frame with the hero's viewfinder
 * corners. Then someone else is filmed under the same brand: their clip flies in from its card while everything
 * branded stays locked and only the values in the file change; then one brand value changes under a wipe; then the
 * same inputs, rendered again, give the same file. Three real renders (determinism-runs.logic.ts), no invented frame.
 *
 * Where the viewport holds it (stage-queries.ts) and the scroll may drive motion, the stage pins under the header and
 * the scroll is its playhead (use-determinism-stage.ts); every press (a line, the frame, a run, a chapter) scrolls the
 * page to its beat. At rest (reduced motion, the prerender, no JavaScript, a viewport too short) it stands finished
 * and unpinned: run 1 with three regions bracketed and tagged, the whole file, the three runs' inputs and the repeat,
 * every caption in the page; a press then shows that beat in place.
 */
export const DeterminismSection = () => {
  const { t } = useTranslation('home');
  const driven = useScrollDriver() !== null;
  const tall = useMediaQuery(STAGE_TALL);
  const pinned = driven && tall;
  const root = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState<Beat>('intro');
  const [chosen, setChosen] = useState<Beat | null>(null);
  const [playing, setPlaying] = useState(false);
  const stop = () => {
    setPlaying(false);
  };
  const { seek } = useDeterminismStage(root, pinned, setScrolled);

  const beat = pinned ? scrolled : chosen;
  const state = beat === null ? null : stageAt(beatMid(beat));
  const go = (target: Beat) => {
    if (pinned) {
      seek(target);

      return;
    }

    setChosen(target);
  };

  return (
    <PillarSection
      id="deterministic"
      lead={t('determinism.lead')}
      title={t('determinism.title')}
      subtitle={t('determinism.subtitle')}
      intro={
        <div ref={root} className="det" {...stageAttributes(pinned, state)}>
          <div className="det-track">
            <div className="det-stage">
              <ScrollCue />
              <div className="det-grid">
                <Captions beat={beat} />
                <div className="det-picture">
                  <DeterminismFrame
                    state={state}
                    scrubbing={pinned}
                    playing={playing}
                    onStop={stop}
                    onRegion={(region) => {
                      go(beatForRegion(region));
                    }}
                  />
                  <img
                    src={FLY}
                    alt=""
                    aria-hidden="true"
                    width={960}
                    height={540}
                    loading="lazy"
                    decoding="async"
                    className="det-fly"
                  />
                  <StageTimeline
                    label={t('determinism.proof.timeline')}
                    notches={CHAPTERS.map(({ id, at }) => ({ id, at, label: t(`determinism.chapters.${id}`) }))}
                    current={beat === null ? '' : chapterOf(beat)}
                    onSeek={(id) => {
                      go(CHAPTERS.find((chapter) => chapter.id === id)?.first ?? 'intro');
                    }}
                    className="det-timeline"
                  />
                  <DeterminismLedger
                    state={state}
                    chapter={chapterReadout(beat, (id) => t(`determinism.chapters.${id}`))}
                    playing={playing}
                    onSound={() => {
                      setPlaying((value) => !value);
                    }}
                    onRun={(run: RunNumber) => {
                      go(beatForRun(run));
                    }}
                  />
                </div>
                <DeterminismTemplate state={state} following={pinned} onBeat={go} />
              </div>
            </div>
          </div>
        </div>
      }
    />
  );
};
