import type { CSSProperties, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { SCROLL_CUE_TRACK, ScrollCue } from '@/presentation/components/home/scroll-cue';
import { cn } from '@/lib/utils';
import { Check, XCircle } from '@/presentation/components/icons';
import { TRUST_PROOF, digestGroups, widthShare } from './evidence-trust.logic';
import './evidence-trust.css';

type TrustId = 'real' | 'validated' | 'deterministic' | 'tokens';

const MONO_LABEL = 'font-mono text-[0.6875rem] uppercase tracking-[0.12em] text-player-fg/55';

/** An index into the scroll ranges of evidence-trust.css, one step per item. */
const step = (index: number) => ({ '--i': index }) as CSSProperties;

/** The two recordings the clip is cut from, each with the hash of its file. They develop like a print. */
const Captures = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage.trust.proof' });

  return (
    <div className="grid grid-cols-2 gap-3">
      {TRUST_PROOF.captures.map(({ side, file, digest }, index) => (
        <figure key={side} className="m-0 grid min-w-0 gap-2">
          <div
            className={cn(
              'overflow-clip rounded-md bg-player-fg/5 ring-2',
              side === 'before' ? 'ring-secondary-300' : 'ring-brand-300'
            )}
          >
            <img
              src={`/videos/home/evidence/shop-123-capture-${side}.webp`}
              alt={t(`real.${side}Alt`)}
              width={480}
              height={270}
              loading="lazy"
              decoding="async"
              className="tr-develop aspect-video w-full object-cover"
              style={step(index)}
            />
          </div>
          <figcaption className="grid min-w-0 gap-0.5 font-mono text-[0.6875rem] leading-4">
            <span className="flex items-baseline gap-1.5">
              <span
                className={cn(
                  'font-semibold uppercase tracking-[0.12em]',
                  side === 'before' ? 'text-secondary-300' : 'text-brand-300'
                )}
              >
                {t(`real.${side}`)}
              </span>
              <span className="truncate text-player-fg/75">{file}</span>
            </span>
            <span className="tr-hash truncate text-player-fg/45" style={step(index)}>
              <span className="sr-only">sha256 </span>
              {digest.slice(0, 12)}…{digest.slice(-4)}
            </span>
          </figcaption>
        </figure>
      ))}
    </div>
  );
};

/** The pane's description, measured line by line against its 592 px box; then the draft that would not fit. */
const Measure = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage.trust.proof' });
  const { box, maxLines, shipped, draft } = TRUST_PROOF.copy;

  return (
    <div className="grid gap-3">
      <p className={cn(MONO_LABEL, 'flex items-center justify-between gap-3')}>
        <span>
          {t('validated.box')}{' '}
          <span className="tabular-nums normal-case tracking-normal text-player-fg/75">{box} px</span>
        </span>
        <span className="tr-verdict flex items-center gap-1.5 normal-case tracking-normal text-success [&_svg]:size-3.5">
          <Check aria-hidden="true" />
          {t('validated.lines', { count: shipped.length, max: maxLines })}
        </span>
      </p>
      <ol aria-label={t('validated.shipped')} className="grid gap-2.5">
        {shipped.map(({ text, px }, index) => (
          <li key={text} className="grid gap-1">
            <span className="text-[0.8125rem] leading-snug text-player-fg/90 text-pretty">{text}</span>
            <span className="flex items-center gap-2.5">
              <span className="relative h-1.5 flex-1 overflow-clip rounded-full bg-player-fg/10">
                <span
                  aria-hidden="true"
                  className="tr-bar absolute inset-y-0 left-0 w-full origin-left rounded-full bg-brand-300"
                  style={{ ...step(index), '--share': widthShare(px, box) } as CSSProperties}
                />
              </span>
              <span className="w-14 shrink-0 text-right font-mono text-[0.6875rem] tabular-nums text-player-fg/75">
                {px} px
              </span>
            </span>
          </li>
        ))}
      </ol>
      <p className="tr-refuse grid gap-1 border-t border-player-fg/10 pt-3">
        <span className={MONO_LABEL}>{t('validated.draft')}</span>
        <span className="flex items-start gap-1.5 font-mono text-[0.6875rem] leading-4 text-secondary-300 [&_svg]:mt-px [&_svg]:size-3.5 [&_svg]:shrink-0">
          <XCircle aria-hidden="true" />
          Overflow: {draft.message}
        </span>
      </p>
    </div>
  );
};

