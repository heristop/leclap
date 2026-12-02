import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { ArrowRight, Check, ChevronDown, Square, Volume2 } from '@/presentation/components/icons';
import { DETERMINISM_RUNS, changeFrom, type DeterminismRun } from './determinism-runs.logic';
import type { RunNumber, StageState } from './determinism-stage.logic';

/** A colour as the run cards show it: a small swatch painted with the value itself. */
const Swatch = ({ color }: { color: string }) => (
  <span aria-hidden="true" className="det-swatch" style={{ backgroundColor: color }} />
);

/**
 * What one run passes in: its clip (the staged footage's own frame), who is filmed and what they do, the accent. The
 * show is the brand's, the same on every card, so the frame carries it. On the run that changes one value, the card
 * says which, from the old value to the new one.
 */
const RunCard = ({ run }: { run: DeterminismRun }) => {
  const { t } = useTranslation('home');
  const change = changeFrom(run);
  const { name, role, accent } = run.inputs;

  return (
    <>
      <img
        src={run.thumb}
        alt=""
        width={192}
        height={108}
        loading="lazy"
        decoding="async"
        data-thumb={run.run}
        className="det-run-thumb"
      />
      <span className="det-run-text">
        <span className="det-run-label">{t('determinism.proof.run', { n: run.run })}</span>
        {change ? (
          <span className="det-run-inputs">
            <span className="det-run-name det-run-change">
              {t('determinism.proof.changed', { field: t(`determinism.fields.${change.field}`) })}
            </span>
            <span className="det-run-swatches">
              <Swatch color={change.run.inputs[change.field]} />
              <ArrowRight aria-hidden="true" className="det-run-arrow" />
              <Swatch color={run.inputs[change.field]} />
            </span>
            <span className="sr-only">{t('determinism.proof.was', { value: change.run.inputs[change.field] })}</span>
          </span>
        ) : (
          <span className="det-run-inputs">
            <span className="det-run-name">{name}</span>
            <span aria-hidden="true" className="det-run-role">
              ·
            </span>
            <span className="det-run-role">{role}</span>
            <Swatch color={accent} />
          </span>
        )}
      </span>
    </>
  );
};

/** Where the stage is: the chapter on show and its place among them, as the readout under the timeline says it. */
export interface ChapterReadout {
  label: string;
  index: number;
  count: number;
}

/**
 * Under the timeline, the stage's readout, read like a player's: on the left the chapter on show and where it sits
 * ("Name bars 3/6"), so the timeline's segments have names; on the right one slot that says what to do, then what
 * happened (while the scroll plays the stage, "Scroll to play"; at the end, the repeat in words: rendered twice, the
 * same file, byte for byte; the digests are recorded in determinism-runs.logic.ts and on the evidence page, not
 * printed here), and the sound, a quiet secondary control since the scroll is the playhead. The row keeps its room
 * at every beat, so nothing moves when the line lands. Then the three runs as their inputs, one row of three: each a
 * button that asks the stage for that run, the one on show tinted.
 */
export const DeterminismLedger = ({
  state,
  chapter,
  playing,
  onSound,
  onRun,
}: {
  state: StageState | null;
  chapter: ChapterReadout | null;
  playing: boolean;
  onSound: () => void;
  onRun: (run: RunNumber) => void;
}) => {
  const { t } = useTranslation('home');

  return (
    <div className="det-ledger">
      <div className="det-under">
        {/* The timeline's nav already names the chapter on show to assistive tech (aria-current). */}
        <p aria-hidden="true" className="det-chapter">
          {chapter && (
            <>
              <span key={chapter.label} className="det-chapter-name">
                {chapter.label}
              </span>
              <span className="det-chapter-count">
                {chapter.index}/{chapter.count}
              </span>
            </>
          )}
        </p>
        <p aria-hidden="true" className="det-hint">
          <span>{t('determinism.proof.scrollHint')}</span>
          <ChevronDown className="det-hint-chevron" />
        </p>
        <p className="det-again">
          <Check aria-hidden="true" className="det-again-check" />
          <span>{t('determinism.proof.again')}</span>
        </p>
        <button
          type="button"
          data-playing={playing}
          onClick={onSound}
          aria-label={playing ? t('determinism.proof.stopSound') : t('determinism.proof.playSound')}
          className="det-sound-button"
        >
          {playing ? <Square aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
          <span aria-hidden="true" data-when="idle" className="det-sound-label">
            {t('determinism.proof.playSound')}
          </span>
          <span aria-hidden="true" data-when="playing" className="det-sound-label">
            {t('determinism.proof.stopSound')}
          </span>
        </button>
      </div>
      <ol aria-label={t('determinism.proof.runsLabel')} className="det-runs">
        {DETERMINISM_RUNS.map((run) => (
          <li key={run.run}>
            <button
              type="button"
              aria-current={state?.run === run.run ? 'step' : undefined}
              onClick={() => {
                onRun(run.run as RunNumber);
              }}
              data-run={run.run}
              className={cn('det-run-cell', changeFrom(run) && 'det-run-cell-changed')}
            >
              <RunCard run={run} />
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
};
