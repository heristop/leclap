import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { ArrowRight, Check, Copy as CopyIcon } from '@/presentation/components/icons';
import { Button } from '@/presentation/components/ui';
import { useCopyFlash } from '@/presentation/components/doc/use-copy-flash';
import { frameAt, scheduleScript, type Frame, type Row, type ScriptLine } from './agent-terminal.logic';
import { AGENT_COMMANDS, AGENT_TEASER, agentScript, type AgentWords } from './agent-terminal.script';
import { PillarSection } from './pillar-section';
import { ScrollCue } from './scroll-cue';
import { STAGE_TALL, STAGE_WIDE } from './stage-queries';
import { useAgentTerminal } from './use-agent-terminal';
import { useScrollDriver } from './use-scroll-driver';
import './agent-terminal.css';

/** The share of the scroll the session takes; the rest holds the finished session while the preview plays. */
const SCRIPT_END = 0.82;

const TONES = {
  ok: 'text-success',
  muted: 'text-player-fg/50',
  warn: 'text-warning',
  error: 'text-error',
  brand: 'text-brand-300',
} as const;

const STATUS = {
  ok: { glyph: '✓', tone: 'text-success' },
  warn: { glyph: '!', tone: 'text-warning' },
  error: { glyph: '✗', tone: 'text-error' },
} as const;

const Caret = () => <span aria-hidden="true" className="agt-caret" />;

const ToolRow = ({ row }: { row: Row & { line: Extract<ScriptLine, { kind: 'tool' }> } }) => {
  const { line, typing } = row;
  const status = STATUS[line.status];

  return (
    <div className="agt-row agt-tool">
      <p className="flex items-baseline gap-2.5">
        <span className={cn('w-3 shrink-0 text-center', typing ? 'agt-spin text-brand-300' : status.tone)}>
          {typing ? '◐' : status.glyph}
        </span>
        <span className="text-player-fg">
          leclap<span className="text-player-fg/35">.</span>
          {line.name}
        </span>
        {typing ? null : <span className="ml-auto pl-3 tabular-nums text-player-fg/35">{line.ms} ms</span>}
      </p>
      {typing ? null : (
        <p className={cn('agt-result pl-[1.375rem] [overflow-wrap:anywhere]', TONES[line.status])}>
          <span aria-hidden="true" className="pr-2 text-player-fg/25">
            └
          </span>
          {line.result}
        </p>
      )}
    </div>
  );
};

/** One line of the session as far as it has got. */
const SessionRow = ({ row }: { row: Row }) => {
  const { line, text, typing } = row;

  if (line.kind === 'command') {
    return (
      <p className="agt-row flex">
        <span className="shrink-0 pr-2.5 text-player-fg/35">$</span>
        <span className="[overflow-wrap:anywhere] text-player-fg">
          {text}
          {typing ? <Caret /> : null}
        </span>
      </p>
    );
  }

  if (line.kind === 'prompt') {
    return (
      <p className="agt-row agt-prompt">
        <span className="shrink-0 pr-2.5 text-brand-300">›</span>
        <span className="[overflow-wrap:anywhere] text-player-fg">
          {text}
          {typing ? <Caret /> : null}
        </span>
      </p>
    );
  }

  if (line.kind === 'tool') return <ToolRow row={{ ...row, line }} />;

  if (line.kind === 'note') {
    return (
      <p className="agt-row flex text-player-fg/70">
        <span className="shrink-0 pr-2.5 text-accent-300">●</span>
        {text}
      </p>
    );
  }

  return <p className={cn('agt-row', TONES[line.tone ?? 'muted'])}>{text}</p>;
};

/** Copies the two setup commands: the part of the session a visitor runs themselves. */
const CopyCommands = ({ label, copied: copiedLabel }: { label: string; copied: string }) => {
  const { copied, copy } = useCopyFlash();

  return (
    <>
      <button
        type="button"
        onClick={() => {
          copy(AGENT_COMMANDS.join('\n'));
        }}
        className={cn(
          'relative grid min-h-11 grid-flow-col place-items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-mono text-xs transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300 sm:min-h-9',
          copied ? 'text-success' : 'text-player-fg/60 hover:bg-player-fg/10 hover:text-player-fg'
        )}
      >
        {copied ? <Check aria-hidden="true" className="size-3.5 pop-in" /> : <CopyIcon aria-hidden="true" size={14} />}
        {copied ? copiedLabel : label}
      </button>
      <span role="status" className="sr-only">
        {copied ? copiedLabel : ''}
      </span>
    </>
  );
};

