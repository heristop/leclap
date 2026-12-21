// The starting files `leclap init --evidence` writes next to the skill: a config, a content skeleton and a flow.
// Pure: they name no font, brand image or file the user must supply.

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'mobile', width: 390, height: 844 },
];

const FLOW = `// The steps that reach the change, the same on each side. \`leclap capture\` runs this file once per viewport of
// leclap.config.json, on the before side and again on the after side.
//   page   a Playwright page; its base URL is the app, so page.goto('/') works
//   cursor records the pointer: click and move through it to draw it in the video
export default async function flow({ page, cursor }) {
  // Open the screen the change lives on.
  await page.goto('/');

  // Reach the change the way a user would. Replace this with your own steps.
  // await cursor.click(page.getByRole('button', { name: 'Add to cart' }));

  // Wait until the page settles, so the last frame shows the result.
  // await page.getByText('Your cart').waitFor();
}
`;

function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function side(viewport: string, which: 'before' | 'after', title: string, desc: string) {
  return { capture: `raw/${viewport}-${which}.webm`, pane: { title, desc } };
}

/** The example files keyed by repository-relative path. `version` pins the `$schema` URLs. */
export function evidenceExampleFiles(version?: string): Record<string, string> {
  const schemas = `https://unpkg.com/@leclap/cli@${version ?? 'latest'}/schemas`;

  const config = {
    $schema: `${schemas}/evidence.config.schema.json`,
    viewports: VIEWPORTS,
    evidence: {
      sides: {
        before: { badge: 'BEFORE', chip: 'main' },
        after: { badge: 'AFTER', chip: 'This branch' },
      },
    },
  };

  const content = {
    $schema: `${schemas}/evidence.content.schema.json`,
    ticket: 'T-1',
    summary: 'Describe the change in one line',
    intro: { headline: 'WHAT CHANGED' },
    outro: { headline: 'REVIEW THE CHANGE' },
    viewports: [
      {
        name: 'desktop',
        sides: [
          side('desktop', 'before', 'Before', 'What the page did before this change.'),
          side('desktop', 'after', 'After', 'What it does now.'),
        ],
      },
      {
        name: 'mobile',
        orientation: 'portrait',
        sides: [
          side('mobile', 'before', 'Before', 'The same screen on a phone, before.'),
          side('mobile', 'after', 'After', 'The same screen on a phone, now.'),
        ],
      },
    ],
  };

  return {
    'leclap.config.json': json(config),
    'evidence/content.example.json': json(content),
    'evidence/flow.mjs': FLOW,
  };
}
