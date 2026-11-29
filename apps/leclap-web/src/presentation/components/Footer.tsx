import { useRef } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LogoMark, type LogoMarkHandle } from './LogoMark';
import { ArrowUpRight } from './icons';
import { Github as GithubIcon, type AnimatedIconHandle as GithubIconHandle } from '@/presentation/components/icons';
import { perforationMaskStyle, perforationTileStyle } from '@/lib/film-strip';

const REPO_URL = 'https://github.com/heristop/leclap';

const DOC_LINKS = [
  { id: 'schema', href: '/doc/schema' },
  { id: 'engine', href: '/doc/engine' },
  { id: 'mcp', href: '/doc/mcp' },
  { id: 'cli', href: '/doc/cli' },
] as const;

// Site footer. Leads with the brand mark and LeClap's core promise — everything runs locally — which
// is the product's differentiator, so it gets the green "on-device" status dot used elsewhere (the
// compile overlay's "Rendering privately on your device" badge) rather than reading as plain gray text.
// Legal links sit opposite the brand; a slim meta row carries the copyright and source link.
export const Footer = () => {
  const { t } = useTranslation();
  const logoRef = useRef<LogoMarkHandle>(null);
  const githubRef = useRef<GithubIconHandle>(null);

  // Film-credits / marquee treatment: condensed Oswald, uppercase, wide tracking — with the shared
  // playhead-scrubber underline on hover, so the links read as end-of-reel credits.
  // `py-3` carries the tap area to ~40px on a row of three adjacent links, where text height alone
  // is an easy miss. Vertical only, so the playhead underline still hugs the words.
  // The page being read keeps its underline drawn and its ink full: on the legal pages this row is the
  // only navigation that names them, so it is where "you are here" has to show. NavLink sets the
  // aria-current that both the style and assistive tech read.
  const linkClass =
    'playhead-link inline-flex items-center gap-1 rounded py-3 font-display text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 aria-[current=page]:text-foreground aria-[current=page]:after:[transform:scaleX(1)]';

  return (
    <footer className="relative mt-auto overflow-hidden border-t border-divider bg-surface">
      {/* Both edges carry a slowly drifting sprocket-hole row, so the footer reads as one frame of
          film running through a projector — the brand glow below the top edge is its light spilling
          into the frame. All motion stops under the global prefers-reduced-motion reset. The drifting
          span is one tile wider than the strip and translates (compositor-only), so a static masked
          wrapper clips it and keeps the edge fade in place. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-3.5 overflow-hidden"
        style={perforationMaskStyle}
      >
        <span
          className="animate-film-drift absolute inset-y-0 -left-7 right-0"
          style={{ ...perforationTileStyle, backgroundPosition: 'left top' }}
        />
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-3.5 overflow-hidden"
        style={perforationMaskStyle}
      >
        <span
          className="animate-film-drift absolute inset-y-0 -left-7 right-0"
          style={{ ...perforationTileStyle, backgroundPosition: 'left bottom' }}
        />
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-0 h-44 w-[44rem] max-w-[92vw] -translate-x-1/2 -translate-y-1/3 rounded-full bg-brand-500/[0.07] blur-3xl"
      />

      <div className="container relative mx-auto px-4 py-10">
        {/* Brand opposite the legal links. */}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <Link
            to="/"
            viewTransition
            onMouseEnter={() => logoRef.current?.clap()}
            className="group inline-flex items-center gap-2.5 self-start rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
          >
            <LogoMark
              ref={logoRef}
              className="h-9 w-9 [filter:drop-shadow(0_4px_10px_rgba(91,97,214,0.3))] transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover:-rotate-6 group-hover:scale-105"
            />
            <span className="text-xl font-bold tracking-tight text-foreground">{t('brand')}</span>
          </Link>

          {/* The dots only from `sm`, where the row always fits one line: on a phone a long locale wraps it
              (French does), and a separator would be left hanging at the end of the first line. */}
          <nav
            aria-label={t('footerNav.label')}
            className="flex flex-wrap items-center gap-x-5 gap-y-0 sm:justify-end sm:gap-x-4"
          >
            <NavLink to="/legal" viewTransition className={linkClass}>
              {t('footerNav.legal')}
            </NavLink>
            <span aria-hidden="true" className="hidden text-brand-500/40 sm:inline">
              •
            </span>
            <NavLink to="/privacy" viewTransition className={linkClass}>
              {t('footerNav.privacy')}
            </NavLink>
            <span aria-hidden="true" className="hidden text-brand-500/40 sm:inline">
              •
            </span>
            {/* The one link here that leaves the site, so it says so, as the site's other outbound links do. */}
            <a href={`${REPO_URL}/blob/main/LICENSE`} target="_blank" rel="noreferrer noopener" className={linkClass}>
              {t('footerNav.license')}
              <ArrowUpRight aria-hidden="true" className="size-3 shrink-0" />
            </a>
          </nav>
        </div>

        {/* The reference, by descriptive anchor. The /doc pages are English-only and canonical at the site root,
            so plain links to those URLs rather than router links that would prefix the visitor's language. */}
        <nav aria-label={t('footerDocs.label')} className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-0">
          {DOC_LINKS.map(({ id, href }) => (
            <a key={id} href={href} className={linkClass}>
              {t(`footerDocs.${id}`)}
            </a>
          ))}
          <Link to="/compare/remotion" viewTransition className={linkClass}>
            {t('footerDocs.compare')}
          </Link>
        </nav>

        {/* The privacy promise gets its own row so it reads as one statement (one line on desktop)
            rather than wrapping inside a narrow brand column. The green dot mirrors the compile
            overlay's "on-device" badge. */}
        <p className="mt-4 flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground">
          {/* On-device status light: a solid dot with a slow recording-light ping, so the privacy
              promise reads as "live, on your device". The ping stills under reduced-motion. */}
          <span aria-hidden="true" className="relative mt-1.5 flex h-2 w-2 shrink-0 items-center justify-center">
            <span className="tally-ping absolute h-2 w-2 rounded-full bg-[var(--color-success)]" />
            <span className="relative h-2 w-2 rounded-full bg-[var(--color-success)] shadow-[0_0_0_3px_color-mix(in_oklch,var(--color-success)_22%,transparent)]" />
          </span>
          {t('footer')}
        </p>

        {/* Meta row: copyright + source, over a lavender→pink scrubber hairline (a timeline edge). */}
        <div
          aria-hidden="true"
          className="mt-8 h-px w-full bg-linear-to-r from-transparent via-brand-500/40 to-transparent"
        />
        <div className="mt-5 flex items-center justify-between gap-4 text-xs text-muted-foreground">
          <p>
            © {new Date().getFullYear()} {t('brand')}
          </p>
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer noopener"
            aria-label={t('header.viewSource')}
            onMouseEnter={() => githubRef.current?.startAnimation()}
            onMouseLeave={() => githubRef.current?.stopAnimation()}
            className="inline-flex min-h-10 items-center gap-2 rounded-full px-3 py-1.5 transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
          >
            <GithubIcon ref={githubRef} size={16} />
            <span>{t('header.github')}</span>
          </a>
        </div>
      </div>
    </footer>
  );
};
