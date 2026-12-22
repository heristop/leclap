import { useRef, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { ArrowRight, Braces, Check, FileCode, FileVideo } from '@/presentation/components/icons';
import { CodeLines, PanelBar } from '@/presentation/components/home/code-block';
import type { StageWindow } from '@/presentation/components/home/scroll-progress.logic';
import {
  EVIDENCE_STAGES,
  evidenceBlockWindow,
  evidencePart,
  evidenceStageWindow,
  type EvidenceBlockId,
  type EvidenceStageId,
  ringBox,
} from './evidence-scroll.logic';
import { ScrollCue } from '@/presentation/components/home/scroll-cue';
import { useEvidenceScrub } from './use-evidence-scrub';
import './evidence-scroll.css';

// One pull request, filled in by the scroll: the diff, both captures, the template the agent writes, LeClap's
// render and the clip playing in the description. It is the repo's runnable demo, the shop page in
// examples/agentic-pr-video where Add to cart becomes a button (SHOP-123): the diff lines are that page's real
// markup, and .github/pr-media/site-video-polish holds the rest: its scroll.content.json, trimmed here to the keys it
// shows, and make-media.sh, which records the captures and renders the clip. At rest (the prerender, no JavaScript,
// reduced motion) every piece stands finished and the clip keeps its controls.

const EXAMPLE_URL = 'https://github.com/heristop/leclap/tree/main/examples/agentic-pr-video';

/** The demo page's markup before and after the change, as index.html has it. Never translated. */
const DIFF = [
  { sign: '-', code: '<span class="tiny-add">add to cart</span>' },
  { sign: '+', code: '<button class="add">Add to cart — €24</button>' },
] as const;

const CONTENT = `{
  "ticket": "SHOP-123",
  "summary": "Add to cart becomes a primary button that opens the cart",
  "intro": { "headline": "MAKE ADD TO CART OBVIOUS" },
  "viewports": [{
    "clipSeconds": 4,
    "freeze": { "at": 2.6 }, "hold": 2.6,
    "sides": [
      { "capture": "raw/before.mp4",
        "highlight": { "x": 1776, "y": 36, "w": 220, "h": 84 } },
      { "capture": "raw/after.mp4",
        "highlight": { "x": 1212, "y": 44, "w": 802, "h": 772 } }
    ]
  }]
}`;

const CONTENT_LINES = CONTENT.split('\n').length;

/** The clip's length in seconds (shop-123-scrub.mp4) and its parts: title card, both runs, freeze, closing card. */
const CLIP_LENGTH = 13.4;
const SEGMENTS = [
  { id: 'slate', share: 0.3 },
  { id: 'compare', share: 0.19 },
  { id: 'freeze', share: 0.28 },
  { id: 'card', share: 0.23 },
] as const;

/** Each part's share of the render stage, laid end to end. */
const SEGMENT_WINDOWS: readonly StageWindow[] = SEGMENTS.map((_, index) => {
  const { from, to } = evidenceStageWindow('render');
  const start = SEGMENTS.slice(0, index).reduce((total, { share }) => total + share, 0);

  return { from: from + start * (to - from), to: from + (start + SEGMENTS[index].share) * (to - from) };
});

// The render as it ships since #217: the clip, its looping preview and the description block, in one run.
const COMMAND = 'leclap render evidence-house --content content.json --preview --pr-block github';

/** The changed area of each capture, from content.json's `highlight` (capture pixels, a 2048×1536 recording). */
const HIGHLIGHT = {
  before: { x: 1776, y: 36, w: 220, h: 84 },
  after: { x: 1212, y: 44, w: 802, h: 772 },
} as const;

/** The custom properties that hand an element its scroll window. */
const win = ({ from, to }: StageWindow): CSSProperties => ({ '--a': from, '--b': to }) as CSSProperties;

const blockStyle = (id: EvidenceBlockId): CSSProperties => {
  const { from, to } = evidenceBlockWindow(id);

  return { '--block-from': from, '--block-to': to } as CSSProperties;
};

/** One numbered step: it brightens as its stage begins. */
const Step = ({ stage }: { stage: EvidenceStageId }) => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage' });
  const number = EVIDENCE_STAGES.findIndex(({ id }) => id === stage) + 1;

  return (
    <div className="ev ev-step flex gap-3" style={win(evidencePart(stage, 0, 0.3))}>
      <span
        aria-hidden="true"
        className="relative isolate mt-0.5 grid size-6 shrink-0 place-items-center overflow-hidden rounded-full font-mono text-[0.625rem] font-semibold tabular-nums text-player-fg ring-1 ring-player-fg/25"
      >
        <span className="ev-step-mark brand-gradient absolute inset-0 -z-10" />
        {String(number).padStart(2, '0')}
      </span>
      <div className="min-w-0">
        <h3 className="font-display text-[0.9375rem] font-bold uppercase leading-6 tracking-[0.06em] text-player-fg">
          {t(`flow.steps.${stage}.title`)}
        </h3>
        <p className="text-[0.8125rem] leading-snug text-player-fg/65 text-pretty">{t(`flow.steps.${stage}.body`)}</p>
      </div>
    </div>
  );
};

