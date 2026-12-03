// @vitest-environment node
// Static markup of the agent terminal as the prerender ships it: finished, unpinned, the whole session in the page.
// The t() keys are not type-checked, so this also guards the section's English strings.
import { beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import i18n from 'i18next';
import home from '@/i18n/locales/en/home.json';
import { AgentTerminalSection } from './agent-terminal-section';
import { AGENT_COMMANDS, AGENT_TEASER } from './agent-terminal.script';

beforeAll(async () => {
  await i18n.init({ lng: 'en', fallbackLng: 'en', ns: ['home'], defaultNS: 'home', resources: { en: { home } } });
});

const render = () =>
  renderToStaticMarkup(
    <MemoryRouter>
      <I18nextProvider i18n={i18n}>
        <AgentTerminalSection />
      </I18nextProvider>
    </MemoryRouter>
  );

const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');

describe('AgentTerminalSection at rest', () => {
  it('keeps the quick-start anchor, its heading and the docs link', () => {
    const html = render();

    expect(html).toContain('id="quick-start"');
    expect(html).toContain(escape(home.agentTerminal.title));
    expect(html).toContain('href="/doc/cli"');
    expect(html).toContain(home.agentTerminal.docsLink);
  });

  it('stands finished: every command typed, the prompt in full, the render ready', () => {
    const html = render();

    for (const command of AGENT_COMMANDS) expect(html).toContain(escape(command));
    expect(html).toContain(escape(home.agentTerminal.words.prompt));
    expect(html).toContain(escape(home.agentTerminal.words.done));
    expect(html).toContain('data-phase="ready"');
    expect(html).not.toContain('agt-caret');
  });

  it('plays the real render, with its poster, and states the real findings', () => {
    const html = render();

    expect(html).toContain(`src="${AGENT_TEASER.mp4}"`);
    expect(html).toContain(`poster="${AGENT_TEASER.poster}"`);
    expect(html).toContain('headline_hold_short');
    expect(html).toContain('QC verified');
  });

  it('hides the animated session from assistive tech and gives it the transcript instead', () => {
    const html = render();
    const transcript = html.slice(html.indexOf('<ol class="sr-only">'), html.indexOf('</ol>'));

    expect(html).toContain('<div aria-hidden="true" class="agt-body">');
    expect(transcript).toContain('compose_video: build/1796258694754-ffca7f/output.mp4');
    expect(transcript).toContain(escape(home.agentTerminal.words.prompt));
  });
});
