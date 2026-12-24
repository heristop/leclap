import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

// A `keep` edit reads the clip on its own clock, so the engine first lists the packets of the clip and refuses one whose
// timestamps jump for hours. This runs the listing in the real ffmpeg.wasm core: it must let an ordinary clip through,
// and stop the other before the render.
//
// Needs FFmpeg on PATH, to write the clips, and the dev server:  pnpm --filter @leclap/web dev

const HOURS = 5 * 3600;

function writeClip(file: string, args: string[] = []): string {
  const inputs = ['-f', 'lavfi', '-i', 'testsrc=s=320x180:r=30:d=4', '-f', 'lavfi', '-i', 'sine=r=48000:d=4'];
  const codecs = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac'];

  execFileSync('ffmpeg', ['-v', 'error', '-y', ...inputs, ...codecs, ...args, file]);

  return readFileSync(file).toString('base64');
}

// Renders the clip with two windows kept, 2.5 s in all, and gives back the length of the video or why there is none.
async function renderKept(page: Page, clip: string): Promise<{ seconds?: number; error?: string }> {
  await page.goto('/studio');

  return page.evaluate(async (base64) => {
    const { coreCompilationService } = await import('/src/application/usecases/coreCompilationService.ts');
    const bytes = Uint8Array.from(atob(base64), (char) => char.codePointAt(0) ?? 0);
    const keep = [
      [0, 1],
      [1.5, 3],
    ];

    try {
      const { url } = await coreCompilationService.compileVideo(
        {
          template: {
            id: 'clip-clock',
            descriptor: {
              global: { musicEnabled: false },
              sections: [{ name: 'take', type: 'project_video', options: { keep } }],
            },
          },
          formData: {},
          files: [new File([bytes], 'take.mp4', { type: 'video/mp4' })],
          videoConfig: { orientation: 'landscape', scale: '320:180' },
          preset: 'ultrafast',
        },
        () => {}
      );
      const video = Object.assign(document.createElement('video'), { src: url });

      await new Promise((resolve, reject) => {
        video.addEventListener('loadedmetadata', resolve, { once: true });
        video.addEventListener('error', reject, { once: true });
      });

      return { seconds: video.duration };
    } catch (error) {
      return { error: String(error) };
    }
  }, clip);
}

test('an ordinary clip renders with the windows kept', async ({ page }, info) => {
  test.setTimeout(5 * 60 * 1000);

  const result = await renderKept(page, writeClip(info.outputPath('take.mp4')));

  expect(result.error).toBeUndefined();
  expect(result.seconds).toBeCloseTo(2.5, 0);
});

for (const [kind, reason] of [
  ['a', 'its sound jumps ahead by 5 h'],
  ['v', 'its picture stands still for 5 h'],
]) {
  test(`a clip is refused when ${reason}`, async ({ page }, info) => {
    test.setTimeout(5 * 60 * 1000);

    const jump = [`-bsf:${kind}`, `setts=ts='TS+if(gt(TS*TB,2),${HOURS}/TB,0)'`, '-bf', '0'];
    const result = await renderKept(page, writeClip(info.outputPath('take.mp4'), jump));

    expect(result.error).toContain(reason);
  });
}