const Panel = ({ block, className, children }: { block: EvidenceBlockId; className?: string; children: ReactNode }) => (
  <div
    data-ev-block={block}
    style={blockStyle(block)}
    className={cn('flex min-w-0 flex-col gap-3 p-4 sm:p-5 lg:p-4 xl:px-5', className)}
  >
    {children}
  </div>
);

const Diff = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage' });

  return (
    <div className="overflow-hidden rounded-xl bg-player-fg/[0.03] ring-1 ring-player-fg/10">
      <PanelBar icon={<FileCode />} label="demo-shop/index.html" />
      <pre className="whitespace-pre-wrap py-2.5 font-mono text-[0.6875rem] leading-[1.7] text-player-fg/85">
        {DIFF.map(({ sign, code }, index) => (
          <span
            key={sign}
            className={cn(
              'ev ev-wipe flex gap-2 px-3',
              sign === '+' ? 'bg-success/12 text-player-fg' : 'bg-secondary-400/12 text-player-fg/70'
            )}
            style={win(evidencePart('diff', 0.2 + index * 0.25, 0.6 + index * 0.25))}
          >
            <span aria-hidden="true" className={sign === '+' ? 'text-success' : 'text-secondary-300'}>
              {sign}
            </span>
            <span className="min-w-0 break-all">{code}</span>
          </span>
        ))}
      </pre>
      <p
        className="ev ev-stamp mx-3 mb-3 inline-flex items-center gap-1.5 rounded-md bg-accent-400/15 px-2 py-1 text-[0.75rem] font-medium text-accent-300 [&_svg]:size-3.5"
        style={win(evidencePart('diff', 0.75, 1))}
      >
        <FileVideo aria-hidden="true" />
        {t('flow.pr.required')}
      </p>
    </div>
  );
};

const Captures = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage' });

  return (
    <div className="grid grid-cols-2 gap-3">
      {(['before', 'after'] as const).map((side, index) => (
        <figure
          key={side}
          data-side={side}
          className={cn('ev m-0', side === 'before' ? 'ev-capture-before' : 'ev-capture-after')}
          style={win(evidencePart('capture', 0.25 + index * 0.2, 0.75 + index * 0.2))}
        >
          <div className="relative aspect-4/3 overflow-hidden rounded-lg bg-player-ink ring-1 ring-player-fg/15">
            <img
              // The recordings' frames at their freeze moment (the trust section's stills): the after one shows
              // the cart drawer fully open, where content.json's highlight, and so the ring, sits.
              src={`/videos/home/evidence/shop-123-capture-${side}.webp`}
              alt={t(`flow.pr.${side}Alt`)}
              width={640}
              height={480}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 size-full object-cover"
            />
            <span
              aria-hidden="true"
              className="ev ev-check absolute rounded-[3px] ring-[1.5px] ring-inset ring-[var(--side-hue)] shadow-[0_0_0_1px_color-mix(in_oklch,var(--color-player-ink)_60%,transparent)]"
              style={{
                ...ringBox(HIGHLIGHT[side]),
                ...win(evidencePart('capture', 0.8 + index * 0.08, 0.95 + index * 0.05)),
              }}
            />
            <span className="absolute left-1 top-1 inline-flex items-center rounded-full bg-[color-mix(in_oklch,var(--color-player-ink)_80%,transparent)] px-1.5 font-mono text-[8px] font-semibold uppercase leading-[14px] tracking-[0.08em] text-[var(--side-hue)] ring-1 ring-inset ring-[color-mix(in_oklch,var(--side-hue)_40%,transparent)]">
              {t(`flow.pr.${side}`)}
            </span>
          </div>
          <figcaption className="mt-1.5 truncate font-mono text-[0.625rem] leading-4 text-player-fg/50">
            {t(side === 'before' ? 'flow.pr.mergeBase' : 'flow.pr.branch')}
          </figcaption>
        </figure>
      ))}
    </div>
  );
};

