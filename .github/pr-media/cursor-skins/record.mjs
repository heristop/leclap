// Records page.html with LeClap's own pointer recorder (the capture, and the track with the page cursor under it), and
// takes the phone still.
// `node record.mjs <playwright-core dir> <out dir>`, once the engine is built.
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { recordCursor } from '../../../packages/ffmpeg-video-composer/dist/index.js';

const [playwright, out] = process.argv.slice(2).map((path) => resolve(path));
const { chromium } = await import(pathToFileURL(join(playwright, 'index.mjs')).href);
const size = { width: 1280, height: 720 };

await mkdir(out, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: size, recordVideo: { dir: out, size } });
const page = await context.newPage();
const cursor = recordCursor(page, { size });

await page.goto(pathToFileURL(join(import.meta.dirname, 'page.html')).href);
await cursor.move(640, 660, { steps: 1 });
await page.waitForTimeout(500);
await cursor.click(page.locator('#demo'));
await page.waitForTimeout(500);
await cursor.move(306, 420);
await page.waitForTimeout(700);
await cursor.click(page.locator('#name'));
await page.keyboard.type('Second take', { delay: 45 });
await page.waitForTimeout(400);
await cursor.move(1000, 300);
await page.waitForTimeout(600);
await cursor.move(450, 290);
await page.waitForTimeout(500);
await cursor.drag({ x: 450, y: 290 }, { x: 820, y: 290 });
await page.waitForTimeout(500);
const refused = await page.locator('#export').boundingBox();

await cursor.move(refused.x + refused.width / 2, refused.y + refused.height / 2, { steps: 16 });
await page.waitForTimeout(1800);

const video = page.video();

await context.close();
await rename(await video.path(), join(out, 'page.webm'));
await writeFile(join(out, 'page.cursor.json'), JSON.stringify(cursor.track()));

const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });

await phone.goto(pathToFileURL(join(import.meta.dirname, 'phone.html')).href);
await phone.screenshot({ path: join(out, 'phone.png') });
await browser.close();
