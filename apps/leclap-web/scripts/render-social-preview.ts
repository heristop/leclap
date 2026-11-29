// Renders the GitHub social preview (.github/media/social-preview.png, 1280x640) from the web app's own
// Clappy component, so the card can never drift from the mascot the site draws. Run `pnpm render:social-preview`.
//
// The card is laid out once on a 1280x640 box, every glyph and the mascot inside a 40px safe area (GitHub,
// X, LinkedIn and Slack crop or overlay the edges), then screenshotted in Chromium at 2x and scaled down
// by ffmpeg so the ink and the wordmark are antialiased. A 1200x630 export of the same layout (the og:image
// ratio) is written beside it when `--og <file>` is given.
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

const WIDTH = 1280;
const HEIGHT = 640;
const SAFE = 40;
const INK = '#141416';
const LAVENDER = '#7C83FD';
const PINK = '#FF8AAE';
const MUTED = '#C9CBE0';

/** Where the mascot's drawing sits on the card, and how wide; tuned so the open clapper stays inside the safe area. */
const CLAPPY = { width: 520, left: 84, top: 96 };
const TYPE_LEFT = 690;
const TAGLINE = ['JSON TEMPLATE ENGINE', 'FOR DETERMINISTIC VIDEO'];

const server = await createServer({
  root: webDir,
  appType: 'custom',
  logLevel: 'error',
  server: { middlewareMode: true },
});

try {
  const { Clappy } = await server.ssrLoadModule('/src/presentation/components/clappy/clappy.tsx');
  const mascot: string = renderToStaticMarkup(
    createElement(Clappy, {
      size: CLAPPY.width,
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
  const font = pathToFileURL(path.resolve(repoDir, 'packages/leclap-creative-kit/src/library/fonts/Oswald.ttf')).href;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Oswald;src:url("${font}");font-weight:200 700}
*{margin:0;box-sizing:border-box}
body{width:${WIDTH}px;height:${HEIGHT}px;overflow:hidden;background:${INK};position:relative;font-family:Oswald,sans-serif}
.glow{position:absolute;inset:0;background:radial-gradient(ellipse 520px 440px at ${CLAPPY.left + CLAPPY.width / 2}px 330px,${LAVENDER}38,transparent 70%)}
.floor{position:absolute;left:${CLAPPY.left + 70}px;width:${CLAPPY.width - 140}px;top:${CLAPPY.top + 440}px;height:22px;border-radius:50%;background:rgba(5,4,14,.7);filter:blur(8px)}
.mascot{position:absolute;left:${CLAPPY.left}px;top:${CLAPPY.top}px;display:flex;transform:rotate(-2deg);transform-origin:50% 92%}
.type{position:absolute;left:${TYPE_LEFT}px;right:${SAFE}px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center}
.word{align-self:flex-start;font-size:196px;font-weight:700;line-height:1;letter-spacing:-.01em;margin-left:-.035em;padding:0 .06em .04em 0;
background:linear-gradient(90deg,${LAVENDER},${PINK});-webkit-background-clip:text;background-clip:text;color:transparent}
.tag{margin-top:18px;font-size:30px;font-weight:500;line-height:1.35;letter-spacing:.16em;color:${MUTED};white-space:nowrap}
</style></head><body><div class="glow"></div><div class="floor"></div>
<div class="mascot">${mascot}</div>
<div class="type"><div class="word">LeClap</div>${TAGLINE.map((line) => `<div class="tag">${line}</div>`).join('')}</div>
</body></html>`;

  mkdirSync(scratch, { recursive: true });
  const page = path.resolve(scratch, 'card.html');

  writeFileSync(page, html);

  const browser = await chromium.launch();

  try {
    const tab = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 2 });

    await tab.goto(pathToFileURL(page).href);
    await tab.evaluate(() => document.fonts.ready);
    await tab.screenshot({ path: path.resolve(scratch, 'card@2x.png') });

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

    console.log('content box', box);
  } finally {
    await browser.close();
  }

  const scale = (width: number, height: number, out: string, extra: string[]) =>
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-i',
        path.resolve(scratch, 'card@2x.png'),
        '-vf',
        `scale=${width}:${height}:flags=lanczos`,
        ...extra,
        '-update',
        '1',
        out,
      ],
      { stdio: 'inherit' }
    );

  scale(WIDTH, HEIGHT, output, ['-pix_fmt', 'rgb24']);
  console.log(`Rendered ${output} (${Math.round(statSync(output).size / 1024)} KB)`);

  const og = process.argv.indexOf('--og');

  if (og !== -1) {
    // The same layout on 1200x630: scaled to fit by width and centred, ink-coloured bars top and bottom.
    const target = path.resolve(process.argv[og + 1] ?? '');

    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-i',
        output,
        '-vf',
        `scale=1200:600:flags=lanczos,pad=1200:630:0:15:${INK}`,
        '-update',
        '1',
        target,
      ],
      { stdio: 'inherit' }
    );
    console.log(`Rendered ${target}`);
  }
} finally {
  await server.close();
}
