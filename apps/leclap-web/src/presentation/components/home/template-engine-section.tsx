import { useTranslation } from 'react-i18next';
import { ConceptScroll } from './concept-scroll';
import { PillarSection } from './pillar-section';

// The page's first pillar is the whole idea in one scrubbed gesture: write the template, compile it, render the
// real video, fan it out into every format, verify it.
export const TemplateEngineSection = () => {
  const { t } = useTranslation('home');

  return (
    <PillarSection
      id="template-engine"
      eyebrow={t('engine.eyebrow')}
      title={t('engine.title')}
      subtitle={t('engine.subtitle')}
      intro={<ConceptScroll />}
    />
  );
};
