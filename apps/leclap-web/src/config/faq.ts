// The home page's FAQ, by translation key under `home.faq.items`. Shared by the visible section and the
// prerender's FAQPage JSON-LD so the two cannot list different questions. No imports: the prerender script
// loads this through Node's type stripping (see the note at the top of site.ts).
export const FAQ_IDS = ['what', 'deterministic', 'ai', 'tokens', 'agent', 'server', 'try'] as const;

export type FaqId = (typeof FAQ_IDS)[number];

// The commands and identifiers an answer quotes, set as code in the visible section. They live here rather than
// as markup in the translations because the same strings are published word for word as the FAQPage answers,
// and a tag would leak into the JSON-LD. Every language must keep them verbatim (faq-answer.logic.test.ts).
export const FAQ_CODE: Partial<Record<FaqId, readonly string[]>> = {
  deterministic: ['leclap verify --rerender', 'libx264', 'libopenh264', 'h264_videotoolbox'],
  agent: ['@leclap/mcp', 'get_capabilities', 'get_template_schema'],
  try: ['npx @leclap/cli init hello --no-mcp', 'npm install', 'npm run render', 'build/output.mp4', 'template.json'],
};
