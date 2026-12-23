import { beforeAll, describe, expect, it } from 'vitest';
import { AUTOTRIM_LANGUAGES } from '@/presentation/components/autotrim/autotrim-content';
import { renderMarketing } from '../../scripts/render-marketing';
import { FAQ_IDS } from './faq';
import { LOCALE_CODES, LOCALIZED_ROUTES, type Language } from './site';
import common from '@/i18n/locales/en/common.json';
import home from '@/i18n/locales/en/home.json';
import showcase from '@/i18n/locales/en/showcase.json';
import { stripEmphasis } from '@/presentation/components/kinetic/split-text.logic';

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
      ...leaves(home.useCases),
      // The run labels are filled per run; the determinism test checks them filled.
      ...leaves(home.determinism).filter((text) => !text.includes('{{')),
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

  it('leads with the pillars as H2s, in order, the use cases straight after the template and its runs', () => {
    const h2 = headingTexts(pages.en['/'], 'h2');

    expect(h2).toEqual([
      home.determinism.title,
      home.useCases.title,
      home.agentTerminal.title,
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
    expect(headingTexts(pages.en['/'], 'h1')).toEqual([stripEmphasis(home.hero.reuseHeadline).replace(/\s+/g, ' ')]);
  });

  it('leads with one template producing many videos and explains how coding agents can reuse it', () => {
    expect(headingTexts(pages.en['/'], 'h1')).toEqual(['One template. Many videos.']);
    expect(home.hero.subtagline).toContain('same JSON template with different coding agents');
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

  it('tours one template: the brand locked, someone else filmed, one value changed, the same file again', () => {
    const html = pages.en['/'];
    const section = html.slice(html.indexOf('id="deterministic"'));
    const own = section.slice(0, section.indexOf('</section>'));
    const text = own.replace(/<[^>]+>/g, ' ');
    // The stage states the repeat in words and shows each run's inputs; the digests stay in the recorded data and on
    // the evidence page, so none is printed here.
    for (const digest of ['0f75fcddc89a', '2ee13992b219', 'dcf18fa802f8']) expect(text).not.toContain(digest);
    expect(text).toContain(escapeHtml(home.determinism.lead));
    expect(text).toContain(escapeHtml(home.determinism.proof.again));
    for (const step of Object.values(home.determinism.steps)) expect(text).toContain(escapeHtml(step));
    expect(own).not.toContain(`href="/doc/engine"`);
    expect(text).toContain(home.determinism.proof.run.replace('{{n}}', '1'));
    expect(text).not.toContain('Run 2 again');
    expect(text).toContain('{{ clip }}');
    expect(text).toContain('&quot;media&quot;');
    for (const clip of ['doctor-office-clinic.mp4', 'podcast-host-clinic.mp4']) expect(text).toContain(clip);
    for (const name of ['Mai Tran', 'Sam Rivera']) expect(text).toContain(name);
    expect(text).toContain('Health Minute');
    expect(text).toContain('{{ role }}');
    for (const video of [
      'doctor-office-minute-1080p.mp4',
      'podcast-host-minute-1080p.mp4',
      'podcast-host-accent-minute-1080p.mp4',
    ]) {
      expect(own).toContain(`/videos/home/determinism/${video}`);
    }
    // Each render's still is a lazy image under its video, not an eager poster (determinism-frame.tsx).
    expect(own).toContain('src="/images/determinism/podcast-host-accent-minute-1080p.webp"');
    expect(own).not.toMatch(/Mixkit/i);
    expect(html).not.toContain('Carrefour');
    expect(own).not.toMatch(/Blender|Sintel|podcast-guest|studio-vlogger/);
    expect(own).not.toContain('--rerender');
    expect(text).not.toMatch(/filtergraph/);
  });

  it('says "per platform" wherever the page claims the same video', () => {
    expect(home.determinism.subtitle).toMatch(/per platform/);
    expect(home.faq.items.deterministic.a).toMatch(/per platform/);
  });

  it('distinguishes AI template authoring from token-free rerenders and input variations', () => {
    expect(home.hero.subtagline).toMatch(/uses tokens to write it.*rerender.*swap inputs.*zero tokens/i);
    expect(home.faq.items.tokens.a).toMatch(
      /uses tokens.*write or edit.*same inputs.*change the inputs.*without tokens/i
    );
  });
});

describe('evidence page', () => {
  const evidence = showcase.evidencePage;

  it('plays the agentic development film under the hero, without a section heading of its own', () => {
    const html = pages.en['/evidence'];
    const film = html.slice(html.indexOf('id="film"'), html.indexOf('id="flow"'));

    expect(html).toContain('/videos/films/leclap-agentic.en.webp');
    expect(html.indexOf('</h1>')).toBeLessThan(html.indexOf('id="film"'));
    expect(film).toContain('leclap-agentic.en');
    expect(film).not.toMatch(/<h[23]\b/);
    expect(film).toContain(escapeHtml(evidence.film.subtitle));
  });

  // t() keys are not type-checked: every string the page reads from the en bundle has to reach the HTML.
  it('renders every string of the English bundle', () => {
    const html = pages.en['/evidence'];
    const rendered = html.replace(/<[^>]+>/g, '');
    const strings = leaves(evidence).filter((text) => !text.includes('{{'));

    for (const text of strings) {
      expect(html.includes(escapeHtml(text)) || rendered.includes(escapeHtml(text)), text).toBe(true);
    }
  });

  it('stands finished in the static HTML: its review clip, the render from configuration and the proofs', () => {
    const html = pages.en['/evidence'];

    expect(headingTexts(html, 'h1')).toEqual([escapeHtml(evidence.hero.title)]);
    expect(html).toContain('/videos/home/evidence/shop-123-scrub.mp4');
    // The film and the two clips are looping players: the static page carries their posters, and each loads its video
    // once it nears the screen. Only the scrubbed clip is a <video> from the start.
    expect(html.match(/<video\b/g)).toHaveLength(1);

    for (const file of ['shop-123-desktop-phone', 'shop-123-walkthrough']) {
      expect(html).toContain(`/videos/home/evidence/${file}.webp`);
    }

    // The clips section names no pull request: the one render stands on its own, and the page links none.
    const clips = html.slice(html.indexOf('id="clips"'), html.indexOf('id="trust"'));

    expect(clips).not.toMatch(/\/pull\/|#202|#217/);
    expect(html).not.toContain('github.com/heristop/leclap/pull/');

    // The render step shows the CLI command that ships today, not the retired Python script.
    expect(html).toContain('leclap render evidence-house --content content.json --preview --pr-block github');
    expect(html).not.toContain('build.py');

    // The trust proofs carry their real values in the HTML, not only in an animation.
    for (const side of ['before', 'after']) {
      expect(html).toContain(`/videos/home/evidence/shop-123-capture-${side}.webp`);
    }

    expect(html).toContain('a194205dca8cf541d06b0262ebba4875993e2a5b0d318530b4623f18ed85047a');
    expect(html).toContain('before desc: 3 lines &gt; 2 allowed');
    expect(html).toContain(
      escapeHtml(evidence.trust.proof.validated.lines.replace('{{count}}', '2').replace('{{max}}', '2'))
    );
  });

  it('presents the two kinds of clip, then the cursor, sound, privacy and brand capabilities, each from the English bundle', () => {
    const html = pages.en['/evidence'];
    const clips = html.slice(html.indexOf('id="clips"'), html.indexOf('id="capabilities"'));
    const capabilities = html.slice(html.indexOf('id="capabilities"'), html.indexOf('id="trust"'));

    expect(headingTexts(clips, 'h3')).toEqual([
      escapeHtml(evidence.clips.items.phone.kind),
      escapeHtml(evidence.clips.items.walkthrough.kind),
    ]);

    for (const id of ['phone', 'walkthrough'] as const) {
      expect(clips).toContain(escapeHtml(evidence.clips.items[id].kind));
      expect(clips).toContain(escapeHtml(evidence.clips.items[id].when));
    }

    expect(headingTexts(capabilities, 'h3')).toEqual([
      escapeHtml(evidence.capabilities.groups.cursor.title),
      escapeHtml(evidence.capabilities.groups.sound.title),
      escapeHtml(evidence.capabilities.groups.privacy.title),
      escapeHtml(evidence.capabilities.groups.brand.title),
    ]);
    expect(capabilities.match(/<h4\b/g)).toHaveLength(14);

    for (const code of ['cursor.synthesize', 'EVIDENCE_REDACT', 'cards.logoBeat', 'leclap brand &lt;url&gt;']) {
      expect(capabilities, code).toContain(code);
    }

    expect(html.indexOf('id="clips"')).toBeLessThan(html.indexOf('id="capabilities"'));
    expect(html.indexOf('id="capabilities"')).toBeLessThan(html.indexOf('id="trust"'));
  });

  it('carries the agent session on the home page, commands untranslated, the prompt translated', () => {
    for (const command of ['pnpm dlx @leclap/cli init hello', 'cd hello &amp;&amp; pnpm install', 'compose_video']) {
      expect(pages.en['/']).toContain(command);
      expect(pages.fr['/']).toContain(command);
    }

    expect(pages.en['/']).toContain('Make a 6-second vertical launch teaser');
    expect(pages.fr['/']).toContain('Fais un teaser de lancement vertical');
    expect(pages.fr['/']).toContain('href="/fr/doc/cli"');
  });

  it('is linked from the home page use-case card in every language', () => {
    expect(pages.en['/']).toContain('href="/evidence"');
    expect(pages.fr['/']).toContain('href="/fr/evidence"');
    expect(pages.fr['/evidence']).toContain('Montrez-le');
  });
});

describe('autotrim page', () => {
  const autotrim = showcase.autotrimPage;

  // t() keys are not type-checked: every string the page reads from the en bundle has to reach the HTML. The take's
  // line reaches it parsed (no brackets).
  it('renders every string of the English bundle', () => {
    const html = pages.en['/autotrim'];
    const rendered = html.replace(/<[^>]+>/g, '');
    const { line, ...strip } = autotrim.strip;
    // The legend of the context-dependent sounds shows once the engine lists some.
    const legend = AUTOTRIM_LANGUAGES.some(({ inContext }) => inContext.length > 0)
      ? ''
      : autotrim.use.languagesInContext;
    const strings = leaves({ ...autotrim, strip }).filter((text) => !text.includes('{{') && text !== legend);

    for (const text of strings) {
      expect(html.includes(escapeHtml(text)) || rendered.includes(escapeHtml(text)), text).toBe(true);
    }

    expect(line).toContain('[');
    expect(rendered).not.toContain('[um');
  });

  it('opens on its claim and the take as filmed, then the demo, the passes, the numbers, the use and the limits', () => {
    const html = pages.en['/autotrim'];

    expect(headingTexts(html, 'h1')).toEqual([escapeHtml(autotrim.hero.title)]);
    expect(html).toContain('data-cut="false"');
    expect(html).toContain(escapeHtml('So, um, the take is, uh, finished.').split(' ')[0]);

    const order = ['id="demo"', 'id="how"', 'id="quality"', 'id="use"', 'id="limits"', 'id="autotrim-cta"'].map(
      (anchor) => html.indexOf(anchor)
    );

    expect(order.every((index) => index > html.indexOf('</h1>'))).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('states the measured figures, the command and the template option, and loads no video up front', () => {
    const html = pages.en['/autotrim'];

    for (const figure of ['52%', '65%', '87%', '91%']) expect(html).toContain(figure);
    for (const flags of ['--autotrim', '--autotrim --fillers en', '--autotrim --fillers en --keep-pauses']) {
      expect(html).toContain(`>${flags}</code>`);
    }

    expect(html).toContain('trimSilence');
    expect(html).not.toMatch(/<video\b/);
  });

  it('lists the five languages with the engine’s own hesitations', () => {
    const html = pages.fr['/autotrim'];

    for (const word of ['euh', 'um', 'äh', 'ehm']) expect(html).toContain(`>${word}<`);
    expect(html).toContain('allemand');
  });

  it('is linked from the footer in every language', () => {
    expect(pages.en['/']).toContain('href="/autotrim"');
    expect(pages.de['/about']).toContain('href="/de/autotrim"');
  });
});
