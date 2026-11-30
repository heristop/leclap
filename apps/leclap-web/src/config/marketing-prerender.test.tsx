import { beforeAll, describe, expect, it } from 'vitest';
import { renderMarketing } from '../../scripts/render-marketing';
import { FAQ_IDS } from './faq';
import { LOCALE_CODES, LOCALIZED_ROUTES, type Language } from './site';
import common from '@/i18n/locales/en/common.json';
import home from '@/i18n/locales/en/home.json';
import showcase from '@/i18n/locales/en/showcase.json';

// renderToStaticMarkup escapes these five characters in text and attributes.
const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');

const leaves = (value: unknown): string[] =>
  typeof value === 'string' ? [value] : Object.values(value as object).flatMap(leaves);

const headingTexts = (html: string, tag: string) =>
  [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))].map(([, inner]) =>
    inner
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  );

let pages: Record<Language, Record<string, string>>;
beforeAll(async () => {
  pages = await renderMarketing();
}, 60_000);

describe('marketing static HTML', () => {
  it('renders every localized route with actual content and navigation', () => {
    for (const language of LOCALE_CODES) {
      expect(Object.keys(pages[language]).sort()).toEqual(LOCALIZED_ROUTES.map(({ path }) => path).sort());
      for (const { path } of LOCALIZED_ROUTES) {
        const html = pages[language][path];
        expect(html.match(/<h1\b/g), `${language} ${path}`).toHaveLength(1);
        expect(html).toContain('<main id="main-content">');
        expect(html).toContain('<footer');
        expect(html).not.toContain('Unexpected Application Error');
      }
    }
  });

  it('keeps locale content and links isolated between renders', () => {
    expect(pages.fr['/']).toContain('href="/fr/showcase"');
    expect(pages.de['/']).toContain('href="/de/showcase"');
    expect(pages.en['/']).toContain('href="/showcase"');
    expect(pages.fr['/privacy']).toContain('Confidentialité');
    expect(pages.en['/privacy']).toContain('Privacy');
    expect(pages.en['/compare/remotion']).toContain('Remotion');
    expect(pages.en['/showcase']).toContain('/showcase/type-impact');
  });

  it('publishes readable sections without needing an intersection observer', () => {
    expect(pages.en['/about']).not.toContain('opacity-0 translate-y-6');
    expect(pages.en['/about'].match(/<h1\b[\s\S]*?<\/h1>/)?.[0]).not.toContain('opacity:0');
    expect(pages.en['/']).toContain('AI');
    expect(pages.en['/']).toContain('browser-demo');
  });
});

