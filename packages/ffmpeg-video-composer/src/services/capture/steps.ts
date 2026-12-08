// A flow written as data: what the MCP `record_capture` tool runs (A6), and anything else that has no flow file.
import { CaptureError } from './errors';
import type { FlowContext } from './types';

export type CaptureStep =
  | { action: 'goto'; url: string }
  | { action: 'click'; selector: string }
  | { action: 'type'; selector: string; text: string }
  | { action: 'press'; key: string }
  | { action: 'waitFor'; selector: string }
  | { action: 'wait'; ms: number };

const MAX_WAIT_MS = 60_000;

// A relative URL resolves against the base; an absolute one must be http(s). Which host is the network layer's call.
function checkGoto(url: string, baseUrl: string): void {
  try {
    const { protocol } = new URL(url, baseUrl);

    if (protocol === 'http:' || protocol === 'https:') return;

    throw new CaptureError('capture_host_refused', `goto ${url}: only http and https URLs can be captured`);
  } catch (error) {
    if (error instanceof CaptureError) throw error;

    throw new CaptureError('capture_host_refused', `goto ${url}: not a URL this capture can open`);
  }
}

async function runStep(step: CaptureStep, { page, cursor }: FlowContext): Promise<void> {
  switch (step.action) {
    case 'goto':
      await page.goto(step.url);

      return;
    case 'click':
      await cursor.click(page.locator(step.selector).first());

      return;
    case 'type':
      await page.locator(step.selector).first().fill(step.text);

      return;
    case 'press':
      await page.keyboard.press(step.key);

      return;
    case 'waitFor':
      await page.locator(step.selector).first().waitFor();

      return;
    case 'wait':
      await page.waitForTimeout(Math.min(Math.max(0, step.ms), MAX_WAIT_MS));

      return;
    default:
      throw new Error(`unknown capture step ${JSON.stringify(step)}`);
  }
}

/** The flow of a step list: it opens the base URL first, then runs the steps in order. */
export function flowFromSteps(steps: CaptureStep[]): (ctx: FlowContext) => Promise<void> {
  return async (ctx) => {
    // Every goto is checked before the page is touched: a refused step leaves no half-driven page behind.
    for (const step of steps) if (step.action === 'goto') checkGoto(step.url, ctx.baseUrl);

    await ctx.page.goto(ctx.baseUrl);

    await steps.reduce(async (done, step) => {
      await done;
      await runStep(step, ctx);
    }, Promise.resolve());
  };
}
