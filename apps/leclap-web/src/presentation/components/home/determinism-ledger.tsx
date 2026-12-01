import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { Check, Square, Volume2 } from '@/presentation/components/icons';
import { DETERMINISM_RUNS, changeFrom, type DeterminismRun } from './determinism-runs.logic';
import type { RunNumber, StageState } from './determinism-stage.logic';

/** A colour as the run cards show it: a small swatch painted with the value itself. */
const Swatch = ({ color }: { color: string }) => (
  <span aria-hidden="true" className="det-swatch" style={{ backgroundColor: color }} />
);

/**
 * What one run passes in: its clip (the staged footage's own frame), the speaker, the show, the accent. On the run
 * that changes one value, the card says which, from the old value to the new one.
 */
const RunCard = ({ run }: { run: DeterminismRun }) => {
  const { t } = useTranslation('home');
  const change = changeFrom(run);
  const { name, show, accent } = run.inputs;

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
            <Swatch color={change.run.inputs[change.field]} />
            <span aria-hidden="true">→</span>
            <Swatch color={run.inputs[change.field]} />
            <span className="sr-only">{t('determinism.proof.was', { value: change.run.inputs[change.field] })}</span>
          </span>
        ) : (
          <span className="det-run-inputs">
            <span className="det-run-name">{name}</span>
            <span aria-hidden="true" className="det-run-show">
              ·
            </span>
            <span className="det-run-show">{show}</span>
            <Swatch color={accent} />
          </span>
        )}
      </span>
    </>
  );
};

/**
 * The three runs as their inputs, one row of three: each a button that asks the stage for that run, the one on show
 * raised. Under them, "Play with sound", and one line that states the repeat in words, as the stage holds: rendered twice, the same file, byte
 * for byte (the digests are recorded in determinism-runs.logic.ts and on the evidence page, not printed here). The
 * line keeps its room at every beat, so nothing moves when it lands.
 */
export const DeterminismLedger = ({
  state,
  playing,
  onSound,
  onRun,
}: {
  state: StageState | null;
  playing: boolean;
  onSound: () => void;
  onRun: (run: RunNumber) => void;
}) => {
  const { t } = useTranslation('home');

  return (
    <div className="det-ledger">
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
      <div className="det-under">
        <button type="button" data-playing={playing} onClick={onSound} className="det-sound-button">
          {playing ? <Square aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
          <span data-when="idle">{t('determinism.proof.playSound')}</span>
          <span data-when="playing">{t('determinism.proof.stopSound')}</span>
        </button>
        <p className="det-again">
          <Check aria-hidden="true" className="det-again-check" />
          <span>{t('determinism.proof.again')}</span>
        </p>
      </div>
    </div>
  );
};
