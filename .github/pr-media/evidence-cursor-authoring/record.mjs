// A product-like fixture page (a light canvas with a dark sidebar), driven through capture-cursor.mjs, recorded with
// the page cursor (kind) in each track: <dir>/text (over a paragraph, a button, a field and back, for the I-beam over
// plain page text), <dir>/skin (a toggle clicked, for the custom cursor image and the house loop) and <dir>/hidden
// (the same toggle, for a viewport that keeps the house look: no cursor). It also draws <dir>/pen.png, the project's
// own cursor image: a 64 px lavender pointer with a white rim on a transparent ground, its tip at [6, 4].
// usage (from the repository root): node .github/pr-media/evidence-cursor-authoring/record.mjs build/evidence-cursor-authoring
import { createRequire } from 'node:module';
import { renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { recordCursor } from '../../../examples/evidence-ci/capture-cursor.mjs';

const require = createRequire(path.resolve('apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');
const [dir] = process.argv.slice(2);
const size = { width: 1024, height: 768 };
const html = `<!doctype html><html><head><style>
body{margin:0;font:15px/1.4 -apple-system,Helvetica,Arial,sans-serif;display:flex;height:100vh;background:#f6f6f8;color:#1b1b20}
aside{width:250px;background:#1c1d24;color:#e9e9ef;padding:28px 22px;box-sizing:border-box}
aside h3{margin:0 0 22px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#9a9bab}
.row{display:flex;justify-content:space-between;align-items:center;margin:16px 0}
.sw{cursor:pointer;width:42px;height:24px;border-radius:12px;background:#4a4b57;position:relative;transition:background .2s}
.sw::after{content:'';position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:9px;background:#fff;transition:left .2s}
.sw.on{background:#7c83fd}.sw.on::after{left:21px}
main{flex:1;padding:36px 44px}
.tabs{display:flex;gap:6px;margin-bottom:26px}.tab{padding:8px 16px;border-radius:8px;color:#5a5b66}
.tab{cursor:pointer}.tab.on{background:#fff;color:#1b1b20;box-shadow:0 1px 3px #0002}
.card{background:#fff;border-radius:14px;padding:26px;box-shadow:0 2px 10px #0001;margin-bottom:18px}
button{cursor:pointer;font:inherit;border:0;border-radius:9px;padding:11px 20px;background:#7c83fd;color:#fff;transition:transform .1s}
button:active{transform:scale(.97)}
.list div{padding:10px 0;border-bottom:1px solid #eee}.toast{position:fixed;right:28px;bottom:28px;background:#1b1b20;color:#fff;padding:12px 18px;border-radius:10px;opacity:0;transition:opacity .25s}
.toast.on{opacity:1}
a{color:#5b62e8;margin-left:14px}input{font:inherit;border:1px solid #ddd;border-radius:9px;padding:10px 12px;width:220px;margin-right:12px}
</style></head><body>
<aside><h3>Settings</h3>
<div class="row">Autoplay <div class="sw" id="sw1"></div></div>
<div class="row">Captions <div class="sw on" id="sw2"></div></div>
<div class="row">Music <div class="sw" id="sw3"></div></div></aside>
<main><div class="tabs"><div class="tab on" id="t1">Projects</div><div class="tab" id="t2">Templates</div><div class="tab" id="t3">Exports</div></div>
<div class="card"><h2 style="margin:0 0 8px">Spring launch</h2><p style="margin:0 0 18px;color:#666">3 clips, 42 s, landscape</p>
<input id="name" placeholder="Clip name"><button id="add">Add a clip</button><a href="#" id="docs">View the docs</a></div>
<div class="card list"><div>Intro, 6 s</div><div>Product shot, 14 s</div><div id="new" style="display:none">New clip, 8 s</div></div>
</main><div class="toast" id="toast">Clip added</div>
<script>
add.onclick=()=>{document.getElementById('new').style.display='block';toast.classList.add('on');setTimeout(()=>toast.classList.remove('on'),1600)};
for (const id of ['sw1','sw2','sw3']) document.getElementById(id).onclick=(e)=>e.currentTarget.classList.toggle('on');
for (const id of ['t1','t2','t3']) document.getElementById(id).onclick=(e)=>{document.querySelectorAll('.tab').forEach(t=>t.classList.remove('on'));e.currentTarget.classList.add('on')};
</script></body></html>`;

async function record(name, flow, pageHtml = html) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: size, recordVideo: { dir, size } });
  const page = await context.newPage();
  const cursor = recordCursor(page, { size });

  await page.goto(`data:text/html,${encodeURIComponent(pageHtml)}`);
  await page.waitForTimeout(500);
  await flow(page, cursor);
  const video = page.video();
  await context.close();
  await browser.close();
  renameSync(await video.path(), path.join(dir, `${name}.webm`));
  writeFileSync(path.join(dir, `${name}.cursor.json`), `${JSON.stringify(cursor.track(), null, 2)}\n`);
  console.log(path.join(dir, `${name}.webm`));
}

// The project's cursor image, drawn by the browser and screenshot on a transparent ground.
async function pen() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 64, height: 64 } });
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">' +
    '<path d="M6 4 L54 30 L32 36 L22 58 Z" fill="#7c83fd" stroke="#ffffff" stroke-width="5" stroke-linejoin="round"/>' +
    '<circle cx="31" cy="33" r="5" fill="#ffffff"/></svg>';

  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  writeFileSync(path.join(dir, 'pen.png'), await page.screenshot({ omitBackground: true }));
  await browser.close();
  console.log(path.join(dir, 'pen.png'));
}

// Slowly across a line of text, onto the button, into the field, and out to the blank canvas.
await record('text', async (page, cursor) => {
  const line = await page.locator('.card p').boundingBox();
  const item = await page.locator('.list div').nth(1).boundingBox();

  await cursor.move(line.x - 40, line.y + line.height / 2, { steps: 1 });
  await page.waitForTimeout(500);
  // The paragraph box spans the card; its text ends about 170 px in.
  await cursor.move(line.x + 165, line.y + line.height / 2, { steps: 30 });
  await page.waitForTimeout(500);
  await cursor.move(item.x + 60, item.y + item.height / 2, { steps: 18 });
  await page.waitForTimeout(500);
  await cursor.click(page.locator('#add'), { steps: 18 });
  await page.waitForTimeout(400);
  await cursor.click(page.locator('#name'), { steps: 18 });
  await page.waitForTimeout(500);
  await cursor.move(760, 640, { steps: 18 });
  await page.waitForTimeout(1200);
});

for (const name of ['skin', 'hidden']) {
  await record(name, async (page, cursor) => {
    await cursor.move(560, 520, { steps: 1 });
    await page.waitForTimeout(500);
    await cursor.click(page.locator('#sw1'), { steps: 24 });
    await page.waitForTimeout(500);
    await cursor.click(page.locator('#add'), { steps: 24 });
    await page.waitForTimeout(1600);
  });
}

await pen();
