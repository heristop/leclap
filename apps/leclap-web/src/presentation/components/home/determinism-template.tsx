import { useEffect, useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { cn } from '@/lib/utils';
import { FileCode, Lock } from '@/presentation/components/icons';
import { anchoredScrollTarget, scrollToRows } from '@/presentation/components/showcase/use-section-follow';
import { CodeLines, PanelBar, type LineProps } from './code-block';
import {
  EXCERPT,
  LINES,
  densestSpan,
  litLines,
  litWeight,
  musicLevel,
  slotChips,
  type LitRow,
} from './determinism-excerpt.logic';
import { DETERMINISM_RUNS } from './determinism-runs.logic';
import { BEATS, type Beat, type StageState } from './determinism-stage.logic';
import '../template-line.css';

/** The beat a line belongs to, the first one in the tour that lights it; the runs' beats only light values. */
const TOUR = BEATS.filter((beat) => beat !== 'inputs' && beat !== 'change' && beat !== 'again');
const beatOfLine = (index: number): Beat | undefined => TOUR.find((beat) => litLines(beat).includes(index));
/** The line a keyboard reaches a beat by: the first it lights. */
const isEntry = (index: number, beat: Beat) => litLines(beat)[0] === index;

/** The lit lines as the panel lays them out (a slot line is two rows tall, a long one wraps), top to bottom. */
const litRows = (region: HTMLElement, lit: readonly number[]): LitRow[] => {
  const rows = region.getElementsByTagName('code').item(0)?.children;

  return lit.map((index) => {
    const box = rows?.item(index)?.getBoundingClientRect();

    return { top: box?.top ?? 0, bottom: box?.bottom ?? 0, weight: litWeight(index) };
  });
};

/** The values the three runs put in a line's slots. All three are in the page; the stylesheet shows the run on show
 * (`data-run` on the stage, run 1 at rest), so the values swap with the frame, with a small flip. */
const SlotValues = ({ line }: { line: string }) => (
  <span className="det-value">
    {DETERMINISM_RUNS.map((run) => (
      <span key={run.run} className="det-value-run" data-run={run.run}>
        {slotChips(line, run).map((chip, index) => (
          <span key={index} className="det-chip">
            {chip.swatch && <span aria-hidden="true" className="det-swatch" style={{ backgroundColor: chip.swatch }} />}
            {chip.text}
          </span>
        ))}
      </span>
    ))}
  </span>
);

/** The music level a line sets, as a small meter: full on the cards, a quarter under the talk, where the voice
 * ducks it further. */
const Level = ({ level }: { level: number }) => (
  <span className="det-level" aria-hidden="true" style={{ '--level': level } as CSSProperties}>
    <span className="det-level-fill" />
  </span>
);

/**
 * your-clip.json as a screen, the template the frame is a render of. The part on show is lit the showcase's way
 * (template-line.css), and when the stage pins the screen holds a fixed height and follows the lit lines, a third of
 * the way down (the showcase's follow, use-section-follow.ts), so a jump lands with the right lines in place. A beat
 * whose lines are spread further than the screen is tall lands on the stretch that says the most, the lines a run's
 * values fill first (determinism-excerpt.logic.ts densestSpan). Every
 * line of a part answers a press with its beat; the first line of each part is the keyboard's way in. Slot lines
 * carry the run's values after them; music lines carry their level. When the inputs swap, the structure locks: only
 * the values change.
 */
export const DeterminismTemplate = ({
  state,
  following,
  onBeat,
}: {
  state: StageState | null;
  following: boolean;
  onBeat: (beat: Beat) => void;
}) => {
  const { t } = useTranslation('home');
  const reduced = useReducedMotion();
  const scroller = useRef<HTMLDivElement>(null);
  const beat = state?.beat;
  const lit = beat ? litLines(beat) : [];

  useEffect(() => {
    const region = scroller.current;

    if (!following || !region || !beat) return () => {};

    const frame = requestAnimationFrame(() => {
      const lines = litLines(beat);
      const rows = litRows(region, lines);
      // The follow keeps a line above the lit ones in view: a row less of room.
      const row = Number.parseFloat(getComputedStyle(region.querySelector('pre') ?? region).lineHeight) || 20;
      const span = densestSpan(rows, region.clientHeight - row);

      if (!span) return;

      scrollToRows(region, lines[span.first] ?? 0, lines[span.last] ?? 0, !reduced, anchoredScrollTarget);
    });

    return () => {
      cancelAnimationFrame(frame);
    };
  }, [following, beat, reduced]);

  const lineProps = (index: number): LineProps => {
    const beat = beatOfLine(index);
    const shared = {
      'data-line': String(index + 1),
      className: cn(beat && 'template-source-line-seek', lit.includes(index) && 'template-source-line-lit'),
    };

    if (!beat) return shared;

    const press = () => {
      onBeat(beat);
    };

    if (!isEntry(index, beat)) return { ...shared, onClick: press };

    return {
      ...shared,
      onClick: press,
      role: 'button',
      tabIndex: 0,
      'aria-label': t('determinism.proof.showBeat', { beat: t(`determinism.beats.${beat}`) }),
      'aria-pressed': lit.includes(index),
      onKeyDown: (event: KeyboardEvent<HTMLSpanElement>) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;

        event.preventDefault();
        press();
      },
    };
  };

  const lineAfter = (index: number) => {
    const line = LINES[index] ?? '';
    const level = musicLevel(line);

    if (level !== null && !line.includes('{{')) return <Level level={level} />;

    if (!line.includes('{{')) return null;

    return (
      <>
        {level !== null && <Level level={level} />}
        <SlotValues line={line} />
      </>
    );
  };

  return (
    <figure className="det-file template-source">
      <figcaption>
        <PanelBar
          icon={<FileCode aria-hidden="true" />}
          label="your-clip.json"
          detail={
            <span className="det-locked">
              <Lock aria-hidden="true" />
              {t('determinism.proof.locked')}
            </span>
          }
          className="det-file-bar"
        />
      </figcaption>
      <div ref={scroller} className="det-scroller">
        <CodeLines
          code={EXCERPT}
          language="json"
          ariaLabel={t('determinism.proof.templateLabel')}
          numbered
          lineProps={lineProps}
          lineAfter={lineAfter}
          className="det-code"
        />
      </div>
    </figure>
  );
};
