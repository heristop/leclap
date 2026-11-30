import { useEffect, useState } from 'react';
import type { TemplateScenes } from '@/presentation/components/player/use-template-scenes';
import { sectionSpans } from './section-timing.logic';
import { useSceneCuts } from './use-scene-cuts';

/**
 * The scene notches of a showcase film's timeline: where each section starts, placed as the source screen's
 * highlight places them (section-timing.logic.ts), so a notch is where the lit section changes. The template is read
 * from its public JSON; nothing until it arrives, and nothing if it cannot be read or placed.
 */
export function useShowcaseScenes(id: string, url: string, videoLength: number | undefined): TemplateScenes | null {
  const cuts = useSceneCuts(id);
  const [template, setTemplate] = useState<{ url: string; descriptor: unknown }>();

  useEffect(() => {
    const controller = new AbortController();

    fetch(url, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((descriptor: unknown) => {
        setTemplate({ url, descriptor });
      })
      .catch(() => {});

    return () => {
      controller.abort();
    };
  }, [url]);

  if (template?.url !== url) return null;

  const spans = sectionSpans(template.descriptor, videoLength, cuts);
  const end = spans.at(-1)?.end;

  if (spans.length < 2 || end === undefined || !(end > 0)) return null;

  return { markers: spans.slice(1).map((span) => span.start), length: end };
}
