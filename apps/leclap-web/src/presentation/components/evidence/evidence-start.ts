// The "make your own" steps on /evidence, in order: each step's copy lives in the locale bundles under
// `evidencePage.start.steps.<id>`; the command is what you type, never translated. The same list feeds the page and
// its HowTo JSON-LD (scripts/seo-prerender.ts), so the two cannot disagree. Commands as in docs/evidence-video.md.
// The `.ts` specifier: the prerender loads this through Node's type stripping (see the note at the top of site.ts).
import { REPO_URL } from '../../../config/site.ts';

export const EVIDENCE_START_STEPS = [
  { id: 'install', command: 'npx -y @leclap/cli init --evidence' },
  { id: 'capture', command: 'npx @leclap/cli capture after --flow evidence/flow.mjs --cursor' },
  { id: 'describe', command: 'npx @leclap/cli validate evidence --content pr/content.json' },
  {
    id: 'render',
    command: 'npx @leclap/cli render evidence --content pr/content.json --poster --manifest -o out/evidence.mp4',
  },
] as const;

export type EvidenceStartStepId = (typeof EVIDENCE_START_STEPS)[number]['id'];

/** The evidence guide in the repository, the page's "read the full guide". */
export const EVIDENCE_GUIDE_URL = `${REPO_URL}/blob/main/docs/evidence-video.md`;