const Template = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage' });
  const { from, to } = evidenceStageWindow('template');
  const slot = (to - from) / (CONTENT_LINES + 3);

  return (
    <div className="flex-1 overflow-hidden rounded-xl bg-player-fg/[0.03] ring-1 ring-player-fg/10">
      <PanelBar icon={<Braces />} label="content.json" />
      <CodeLines
        code={CONTENT}
        language="json"
        ariaLabel={t('flow.pr.templateAria')}
        numbered
        className="py-3 text-[0.6875rem] leading-[1.65] sm:text-[0.6875rem]"
        lineProps={(index) => ({
          className: 'ev ev-line',
          style: win({ from: from + index * slot, to: from + (index + 4) * slot }),
        })}
      />
    </div>
  );
};

/** The clip's four parts, drawn as the render runs, with the playhead sweeping them. */
const Render = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage' });
  const sweep = evidencePart('render', 0.1, 1);

  return (
    <div className="font-mono text-[0.6875rem]">
      <p className="ev ev-rise truncate text-player-fg/55" style={win(evidencePart('render', 0, 0.25))}>
        <span aria-hidden="true" className="pr-2 text-player-fg/35">
          $
        </span>
        <span className="text-secondary-300">npx</span> {COMMAND}
      </p>
      <div role="img" aria-label={t('flow.pr.timelineLabel')} className="relative mt-2.5 flex h-7 gap-0.5">
        {SEGMENTS.map(({ id, share }, index) => (
          <span
            key={id}
            className={cn(
              'ev ev-segment flex min-w-0 items-center rounded-sm px-1.5 text-[0.625rem]',
              id === 'compare' || id === 'freeze'
                ? 'bg-brand-400/25 text-brand-200'
                : 'bg-player-fg/10 text-player-fg/75'
            )}
            style={{ flexGrow: share, flexBasis: 0, ...win(SEGMENT_WINDOWS[index]) }}
          >
            <span className="truncate">{t(`flow.pr.segments.${id}`)}</span>
          </span>
        ))}
        <span className="ev ev-playhead evidence-playhead" style={win(sweep)} />
      </div>
    </div>
  );
};

const Player = ({ video, scrubbed }: { video: RefObject<HTMLVideoElement | null>; scrubbed: boolean }) => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage' });

  return (
    <figure className="m-0">
      {/* The screen stands from the first frame, an empty monitor waiting for the render; only the picture inside
          it is written in, so the description never shows a caption under nothing. */}
      <div className="relative aspect-video overflow-hidden rounded-xl bg-player-fg/[0.04] shadow-lg shadow-black/40 ring-1 ring-player-fg/15">
        <span aria-hidden="true" className="evidence-screen absolute inset-0" />
        <div className="ev ev-player absolute inset-0 bg-player-ink" style={win(evidencePart('render', 0.15, 1))}>
          <video
            ref={video}
            src="/videos/home/evidence/shop-123-scrub.mp4"
            poster="/videos/home/evidence/shop-123-scrub.webp"
            aria-label={t('flow.pr.clipLabel')}
            width={960}
            height={540}
            muted
            playsInline
            preload="none"
            controls={!scrubbed}
            className="absolute inset-0 size-full object-cover"
          />
        </div>
      </div>
      <figcaption className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[0.625rem] text-player-fg/55">
        <span className="truncate">leclap-shop-123-evidence.mp4</span>
        <span className="tabular-nums">{CLIP_LENGTH.toFixed(1)} s</span>
        {(['validated', 'inline'] as const).map((id, index) => (
          <span
            key={id}
            className="ev ev-check inline-flex items-center gap-1 text-success [&_svg]:size-3"
            style={win(evidencePart('play', 0.5 + index * 0.2, 0.75 + index * 0.2))}
          >
            <Check aria-hidden="true" />
            {t(`flow.pr.${id}`)}
          </span>
        ))}
      </figcaption>
    </figure>
  );
};

