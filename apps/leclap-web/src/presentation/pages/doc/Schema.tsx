import { BookOpen, Code2, Download } from '@/presentation/components/icons';
import { cn } from '@/lib/utils';
import { TemplateSourceScreen } from '@/presentation/components/showcase/template-source-screen';
import { templateDescriptorJsonSchema } from 'ffmpeg-video-composer/src/schemas/template.schemas.ts';
import { Seo } from '@/presentation/components/Seo';
import { DocSection, Prose, Code } from '@/presentation/components/doc/DocBlocks';
import { DocPageHeader } from './DocLayout';

const REPO = 'https://github.com/heristop/leclap';

const SCHEMA_FILE = 'docs/template-descriptor.schema.json';
const json = JSON.stringify(templateDescriptorJsonSchema, null, 2);

const LINK =
  'inline-flex min-h-11 items-center gap-2 rounded-full border border-divider bg-surface-2 px-4 text-sm text-foreground transition-colors duration-150 hover:border-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 [&_svg]:size-4';

/** Saves the schema as the file the repo ships, built from the same object the page shows. */
const download = () => {
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');

  link.href = url;
  link.download = 'template-descriptor.schema.json';
  link.click();
  URL.revokeObjectURL(url);
};

/**
 * The schema as a code screen, the same object as the showcase's templates: its file name, its line count and a
 * copy action, then its lines, coloured and wrapped, in a scroll area of their own. Forty thousand lines are too
 * many to lay out at once, so they are laid out as the reader scrolls to them; the whole file is also a copy, a
 * download or a click to GitHub away.
 */
const RawSchema = () => (
  <>
    <TemplateSourceScreen
      path={SCHEMA_FILE}
      text={json}
      scrollClassName="max-h-[min(36rem,70dvh)]"
      unfoldable={false}
    />
    <div className="mt-5 flex flex-wrap gap-3">
      <button type="button" onClick={download} className={cn(LINK, 'cursor-pointer')}>
        <Download aria-hidden="true" /> Download the schema
      </button>
      <a href={`${REPO}/blob/main/${SCHEMA_FILE}`} target="_blank" rel="noopener noreferrer" className={LINK}>
        <Code2 aria-hidden="true" /> Schema on GitHub
      </a>
      <a
        href={`${REPO}/blob/main/docs/template-configuration.md`}
        target="_blank"
        rel="noopener noreferrer"
        className={LINK}
      >
        <BookOpen aria-hidden="true" /> Full prose reference
      </a>
    </div>
  </>
);

export const DocSchema = () => (
  <>
    <Seo
      title="JSON Schema — template descriptor"
      description="The full machine-readable JSON Schema for the LeClap template descriptor, for editor tooling and validation."
      path="/doc/schema"
    />

    <DocPageHeader kicker="Machine-readable" title="Raw JSON Schema">
      The complete generated schema, for editor autocompletion and validation. The same object is exported from the core
      package as <Code>templateDescriptorJsonSchema</Code>, so your tooling and these docs share one source.
    </DocPageHeader>

    <DocSection id="schema" title="Generated schema" kicker="Validation">
      <Prose className="mb-5">
        <p>
          Its first lines are below. Copy or download the whole file for your editor or validator, or read it on GitHub.
        </p>
      </Prose>
      <RawSchema />
    </DocSection>
  </>
);