describe('home page pillars', () => {
  // t() keys are not type-checked, so a mistyped or missing key renders the key itself. Every string the
  // new sections read from the en bundle has to reach the page.
  it('renders every string of the new English sections', () => {
    const html = pages.en['/'];
    const strings = [
      home.hero.eyebrow,
      home.hero.subtagline,
      ...leaves(home.hero.links),
      ...leaves(home.engine),
      ...leaves(home.concept),
      ...leaves(home.useCases),
      'Carrefour',
      // The run labels are filled per run; the determinism test checks them filled.
      ...leaves(home.determinism).filter((text) => !text.includes('{{')),
      ...leaves(home.agents),
      ...leaves(home.where),
      ...leaves(home.faq),
      ...leaves(common.footerDocs),
    ];

    // Text a component splits around inline markup (a quoted command) is compared as rendered text.
    const rendered = html.replace(/<[^>]+>/g, '');

    for (const text of strings) {
      expect(html.includes(escapeHtml(text)) || rendered.includes(escapeHtml(text)), text).toBe(true);
    }
  });

  it('leads with the pillars as H2s, in order, the use cases straight after the template engine', () => {
    const h2 = headingTexts(pages.en['/'], 'h2');

    expect(h2).toEqual([
      home.engine.title,
      home.useCases.title,
      home.determinism.title,
      home.agents.title,
      home.quickStart.title,
      home.where.title,
      home.faq.title,
    ]);
    expect(headingTexts(pages.en['/'], 'h3')).toEqual(
      expect.arrayContaining([home.film.title, home.mobile.title, home.useCases.items.promo.title])
    );
  });

  it('reads the H1 once, as plain text, in every language', () => {
    for (const language of LOCALE_CODES) {
      const h1 = headingTexts(pages[language]['/'], 'h1');

      expect(h1, language).toHaveLength(1);
      expect(h1[0], language).toMatch(/^\S+( \S+)+$/);
      expect(pages[language]['/'].match(/<h1\b[\s\S]*?<\/h1>/)?.[0], language).not.toContain('aria-hidden');
      expect(pages[language]['/'].match(/<h1\b[\s\S]*?<\/h1>/)?.[0], language).not.toContain('sr-only');
    }
    expect(headingTexts(pages.en['/'], 'h1')).toEqual([home.hero.headlineA]);
  });

  it('publishes the FAQ as visible text, in every language, in the order the JSON-LD lists it', () => {
    for (const language of LOCALE_CODES) {
      const html = pages[language]['/'];
      let from = 0;

      for (const id of FAQ_IDS) {
        const q = html.indexOf('<h3', from);

        expect(q, `${language} ${id}`).toBeGreaterThan(-1);
        from = q + 1;
      }
    }

    const html = pages.en['/'];
    const positions = FAQ_IDS.map((id) => html.indexOf(escapeHtml(home.faq.items[id].q)));

    expect(positions.every((position) => position > -1)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('links the hero and the footer to the reference pages with descriptive anchors', () => {
    for (const [language, prefix] of [
      ['en', ''],
      ['fr', '/fr'],
    ] as const) {
      const html = pages[language]['/'];

      for (const path of ['/doc/schema', '/doc/engine', '/doc/mcp', '/doc/cli']) {
        // the /doc pages are English-only and canonical at the root, so no language prefix
        expect(html.split(`href="${path}"`).length - 1, `${language} ${path}`).toBeGreaterThanOrEqual(2);
      }

      expect(html.split(`href="${prefix}/compare/remotion"`).length - 1, language).toBeGreaterThanOrEqual(2);
    }
  });

  it('proves determinism with inputs: two clips, two videos, run 2 again with its fingerprint, and one new value', () => {
    const html = pages.en['/'];
    const section = html.slice(html.indexOf('id="deterministic"'));
    const own = section.slice(0, section.indexOf('</section>'));
    const text = own.replace(/<[^>]+>/g, ' ');

    expect(text.split('48a05bb5f299').length - 1).toBe(2);
    expect(text.split('228cc60de5bc').length - 1).toBe(1);
    expect(text.split('eb7852b35945').length - 1).toBe(1);
    expect(text).toContain(home.determinism.proof.same);
    expect(text).toContain(home.determinism.proof.matches.replace('{{n}}', '2'));
    expect(text).toContain(home.determinism.proof.run.replace('{{n}}', '1'));
    expect(text).toContain(home.determinism.proof.again.replace('{{n}}', '2'));
    expect(text).toContain(home.determinism.proof.changed.replace('{{n}}', '3'));
    expect(text).toContain(home.determinism.proof.differs.replace('{{n}}', '2'));
    expect(text).toContain(home.determinism.proof.newVideo);
    expect(text).toContain('{{ clip }}');
    expect(text).toContain('&quot;media&quot;');
    for (const clip of ['doctor-desk.mp4', 'podcast-host.mp4']) expect(text).toContain(clip);
    for (const name of ['Mai Tran', 'Sam Rivera', 'Sam Rivera, live']) expect(text).toContain(name);
    expect(text).toContain('{{ role }}');
    for (const video of ['doctor-desk-render.mp4', 'podcast-host-render.mp4', 'podcast-host-live-render.mp4']) {
      expect(own).toContain(`/videos/home/determinism/${video}`);
    }
    expect(own).toContain('poster="/images/determinism/podcast-host-live-render.webp"');
    expect(own).toContain('https://mixkit.co/license/#videoFree');
    expect(own).not.toMatch(/Blender|Sintel|podcast-guest|studio-vlogger/);
    expect(text).toContain('leclap verify');
    expect(own).toContain('href="/doc/engine"');
    expect(own).not.toContain('--rerender');

    for (const id of ['review', 'test', 'free'] as const) {
      expect(text).toContain(home.determinism.items[id].title);
    }
    expect(text).not.toMatch(/filtergraph/);
  });

  it('says "per platform" wherever the page claims the same video', () => {
    expect(home.hero.subtagline).toMatch(/per platform/);
    expect(home.hero.subtagline).toMatch(/zero tokens/);
    expect(home.faq.items.tokens.a).toMatch(/free of tokens/);
    expect(home.determinism.subtitle).toMatch(/per platform/);
    expect(home.faq.items.deterministic.a).toMatch(/per platform/);
    expect(home.hero.subtagline).toContain('JSON template engine');
  });
});

describe('evidence page', () => {
  const evidence = showcase.evidencePage;

  it('plays the agentic development film near the top', () => {
    const html = pages.en['/evidence'];

    expect(html).toContain('/videos/films/leclap-agentic.en.webp');
    expect(html.indexOf('leclap-agentic.en')).toBeLessThan(html.indexOf('id="clips"'));
  });

  // t() keys are not type-checked: every string the page reads from the en bundle has to reach the HTML.
  it('renders every string of the English bundle', () => {
    const html = pages.en['/evidence'];
    const rendered = html.replace(/<[^>]+>/g, '');
    const strings = leaves(evidence).filter((text) => !text.includes('{{'));

    for (const text of strings) {
      expect(html.includes(escapeHtml(text)) || rendered.includes(escapeHtml(text)), text).toBe(true);
    }

    expect(html).toContain(escapeHtml(evidence.clips.open.replace('{{number}}', '202')));
  });

  it('stands finished in the static HTML: its review clip, the two renders from configuration and the proofs', () => {
    const html = pages.en['/evidence'];

    expect(headingTexts(html, 'h1')).toEqual([escapeHtml(evidence.hero.title)]);
    expect(html).toContain('/videos/home/evidence/shop-123-scrub.mp4');
    expect(html.match(/<video\b/g)).toHaveLength(3);

    for (const file of ['shop-123-evidence', 'shop-123-desktop-phone']) {
      expect(html).toContain(`/videos/home/evidence/${file}.mp4`);
      expect(html).toContain(`/videos/home/evidence/${file}.webp`);
    }

    // Each render links the pull request that shipped it.
    expect(html).toContain('https://github.com/heristop/leclap/pull/202');
    expect(html).toContain('https://github.com/heristop/leclap/pull/217');
    expect(html.match(/github\.com\/heristop\/leclap\/pull\//g)).toHaveLength(2);

    // The render step shows the CLI command that ships today, not the retired Python script.
    expect(html).toContain('leclap render evidence-house --content content.json --preview --pr-block github');
    expect(html).not.toContain('build.py');

    // The trust proofs carry their real values in the HTML, not only in an animation.
    for (const side of ['before', 'after']) {
      expect(html).toContain(`/videos/home/evidence/shop-123-capture-${side}.webp`);
    }

    expect(html).toContain('e72009281ca3eb1244695f864c9f108ee8e5a9ee13ca841d137327308e5fe3f0');
    expect(html).toContain('before desc: 3 lines &gt; 2 allowed');
    expect(html).toContain(
      escapeHtml(evidence.trust.proof.validated.lines.replace('{{count}}', '2').replace('{{max}}', '2'))
    );
  });

  it('carries the CLI quick start on the home page, commands untranslated, steps translated', () => {
    for (const command of ['npx @leclap/cli init my-video', 'cd my-video &amp;&amp; npm install', 'npm run render']) {
      expect(pages.en['/']).toContain(command);
      expect(pages.fr['/']).toContain(command);
    }

    expect(pages.en['/']).toContain('Scaffold a project');
    expect(pages.fr['/']).toContain('Créer un projet');
    expect(pages.fr['/']).toContain('href="/fr/doc/cli"');
  });

  it('is linked from the home page use-case card in every language', () => {
    expect(pages.en['/']).toContain('href="/evidence"');
    expect(pages.fr['/']).toContain('href="/fr/evidence"');
    expect(pages.fr['/evidence']).toContain('Montrez-le');
  });
});