/** The pull request's header: what any code host shows above a description, kept generic. */
const PrHeader = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage' });

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-player-fg/10 px-4 py-3 sm:px-5">
      <span className="inline-flex items-center gap-1.5 rounded-full bg-success/20 px-2.5 py-0.5 text-[0.75rem] font-semibold text-success">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
        {t('flow.pr.open')}
      </span>
      <p className="min-w-0 font-display text-base font-bold uppercase leading-tight tracking-[0.03em] text-player-fg sm:text-lg">
        Make add to cart obvious <span className="font-mono text-sm font-normal text-player-fg/45">SHOP-123</span>
      </p>
      <p className="font-mono text-[0.6875rem] text-player-fg/50 sm:ml-auto">
        feat/cart-button <ArrowRight aria-hidden="true" className="inline size-3 align-[-2px]" /> main
      </p>
    </div>
  );
};

export const EvidenceScroll = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage' });
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const driver = useEvidenceScrub(rootRef, videoRef, CLIP_LENGTH);

  return (
    <div
      ref={rootRef}
      className="evidence"
      {...(driver && { 'data-scrub': driver })}
      role="group"
      aria-label={t('flow.aria')}
    >
      <div className="evidence-track">
        <div className="evidence-stage">
          <div className="evidence-canvas relative isolate">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-6 -z-10 rounded-[2.5rem] bg-linear-to-tr from-secondary-400/14 via-brand-400/6 to-brand-500/16 blur-2xl"
            />
            <div className="overflow-hidden rounded-2xl bg-player-ink text-player-fg shadow-xl shadow-brand-900/15 ring-1 ring-foreground/10">
              <PrHeader />
              <div className="grid lg:grid-cols-[minmax(0,0.9fr)_minmax(0,0.95fr)_minmax(0,1.4fr)]">
                <div className="flex min-w-0 flex-col lg:border-r lg:border-player-fg/10">
                  <Panel block="diff">
                    <Step stage="diff" />
                    <Diff />
                  </Panel>
                  <Panel block="capture" className="border-t border-player-fg/10">
                    <Step stage="capture" />
                    <Captures />
                  </Panel>
                </div>
                <Panel block="template" className="border-t border-player-fg/10 lg:border-t-0 lg:border-r">
                  <Step stage="template" />
                  <Template />
                </Panel>
                <Panel block="render" className="border-t border-player-fg/10 lg:border-t-0">
                  <p className="font-mono text-[0.625rem] font-semibold uppercase tracking-[0.14em] text-player-fg/45">
                    {t('flow.pr.description')}
                  </p>
                  <Step stage="render" />
                  <Render />
                  <Step stage="play" />
                  <Player video={videoRef} scrubbed={driver !== null} />
                </Panel>
              </div>
            </div>
          </div>
          <ScrollCue />
        </div>
      </div>
      <p className="mx-auto mt-5 max-w-2xl text-center text-sm leading-relaxed text-muted-foreground text-balance">
        {t('flow.caption')}{' '}
        <a
          href={EXAMPLE_URL}
          className="inline-flex items-center gap-1 text-brand-700 underline underline-offset-4 hover:text-foreground dark:text-brand-300 [&_svg]:size-3.5"
        >
          {t('flow.exampleLink')}
          <ArrowRight aria-hidden="true" />
        </a>
      </p>
    </div>
  );
};
