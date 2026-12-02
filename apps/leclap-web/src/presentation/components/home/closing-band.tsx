import { Fragment, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Play } from '@/presentation/components/icons';
import { Button } from '@/presentation/components/ui';
import { OPEN_ONBOARDING_EVENT } from '@/hooks/useOnboarding';
import { emphasisWords } from '@/presentation/components/kinetic/split-text.logic';
import '@/presentation/components/kinetic/kinetic-heading.css';
import { Settle } from './settle';
import './closing-band.css';

// The page ends where it began: the hero's claim on one line (its stressed words in the same accent), its gradient rule, and its two ways in under the
// same labels, so a visitor who read to the bottom leaves with an action instead of a list of questions. Every
// string is the hero's, so the two cannot drift apart. The claim is a paragraph, not a heading: the page keeps one
// H1 and its five H2s. The browser demo is a link to the hero's own button that opens the demo in place: without
// script it still lands on that button, and the page keeps a single button of that name.
export const ClosingBand = () => {
  const { t } = useTranslation('home');

  const openDemo = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    globalThis.dispatchEvent(new Event(OPEN_ONBOARDING_EVENT));
  };

  return (
    <div className="border-t border-divider bg-background px-4 py-24 text-center text-foreground sm:px-6 sm:py-36">
      <Settle className="mx-auto max-w-4xl">
        <p className="font-display text-[length:var(--text-display-l)] font-bold uppercase leading-[1.02] tracking-[-0.01em] text-balance [&:not(:lang(en))]:leading-[1.16]">
          {emphasisWords(t('hero.headlineA')).map((parts, index) => (
            <Fragment key={index}>
              {index > 0 && ' '}
              {parts.map((part, offset) =>
                part.accent ? (
                  <span key={offset} className="kinetic-accent">
                    {part.text}
                  </span>
                ) : (
                  part.text
                )
              )}
            </Fragment>
          ))}
        </p>
        <span aria-hidden="true" className="closing-rule brand-gradient mx-auto mt-6 block h-[3px] w-40 rounded-full" />
        <div className="mt-10 flex flex-col items-center justify-center gap-x-8 gap-y-3 sm:flex-row">
          <Button
            asChild
            size="lg"
            className="group h-auto min-h-12 w-full max-w-xs whitespace-normal rounded-full py-3 text-balance sm:w-auto sm:px-9"
          >
            <Link to="/doc/agents">
              {t('hero.startCreating')}
              <ArrowRight className="transition-transform group-hover:translate-x-1 motion-reduce:transform-none" />
            </Link>
          </Button>
          <Button
            asChild
            variant="outline"
            size="lg"
            className="h-auto min-h-12 w-full max-w-xs whitespace-normal rounded-full border-brand-300/40 bg-background/60 py-3 text-balance sm:w-auto sm:px-9"
          >
            <a href="#browser-demo" onClick={openDemo}>
              <Play aria-hidden="true" size={16} />
              {t('hero.seeHow')}
            </a>
          </Button>
        </div>
      </Settle>
    </div>
  );
};