/** One digest as two rows of four groups; the groups lock in one after another, and then turn green. */
const DigestRow = ({ label, digest, locks }: { label: string; digest: string; locks: boolean }) => (
  <div className="grid gap-1">
    <dt className={MONO_LABEL}>{label}</dt>
    <dd className="m-0">
      <span className="sr-only">{digest}</span>
      <span
        aria-hidden="true"
        className="tr-agree grid grid-cols-[repeat(4,max-content)] gap-x-3 font-mono text-[0.8125rem] leading-5 tabular-nums sm:text-sm"
      >
        {digestGroups(digest).map((group, index) => (
          <span key={index} className={cn(locks && 'tr-lock')} style={step(index)}>
            {group}
          </span>
        ))}
      </span>
    </dd>
  </div>
);

/** The digest the render wrote in its manifest, and the hash of the file it delivered: the same 64 characters. */
const Digests = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage.trust.proof' });
  const { file, manifestDigest, fileDigest } = TRUST_PROOF.render;

  return (
    <div className="grid gap-3">
      <dl className="grid gap-3">
        <DigestRow label={t('deterministic.manifest')} digest={manifestDigest} locks={false} />
        <DigestRow label={t('deterministic.file', { file })} digest={fileDigest} locks />
      </dl>
      <p className="tr-match inline-flex items-center gap-1.5 justify-self-start rounded-full bg-success px-2.5 py-0.5 text-xs font-semibold text-player-ink [&_svg]:size-3.5">
        <Check aria-hidden="true" />
        {t('deterministic.match')}
      </p>
    </div>
  );
};

/** The render, frame by frame, against the model's meter: the frames run to 369 and the tokens stay at zero. */
const Meter = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage.trust.proof' });
  const { frames, tokens } = TRUST_PROOF.render;

  return (
    <div className="grid gap-4">
      <div className="flex items-end justify-between gap-4">
        <p className="grid gap-1">
          <span className={MONO_LABEL}>{t('tokens.tokens')}</span>
          <span className="font-display text-5xl font-bold leading-none tabular-nums text-success">{tokens}</span>
        </p>
        <p className="grid justify-items-end gap-1 text-right">
          <span className={MONO_LABEL}>{t('tokens.frames')}</span>
          <span className="font-mono text-sm tabular-nums text-player-fg">
            <span className="sr-only">{frames}</span>
            <span
              aria-hidden="true"
              className="tr-count inline-block min-w-[3ch] text-right"
              style={{ '--frames-total': frames } as CSSProperties}
            />
            <span className="text-player-fg/45"> / {frames}</span>
          </span>
        </p>
      </div>
      <div aria-hidden="true" className="relative h-2 overflow-clip rounded-full bg-player-fg/10">
        <span className="tr-fill absolute inset-0 origin-left rounded-full brand-gradient" />
        <span className="tr-strip absolute inset-0" />
      </div>
      <p className="font-mono text-[0.6875rem] text-player-fg/55">{t('tokens.note')}</p>
    </div>
  );
};

const PROOF: Record<TrustId, () => ReactNode> = {
  real: Captures,
  validated: Measure,
  deterministic: Digests,
  tokens: Meter,
};

const TRUST: readonly TrustId[] = ['real', 'validated', 'deterministic', 'tokens'];

/**
 * Why a reviewer can rely on the clip, each claim with its proof beside it: the two recordings and their hashes,
 * the description measured against its box and the longer draft refused, the manifest's digest beside the file's,
 * and a render meter whose frames run to 369 while the model tokens stay at zero. Every value is real
 * (evidence-trust.logic.ts records where each comes from). Each instrument plays as its card rises, scrubbed by the
 * scroll both ways (evidence-trust.css), and stands finished at rest, in the prerender and under reduced motion.
 */
export const EvidenceTrust = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage.trust' });

  return (
    <div className="grid gap-12">
      <div className={SCROLL_CUE_TRACK}>
        <ScrollCue variant="track" />
        <ul className="grid gap-x-6 gap-y-12 md:grid-cols-2 md:gap-y-14">
          {TRUST.map((id) => {
            const Proof = PROOF[id];

            return (
              <li key={id} className="tr-card grid content-start gap-5 md:row-span-2 md:grid-rows-subgrid">
                <div className="grid content-center rounded-2xl bg-player-ink p-5 text-player-fg shadow-lg shadow-brand-900/10 ring-1 ring-foreground/10 sm:p-6">
                  <Proof />
                </div>
                <div className="px-1">
                  <h3 className="font-display text-xl font-bold uppercase leading-tight tracking-[0.02em]">
                    {t(`items.${id}.title`)}
                  </h3>
                  <p className="mt-2 max-w-md leading-relaxed text-gray-400 text-pretty">{t(`items.${id}.body`)}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      <p className="max-w-2xl border-t border-divider pt-6 text-sm leading-relaxed text-muted-foreground">
        {t('boundary')}
      </p>
    </div>
  );
};
