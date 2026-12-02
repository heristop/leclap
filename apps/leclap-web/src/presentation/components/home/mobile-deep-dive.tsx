import { useEffect, useRef, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { useInView } from '@/hooks/useInView';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { ArrowRight } from '@/presentation/components/icons';
import { Button } from '@/presentation/components/ui';
import { ChapterText, useChapterTrack } from './scroll-chapters';
import { chapterNotches } from './scroll-chapters.logic';
import { RenderScreen } from './render-screen';
import { SCROLL_CUE_TRACK, ScrollCue } from './scroll-cue';
import { SectionHeading } from './section-heading';
import { StageTimeline } from './stage-timeline';
import './mobile-deep-dive.css';

// The mobile deep dive, a phone tour: one phone stays pinned under the header while the scroll walks its four
// screens — the real app capture (pick), Alex's real take (shoot), the app's render screen live and scrubbed by
// the scroll (render, render-screen.tsx), and the real on-device render of the take (result); the clips are
// small muted loops under public/videos/home. 9:16 footage fits the screen's width over a blurred copy of
// itself instead of being cropped; app captures fill the screen (see PhoneClip). The chapter's words swap in
// one cell beside the phone (under it on a narrow screen), and the stage's film-strip timeline (stage-timeline.tsx)
// says where the tour is and steps it on a press. One markup at every size (mobile-deep-dive.css lays it out),
// so the prerender and the page agree, one phone is mounted, no clip is decoded twice, and it only plays while
// it is in view.

interface PhoneClip {
  key: 'pick' | 'shoot' | 'render' | 'result';
  /** The loop under public/videos/home; null for the live render screen. */
  clip: string | null;
  /**
   * App captures are cut to the screen (460x1000) with a status strip in the app header's own colour baked
   * above the header, clear of the island and the rounded corners; the status bar's ink is drawn over that
   * strip, light or dark. Full-screen footage has none and runs edge to edge.
   */
  statusBar?: 'light' | 'dark';
}

const CLIPS: readonly PhoneClip[] = [
  { key: 'pick', clip: 'mobile-pick', statusBar: 'dark' },
  { key: 'shoot', clip: 'mobile-shoot' },
  { key: 'render', clip: null, statusBar: 'light' },
  { key: 'result', clip: 'mobile-result' },
];

const clipUrl = (clip: string, ext: 'webm' | 'mp4' | 'webp'): string => `/videos/home/${clip}.${ext}`;

const RENDER_CHAPTER = CLIPS.findIndex(({ key }) => key === 'render');

export const MobileDeepDive = () => {
  const { t } = useTranslation('home');
  const root = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  // The phone's render follows its chapter's row up the page (render-screen.tsx).
  const renderRow = useRef<HTMLDivElement>(null);
  const { active, seek } = useChapterTrack({ root, rows, count: CLIPS.length });
  // Clips start loading as the section approaches, not with the page.
  const [nearRef, near] = useInView<HTMLElement>({ rootMargin: '600px 0px' });
  const chapters = CLIPS.map(({ key }) => ({
    key,
    title: t(`mobile.chapters.${key}.title`),
    body: t(`mobile.chapters.${key}.body`),
  }));

  return (
    <section ref={nearRef} id="mobile" className="relative bg-background py-24 text-foreground sm:py-32">
      <div aria-hidden="true" className="phone-tour-glow pointer-events-none absolute inset-0" />
      <SectionHeading as="h3" title={t('mobile.title')} subtitle={t('mobile.subtitle')} />

      {/* Invisible rows, one per chapter, set the pace: a chapter turns active as its row's top reaches the
          reading line (scroll-chapters.logic.ts), and the render chapter's row is what the phone's render
          follows. Every chapter's words stay in the page for assistive tech; only the active one is shown. */}
      <div ref={root} className={cn(SCROLL_CUE_TRACK, 'relative mt-4')}>
        <ScrollCue variant="track" />
        <div ref={rows} aria-hidden="true">
          {CLIPS.map(({ key }, index) => (
            // Each marker sits in its own row, so the render reads the row's height from its parent.
            <div key={key}>
              <div
                ref={index === RENDER_CHAPTER ? renderRow : undefined}
                className="h-[76vh] supports-[height:1svh]:h-[76svh]"
              />
            </div>
          ))}
        </div>
        <div className="absolute inset-0">
          <div className="phone-tour-stage">
            <ol className="phone-tour-captions">
              {chapters.map((chapter, index) => (
                <li
                  key={chapter.key}
                  data-current={index === active ? '' : undefined}
                  className="pointer-events-none translate-y-3 opacity-0 transition-[opacity,translate] duration-200 ease-out data-current:pointer-events-auto data-current:translate-y-0 data-current:opacity-100 data-current:delay-150 data-current:duration-500 data-current:ease-[var(--ease-out-expo)] motion-reduce:translate-y-0 motion-reduce:transition-none"
                >
                  <ChapterText index={index} count={chapters.length} chapter={chapter} />
                </li>
              ))}
            </ol>
            <StageTimeline
              label={t('mobile.timelineAria')}
              notches={chapterNotches(chapters)}
              current={chapters[active]?.key ?? ''}
              onSeek={(id) => {
                seek(chapters.findIndex(({ key }) => key === id));
              }}
              className="phone-tour-timeline"
            />
            <Phone clips={CLIPS} active={active} load={near} label={t('mobile.phoneAria')} anchor={renderRow} />
          </div>
        </div>
      </div>

      {/* The page's closing action. The on-device promise is the heading's, so no status badge repeats it here. */}
      <div className="relative mt-12 flex flex-col items-center px-4 text-center">
        <Button asChild size="lg" className="group max-w-full whitespace-normal rounded-full text-center text-balance">
          <Link to="/studio">
            {t('mobile.cta')}
            <ArrowRight className="transition-transform group-hover:translate-x-1" />
          </Link>
        </Button>
      </div>
    </section>
  );
};

/** A phone frame with one screen per clip; only the active screen is visible, and it plays while in view. */
const Phone = ({
  clips,
  active,
  load,
  label,
  anchor,
}: {
  clips: readonly PhoneClip[];
  active: number;
  load: boolean;
  label: string;
  /** What the live render screen follows: its chapter's row on the scroll track. */
  anchor: RefObject<HTMLElement | null>;
}) => {
  const [viewRef, inView] = useInView<HTMLElement>({ once: false, threshold: 0.2, rootMargin: '0px' });

  return (
    <figure ref={viewRef} aria-label={label} className="phone-tour-phone relative bg-neutral-950 ring-1 ring-white/12">
      {/* The app captures' own 460:1000, so they fill the screen uncropped. Isolated, so a layer mid-fade never
          paints past the rounded corners. */}
      <div className="phone-tour-screen relative isolate aspect-[460/1000] overflow-hidden bg-black [transform:translateZ(0)]">
        {clips.map((clip, index) =>
          clip.clip === null ? (
            <LiveScreen key={clip.key} visible={index === active} live={inView} load={load} anchor={anchor} />
          ) : (
            <PhoneScreen
              key={clip.key}
              clip={{ ...clip, clip: clip.clip }}
              visible={index === active}
              playing={inView}
              load={load}
            />
          )
        )}
        <span
          aria-hidden="true"
          className="absolute left-1/2 top-[1.45%] aspect-[4/1] w-1/4 -translate-x-1/2 rounded-full bg-black"
        />
      </div>
    </figure>
  );
};

/**
 * The render chapter's screen: the app's render screen, live (render-screen.tsx). It is mounted as the section
 * approaches and runs only while it is the screen showing and its phone is in view; until then the screen's
 * own dark surface holds its place.
 */
const LiveScreen = ({
  visible,
  live,
  load,
  anchor,
}: {
  visible: boolean;
  /** Whether the phone is on screen. */
  live: boolean;
  load: boolean;
  anchor: RefObject<HTMLElement | null>;
}) => (
  <div
    aria-hidden={!visible}
    className={cn(
      'absolute inset-0 bg-[#17142B] transition-opacity duration-500',
      visible ? 'opacity-100' : 'opacity-0'
    )}
  >
    {load && <RenderScreen anchor={anchor} live={live && visible} />}
    <StatusBar ink="light" />
  </div>
);

const PhoneScreen = ({
  clip,
  visible,
  playing,
  load,
}: {
  clip: PhoneClip & { clip: string };
  visible: boolean;
  /** Whether the phone is on screen: a visible screen rests while its phone is scrolled away. */
  playing: boolean;
  load: boolean;
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const reduced = useReducedMotion();

  // A screen that becomes the visible one starts from the top of its clip.
  useEffect(() => {
    const video = videoRef.current;

    if (!video || !visible) return;

    video.currentTime = 0;
  }, [visible, load]);

  // The visible screen plays while its phone is in view and resumes where it was; everything else rests.
  // Reduced motion keeps the poster frame.
  useEffect(() => {
    const video = videoRef.current;

    if (!video) return;

    if (!visible || !playing || reduced) {
      video.pause();

      return;
    }

    video.play().catch(() => {});
  }, [visible, playing, reduced, load]);

  return (
    <div
      aria-hidden={!visible}
      className={cn('absolute inset-0 transition-opacity duration-500', visible ? 'opacity-100' : 'opacity-0')}
    >
      {clip.statusBar ? (
        <>
          <ClipVideo clip={clip} load={load} fit="cover" videoRef={videoRef} />
          <StatusBar ink={clip.statusBar} />
        </>
      ) : (
        <>
          <img
            src={clipUrl(clip.clip, 'webp')}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 size-full scale-125 object-cover opacity-55 blur-2xl"
          />
          <ClipVideo clip={clip} load={load} fit="contain" videoRef={videoRef} />
        </>
      )}
      {clip.key === 'shoot' && (
        <span
          aria-hidden="true"
          className="absolute left-1/2 top-[6.3%] flex -translate-x-1/2 items-center gap-[1.6cqw] rounded-full bg-black/55 px-[3cqw] py-[1.2cqw] text-[length:3.05cqw] font-semibold leading-[1.5] tracking-[0.18em] text-white backdrop-blur-md"
        >
          {/* The light blinks only while its screen is the one showing and the phone is in view. */}
          <span
            className={cn(
              'size-[1.8cqw] rounded-full bg-error motion-reduce:animate-none',
              visible && playing && 'animate-pulse'
            )}
          />
          REC
        </span>
      )}
    </div>
  );
};

const ClipVideo = ({
  clip,
  load,
  fit,
  videoRef,
}: {
  clip: PhoneClip & { clip: string };
  load: boolean;
  fit: 'cover' | 'contain';
  videoRef: RefObject<HTMLVideoElement | null>;
}) => {
  if (!load) return null;

  return (
    <video
      ref={videoRef}
      muted
      loop
      playsInline
      preload="metadata"
      poster={clipUrl(clip.clip, 'webp')}
      className={cn('absolute inset-0 size-full', fit === 'contain' ? 'object-contain' : 'object-cover')}
    >
      <source src={clipUrl(clip.clip, 'webm')} type="video/webm" />
      <source src={clipUrl(clip.clip, 'mp4')} type="video/mp4" />
    </video>
  );
};

/** The system status bar over a capture's baked strip: clock, signal and battery, in ink that reads on it. */
const StatusBar = ({ ink }: { ink: 'light' | 'dark' }) => (
  <div
    aria-hidden="true"
    className={cn(
      'absolute inset-x-0 top-0 flex h-[6.8%] items-center justify-between px-[9%] pt-[1.2%] text-[length:2.8cqw] font-semibold tabular-nums',
      ink === 'light' ? 'text-white' : 'text-neutral-900'
    )}
  >
    <span>9:41</span>
    <span className="flex items-center gap-1">
      <svg viewBox="0 0 18 12" className="h-[2.4cqw] w-auto" fill="currentColor">
        <rect x="0" y="8" width="3" height="4" rx="1" />
        <rect x="5" y="5" width="3" height="7" rx="1" />
        <rect x="10" y="2" width="3" height="10" rx="1" />
        <rect x="15" y="0" width="3" height="12" rx="1" />
      </svg>
      <svg viewBox="0 0 27 13" className="h-[2.4cqw] w-auto" fill="none" stroke="currentColor">
        <rect x="0.5" y="0.5" width="23" height="12" rx="3.5" opacity="0.5" />
        <rect x="2.5" y="2.5" width="17" height="8" rx="2" fill="currentColor" stroke="none" />
        <path d="M25.5 4.5v4" strokeLinecap="round" opacity="0.5" />
      </svg>
    </span>
  </div>
);
