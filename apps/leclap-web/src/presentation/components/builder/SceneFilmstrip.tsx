import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type UIEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { Template, InputSection } from '@/services/templateService';
import { SceneCell } from '@/presentation/components/editor-shell';
import { FilmstripEdge } from '@/presentation/components/kinetic';
import { resolveTranslation } from '@/lib/i18nText';
import { displayFromTokens } from '@/lib/variableSyntax';
import { clipLeftOut, clipOptional, sectionComplete, nextCue, type SceneModel } from './sceneStatus';
import { sectionKindMeta } from './sectionKind';
import { useObjectUrl } from './useObjectUrl';
import { arrowTarget } from './rovingKeys';

const fmtDuration = (seconds: number): string => {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);

  return `${m}:${String(s).padStart(2, '0')}`;
};

// Track the pointer for the spotlight glow (cheap: CSS vars, no re-render).
const trackSpotlight = (e: MouseEvent<HTMLButtonElement>): void => {
  const rect = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
  e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
};

interface CellProps {
  template: Template;
  section: InputSection;
  index: number;
  active: boolean;
  isNext: boolean;
  clip: File | undefined;
  model: SceneModel;
  onSelect: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
  tabIndex: number;
  buttonRef: (el: HTMLButtonElement | null) => void;
  t: TFunction<'builder'>;
}

// A clip a toggle can leave out says so: "Optional", or "Left out" once the viewer turned its part off.
const clipBadge = (
  template: Template,
  section: InputSection,
  model: SceneModel,
  t: TFunction<'builder'>
): string | null => {
  if (section.kind !== 'clip' || !clipOptional(template, section.name)) return null;

  return clipLeftOut(template, section.name, model) ? t('hub.leftOut') : t('hub.optional');
};

const Cell = ({
  template,
  section,
  index,
  active,
  isNext,
  clip,
  model,
  onSelect,
  onKeyDown,
  tabIndex,
  buttonRef,
  t,
}: CellProps) => {
  const { i18n } = useTranslation('builder');
  const url = useObjectUrl(clip);
  const [duration, setDuration] = useState<number | null>(null);
  const done = sectionComplete(template, section, model);
  const title = displayFromTokens(resolveTranslation(section.title, i18n.language) ?? t('hub.section'));
  const { Icon, labelKey } = sectionKindMeta(section);

  return (
    <SceneCell
      index={index}
      role="tab"
      compact
      title={title}
      eyebrow={t(labelKey)}
      icon={Icon}
      poster={
        url ? (
          <video
            src={url}
            muted
            playsInline
            preload="metadata"
            onLoadedMetadata={(e) => {
              setDuration(e.currentTarget.duration);
            }}
            className="h-full w-full object-cover"
          />
        ) : undefined
      }
      done={done}
      active={active}
      isNext={isNext}
      durationLabel={url && duration !== null ? fmtDuration(duration) : undefined}
      badge={clipBadge(template, section, model, t)}
      tabIndex={tabIndex}
      onSelect={onSelect}
      onKeyDown={onKeyDown}
      onPointerMove={trackSpotlight}
      buttonRef={buttonRef}
    />
  );
};

// Drive the edge-fade mask from the scroll position: each side's fade collapses to 0 once that end is
// reached, so the cue only appears when there's actually more to scroll. CSS vars avoid re-renders.
const syncEdges = (el: HTMLElement): void => {
  const max = el.scrollWidth - el.clientWidth;
  const atStart = el.scrollLeft <= 1;
  const atEnd = el.scrollLeft >= max - 1;
  el.style.setProperty('--edge-l', atStart ? '0px' : '1.5rem');
  el.style.setProperty('--edge-r', max <= 0 || atEnd ? '0px' : '1.5rem');
};

const useEdgeFade = (deps: number): ((el: HTMLElement | null) => void) => {
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (ref.current) syncEdges(ref.current);
  }, [deps]);

  return (el) => {
    ref.current = el;

    if (el) syncEdges(el);
  };
};

interface SceneFilmstripProps {
  template: Template;
  sections: InputSection[];
  model: SceneModel;
  showMedia: boolean;
  activeName: string | null;
  onSelect: (name: string) => void;
}

// The bottom scene strip: one cell per section in order — the editor's spatial map. Recorded clips show
// a poster frame + duration; everything else a kind tile. The next-to-do cell is accented, the selected
// one ringed. A roving-tabindex tablist: ←/→/Home/End move and select. Horizontally scrollable.
export const SceneFilmstrip = ({ template, sections, model, showMedia, activeName, onSelect }: SceneFilmstripProps) => {
  const { t } = useTranslation('builder');
  const { nextSectionIndex } = nextCue(sections, template, model, showMedia);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const laneRef = useEdgeFade(sections.length);

  const move = (event: KeyboardEvent, from: number) => {
    const target = arrowTarget(event.key, from, sections.length - 1);

    if (target < 0) return;

    event.preventDefault();
    onSelect(sections[target].name);
    tabs.current[target]?.focus();
  };

  return (
    // min-w-0 here and on the lane: a flex item keeps its content width by default, which on a phone pushed
    // the later scenes off screen instead of letting the lane scroll.
    <div className="flex min-w-0 flex-1 items-stretch">
      {/* A fixed film spine at the head of the reel — the sprocket-perforated rail motif — so the scene
          rail reads as a strip of film even before the first poster. Decorative; stays put as cells scroll. */}
      <FilmstripEdge className="shrink-0 self-stretch" holeSpacing={18} width={12} />
      <div
        ref={laneRef}
        role="tablist"
        aria-label={t('hub.subtitle')}
        onScroll={(e: UIEvent<HTMLDivElement>) => {
          syncEdges(e.currentTarget);
        }}
        className="track-edge-fade flex min-w-0 flex-1 scroll-px-3 items-stretch gap-2 overflow-x-auto scroll-smooth px-3 py-1.5 [scrollbar-width:thin] motion-reduce:scroll-auto short:py-1 sm:py-2.5"
      >
        {sections.map((section, i) => (
          <Cell
            key={section.name}
            template={template}
            section={section}
            index={i}
            active={section.name === activeName}
            isNext={i === nextSectionIndex}
            clip={section.kind === 'clip' ? model.clipsBySection[section.name] : undefined}
            model={model}
            onSelect={() => {
              onSelect(section.name);
            }}
            onKeyDown={(e) => {
              move(e, i);
            }}
            tabIndex={section.name === activeName ? 0 : -1}
            buttonRef={(el) => {
              tabs.current[i] = el;
            }}
            t={t}
          />
        ))}
      </div>
    </div>
  );
};