/** The render as the agent's client shows it: nothing yet, the render's progress, then the video it wrote. */
const Preview = ({ frame, autoplay }: { frame: Frame; autoplay: boolean }) => {
  const { t } = useTranslation('home', { keyPrefix: 'agentTerminal.preview' });
  const video = useRef<HTMLVideoElement>(null);
  const ready = frame.phase === 'ready';

  useEffect(() => {
    const element = video.current;

    if (!element) return;

    if (ready && autoplay) {
      element.play().catch(() => {});

      return;
    }

    element.pause();

    if (!ready) element.currentTime = 0;
  }, [ready, autoplay]);

  return (
    <figure className="agt-preview" data-phase={frame.phase} style={{ '--render': frame.render } as CSSProperties}>
      <div className="agt-screen">
        <video
          ref={video}
          muted
          loop
          playsInline
          controls={ready && !autoplay}
          preload="metadata"
          poster={AGENT_TEASER.poster}
          aria-label={t('video')}
          className="agt-video"
        >
          <source src={AGENT_TEASER.webm} type="video/webm" />
          <source src={AGENT_TEASER.mp4} type="video/mp4" />
        </video>
        <div aria-hidden="true" className="agt-veil">
          <span className="agt-veil-label">{frame.phase === 'idle' ? t('waiting') : t('rendering')}</span>
          <span className="agt-bar">
            <span className="agt-bar-fill" />
          </span>
          <span className="tabular-nums text-player-fg/45">{Math.round(frame.render * 100)}%</span>
        </div>
      </div>
      <figcaption className="agt-file">
        <span className={cn('size-1.5 rounded-full', ready ? 'bg-success' : 'bg-muted-foreground/40')} />
        output.mp4
        <span className="text-muted-foreground/70">· 720×1280 · 6 s</span>
      </figcaption>
    </figure>
  );
};

/**
 * The quick start, as a session: an agent client in a terminal, from `init` and `install` to a prompt, the real
 * MCP tool calls it made (a font id rejected, two headlines held too short, then a clean pass and a render), and the
 * video it rendered, playing beside it. Every line is the recorded run's (agent-terminal.script.ts). Where the
 * window holds it and motion is allowed, the stage pins and the scroll is the session's playhead; anywhere else
 * (a phone, a short window, reduced motion, the prerender) it stands finished. The animated session is hidden from
 * assistive tech, which reads the whole transcript instead.
 */
export const AgentTerminalSection = () => {
  const { t } = useTranslation('home', { keyPrefix: 'agentTerminal' });
  const reduced = useReducedMotion();
  const driven = useScrollDriver() !== null;
  const wide = useMediaQuery(STAGE_WIDE);
  const tall = useMediaQuery(STAGE_TALL);
  const pinned = driven && wide && tall;
  const root = useRef<HTMLDivElement>(null);
  const progress = useAgentTerminal(root, pinned);
  const body = useRef<HTMLDivElement>(null);

  const words: AgentWords = {
    prompt: t('words.prompt'),
    schema: t('words.schema'),
    draft: t('words.draft'),
    fixFont: t('words.fixFont'),
    holdLonger: t('words.holdLonger'),
    done: t('words.done'),
  };
  const script = agentScript(words);
  const frame = frameAt(scheduleScript(script, SCRIPT_END), progress);
  const finished = frameAt(scheduleScript(script, SCRIPT_END), 1);
  const lastRow = frame.rows.at(-1);
  const tail = `${frame.rows.length}:${lastRow?.text.length ?? 0}:${String(lastRow?.typing)}`;

  // The session fills from the top like a real terminal, then keeps its newest line in view.
  useLayoutEffect(() => {
    const element = body.current;

    if (element) element.scrollTop = element.scrollHeight;
  }, [tail]);

  return (
    <PillarSection
      id="quick-start"
      title={t('title')}
      subtitle={t('subtitle')}
      intro={
        <div ref={root} className="agt" {...(pinned ? { 'data-pinned': '' } : {})}>
          <div className="agt-track">
            <div className="agt-stage" style={pinned ? ({ '--p': progress } as CSSProperties) : undefined}>
              <ScrollCue />
              <div className="agt-grid">
                <figure
                  aria-label={t('label')}
                  className="agt-terminal overflow-hidden rounded-2xl bg-player-ink text-left text-player-fg shadow-2xl shadow-brand-950/20 ring-1 ring-foreground/10 selection:bg-brand-500/45 dark:ring-player-fg/10"
                >
                  <div className="flex items-center gap-3 border-b border-player-fg/10 py-2 pr-2 pl-4 sm:pr-3">
                    <span aria-hidden="true" className="flex gap-1.5">
                      <span className="size-2.5 rounded-full bg-player-fg/15" />
                      <span className="size-2.5 rounded-full bg-player-fg/15" />
                      <span className="size-2.5 rounded-full bg-player-fg/15" />
                    </span>
                    <span className="flex-1 truncate text-center font-mono text-xs text-player-fg/45">~/hello</span>
                    <CopyCommands label={t('copy')} copied={t('copied')} />
                  </div>
                  <div ref={body} aria-hidden="true" className="agt-body">
                    <div className="agt-rows">
                      {frame.rows.map((row, index) => (
                        <SessionRow key={index} row={row} />
                      ))}
                    </div>
                  </div>
                  <ol className="sr-only">
                    {finished.rows.map(({ line }, index) => (
                      <li key={index}>{line.kind === 'tool' ? `${line.name}: ${line.result}` : line.text}</li>
                    ))}
                  </ol>
                </figure>
                <Preview frame={frame} autoplay={!reduced} />
              </div>
            </div>
          </div>
          <div className="mt-6 text-center">
            <Button asChild variant="link" className="group gap-1 px-3 [&_svg]:size-4">
              <Link to="/doc/cli">
                {t('docsLink')}
                <ArrowRight aria-hidden="true" className="transition-transform group-hover:translate-x-0.5" />
              </Link>
            </Button>
          </div>
        </div>
      }
    />
  );
};
