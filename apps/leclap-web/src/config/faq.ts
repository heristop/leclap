// The home page's FAQ, by translation key under `home.faq.items`. Shared by the visible section and the
// prerender's FAQPage JSON-LD so the two cannot list different questions. No imports: the prerender script
// loads this through Node's type stripping (see the note at the top of site.ts).
export const FAQ_IDS = ['what', 'deterministic', 'ai', 'tokens', 'agent', 'server', 'try'] as const;
