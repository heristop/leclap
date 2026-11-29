// Renders the GitHub social preview (.github/media/social-preview.png, 1280x640) from the web app's own
// Clappy component, so the card can never drift from the mascot the site draws. Run `pnpm render:social-preview`.
//
// The GitHub card is laid out on a 1280x640 box, every glyph and the mascot inside a 40px safe area (GitHub,
// X, LinkedIn and Slack crop or overlay the edges), then screenshotted in Chromium at 2x and scaled down
// by ffmpeg so the ink and the wordmark are antialiased. `--og <file>` also lays out a
// native 1200x630 card (the og:image ratio: its own layout, not a scaled or padded copy) into that file.
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = path.resolve(webDir, '../..');
const scratch = path.resolve(repoDir, '.artifacts/social-preview');
const output = path.resolve(repoDir, '.github/media/social-preview.png');

const SAFE = 40;
const INK = '#141416';
const LAVENDER = '#7C83FD';
const PINK = '#FF8AAE';
const MUTED = '#C9CBE0';
const TAGLINE = ['DETERMINISTIC VIDEO ENGINE', 'FOR AI AGENTS'];

interface Layout {
  width: number;
  height: number;
  /** Where the mascot's drawing sits on the card, and how wide; tuned so the open clapper stays inside the safe area. */
  clappy: { width: number; left: number; top: number };
  typeLeft: number;
  wordmark: number;
  tagline: number;
}

const GITHUB: Layout = {
  width: 1280,
  height: 640,
  clappy: { width: 520, left: 84, top: 96 },
  typeLeft: 690,
  wordmark: 196,
  tagline: 30,
};
// The og:image ratio is 1.91:1, so this is its own layout rather than the GitHub card scaled and padded.
const OG: Layout = {
  width: 1200,
  height: 630,
  clappy: { width: 500, left: 64, top: 94 },
  typeLeft: 640,
  wordmark: 184,
  tagline: 28,
};

const server = await createServer({
  root: webDir,
  appType: 'custom',
  logLevel: 'error',
  server: { middlewareMode: true },
});

try {
  const { Clappy } = await server.ssrLoadModule('/src/presentation/components/clappy/clappy.tsx');
  const font = pathToFileURL(path.resolve(repoDir, 'packages/leclap-creative-kit/src/library/fonts/Oswald.ttf')).href;
  const browser = await chromium.launch();

  mkdirSync(scratch, { recursive: true });

  /** Lays the card out natively at the layout's size, screenshots it at 2x, and scales it down by ffmpeg. */
  const render = async (layout: Layout, name: string, out: string, extra: string[]) => {
    const { width, height, clappy } = layout;
    const mascot: string = renderToStaticMarkup(
      createElement(Clappy, {
        size: clappy.width,
        shadow: false,
        followPointer: false,
        clapOnClick: false,
        angle: -34,
        armL: 30,
        armR: 142,
        mood: 'grin',
        lookX: 0.3,
        lookY: -0.05,
      })
    );
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Oswald;src:url("${font}");font-weight:200 700}
*{margin:0;box-sizing:border-box}
svg{overflow:visible}
body{width:${width}px;height:${height}px;overflow:hidden;background:${INK};position:relative;font-family:Oswald,sans-serif}
.glow{position:absolute;inset:0;background:radial-gradient(ellipse ${clappy.width}px 440px at ${clappy.left + clappy.width / 2}px ${height / 2 + 10}px,${LAVENDER}38,transparent 70%)}
.floor{position:absolute;left:${clappy.left + 70}px;width:${clappy.width - 140}px;top:${clappy.top + 440}px;height:22px;border-radius:50%;background:rgba(5,4,14,.7);filter:blur(8px)}
.mascot{position:absolute;left:${clappy.left}px;top:${clappy.top}px;display:flex;transform:rotate(-2deg);transform-origin:50% 92%}
.type{position:absolute;left:${layout.typeLeft}px;right:${SAFE}px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center}
.word{align-self:flex-start;font-size:${layout.wordmark}px;font-weight:700;line-height:1;letter-spacing:-.01em;margin-left:-.035em;padding:0 .06em .04em 0;
background:linear-gradient(90deg,${LAVENDER},${PINK});-webkit-background-clip:text;background-clip:text;color:transparent}
.tag{margin-top:18px;font-size:${layout.tagline}px;font-weight:500;line-height:1.35;letter-spacing:.16em;color:${MUTED};white-space:nowrap}
</style></head><body><div class="glow"></div><div class="floor"></div>
<div class="mascot">${mascot}</div>
<div class="type"><div class="word">LeClap</div>${TAGLINE.map((line) => `<div class="tag">${line}</div>`).join('')}</div>
</body></html>`;
    const page = path.resolve(scratch, `${name}.html`);
    const shot = path.resolve(scratch, `${name}@2x.png`);

    writeFileSync(page, html);

    const tab = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });

    await tab.goto(pathToFileURL(page).href);
    await tab.evaluate(() => document.fonts.ready);
    await tab.screenshot({ path: shot });

    // Where the card's ink actually lands, to hold it to the safe area.
    const box = await tab.evaluate(() => {
      const rects = [...document.querySelectorAll('.word, .tag, svg *')].map((el) => el.getBoundingClientRect());

      return rects
        .filter((rect) => rect.width > 0)
        .reduce(
          (acc, rect) => ({
            left: Math.min(acc.left, rect.left),
            top: Math.min(acc.top, rect.top),
            right: Math.max(acc.right, rect.right),
            bottom: Math.max(acc.bottom, rect.bottom),
          }),
          { left: 1e9, top: 1e9, right: -1e9, bottom: -1e9 }
        );
    });

    await tab.close();
    console.log(name, 'content box', box);

    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-i',
        shot,
        '-vf',
        `scale=${width}:${height}:flags=lanczos`,
        ...extra,
        '-update',
        '1',
        out,
      ],
      { stdio: 'inherit' }
    );
    console.log(`Rendered ${out} (${Math.round(statSync(out).size / 1024)} KB)`);
  };

  try {
    await render(GITHUB, 'github', output, ['-pix_fmt', 'rgb24']);

    const og = process.argv.indexOf('--og');

    if (og !== -1) {
      await render(OG, 'og', path.resolve(process.argv[og + 1] ?? ''), ['-q:v', '3']);
    }
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
