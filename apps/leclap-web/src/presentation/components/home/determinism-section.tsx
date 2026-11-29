import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { Check } from '@/presentation/components/icons';
import { PillarSection } from './pillar-section';
import { Settle } from './settle';
import './determinism-twin.css';

const ITEMS = ['review', 'test', 'free'] as const;

// The proof is the concept moment's landscape render of examples/motion-design/formats.json: rendered with the CLI,
// then rendered again, both outputs gave this digest (its first 12 hex characters), and the frame is that render's
// own at 1.6 s (public/images/concept/).
const DIGEST = '20063d6c07d1';
const FRAME = '/images/concept/formats-landscape.webp';

/** One render of the sample: its frame, then its fingerprint, one character per cell. */
const RenderCard = ({
  label,
  fingerprint,
  second = false,
}: {
  label: string;
  fingerprint: string;
  second?: boolean;
}) => (
  <figure
    className={cn('twin-card min-w-0 rounded-2xl bg-player-ink p-3 ring-1 ring-foreground/10', second && 'twin-second')}
  >
    <img
      src={FRAME}
      alt=""
      width={960}
      height={540}
      loading="lazy"
      decoding="async"
      className="aspect-video w-full rounded-lg object-cover"
    />
    <figcaption className="mt-3 flex items-baseline justify-between gap-3 px-1 pb-1 font-mono text-xs text-player-fg/60">
      <span>{label}</span>
      <span className="sr-only">{`${fingerprint}: ${DIGEST}`}</span>
      <span aria-hidden="true" className="flex items-baseline gap-1.5">
        <span className="text-player-fg/40">{fingerprint}</span>
        <span className="flex text-sm text-player-fg">
          {DIGEST.split('').map((char, index) => (
            <span key={index} className="twin-char tabular-nums" style={{ '--i': index } as CSSProperties}>
              {char}
            </span>
          ))}
        </span>
      </span>
    </figcaption>
  </figure>
);

/**
 * Deterministic, said plainly: the same template rendered twice gives the same file. Two renders of one sample
 * stand side by side; as the pair scrolls in, the second slides up to the first and its fingerprint locks in
 * character by character until a badge says they are identical (determinism-twin.css). Then three reasons it
 * matters, in words, and the two CLI commands as a footnote for the engineers.
 */
export const DeterminismSection = () => {
  const { t } = useTranslation('home');

  return (
    <PillarSection
      id="deterministic"
      eyebrow={t('determinism.eyebrow')}
      title={t('determinism.title')}
      subtitle={t('determinism.subtitle')}
      intro={
        <div className="grid gap-14">
          <div className="twin relative mx-auto grid w-full max-w-4xl gap-4 sm:grid-cols-2 sm:gap-6">
            <RenderCard label={t('determinism.twin.first')} fingerprint={t('determinism.twin.fingerprint')} />
            <RenderCard label={t('determinism.twin.second')} fingerprint={t('determinism.twin.fingerprint')} second />
            <p className="twin-badge absolute left-1/2 top-1/2 z-10 inline-flex -translate-x-1/2 -translate-y-1/2 sm:translate-y-0 items-center gap-1.5 rounded-full bg-[var(--color-success)] px-4 py-2 text-xs font-semibold uppercase tracking-[0.12em] whitespace-nowrap text-player-ink shadow-lg ring-4 ring-background sm:top-[42%] [&_svg]:size-3.5">
              <Check aria-hidden="true" />
              {t('determinism.twin.same')}
            </p>
          </div>

          <ul className="grid gap-8 sm:grid-cols-3 sm:gap-10">
            {ITEMS.map((id, index) => (
              <li key={id}>
                <Settle step={index} className="border-t border-divider pt-6">
                  <h3 className="font-display text-xl font-bold uppercase leading-tight tracking-[0.02em]">
                    {t(`determinism.items.${id}.title`)}
                  </h3>
                  <p className="mt-2 leading-relaxed text-gray-400 text-pretty">{t(`determinism.items.${id}.body`)}</p>
                </Settle>
              </li>
            ))}
          </ul>

          <dl
            aria-label={t('determinism.commandsLabel')}
            className="mx-auto grid max-w-3xl gap-1.5 text-center text-sm leading-relaxed text-muted-foreground"
          >
            <div>
              <dt className="inline font-mono text-foreground">leclap render --manifest</dt>{' '}
              <dd className="inline">{t('determinism.footnote.record')}</dd>
            </div>
            <div>
              <dt className="inline font-mono text-foreground">leclap verify --rerender</dt>{' '}
              <dd className="inline">{t('determinism.footnote.check')}</dd>
            </div>
            <div>
              <dd className="inline">
                {t('determinism.footnote.platform')}{' '}
                <a
                  href="/doc/engine"
                  className="text-brand-700 underline underline-offset-4 hover:text-foreground dark:text-brand-300"
                >
                  {t('determinism.footnote.link')}
                </a>
              </dd>
            </div>
          </dl>
        </div>
      }
    />
  );
};
