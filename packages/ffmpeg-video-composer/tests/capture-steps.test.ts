import { describe, expect, it } from 'vitest';
import { flowFromSteps, recordCursor, type CaptureStep, type FlowContext } from '@/services/capture';

function setup() {
  const calls: string[] = [];
  const box = { x: 10, y: 20, width: 100, height: 40 };
  const locator = (selector: string) => ({
    first: () => locator(selector),
    boundingBox: async () => box,
    fill: async (text: string) => {
      calls.push(`fill ${selector} ${text}`);
    },
    waitFor: async () => {
      calls.push(`waitFor ${selector}`);
    },
  });
  const page = {
    goto: async (url: string) => {
      calls.push(`goto ${url}`);
    },
    locator,
    keyboard: {
      press: async (key: string) => {
        calls.push(`press ${key}`);
      },
    },
    mouse: {
      move: async () => undefined,
      down: async () => {
        calls.push('down');
      },
      up: async () => {
        calls.push('up');
      },
    },
    waitForTimeout: async (ms: number) => {
      calls.push(`wait ${ms}`);
    },
  };
  const cursor = recordCursor(page, { size: { width: 800, height: 600 }, now: () => 0 });
  const ctx = {
    page,
    cursor,
    viewport: { name: 'desktop', width: 800, height: 600 },
    baseUrl: 'http://localhost:4173',
  } as unknown as FlowContext;

  return { calls, ctx, cursor };
}

describe('flowFromSteps', () => {
  it('opens the base URL, then runs the steps in order, clicking through the cursor recorder', async () => {
    const { calls, ctx, cursor } = setup();
    const steps: CaptureStep[] = [
      { action: 'click', selector: '#add' },
      { action: 'type', selector: '#title', text: 'Buy milk' },
      { action: 'waitFor', selector: '#done' },
    ];

    await flowFromSteps(steps)(ctx);

    expect(calls.filter((call) => call !== 'wait 90')).toEqual([
      'goto http://localhost:4173',
      'down',
      'up',
      'fill #title Buy milk',
      'waitFor #done',
    ]);
    // The click lands on the element's centre: (10 + 50, 20 + 20).
    const events = cursor.track().events.filter((event) => event.type !== 'move');

    expect(events.map((event) => [event.type, event.x, event.y])).toEqual([
      ['down', 60, 40],
      ['up', 60, 40],
    ]);
  });

  it('presses keys, waits and follows a relative goto', async () => {
    const { calls, ctx } = setup();

    await flowFromSteps([
      { action: 'goto', url: '/settings' },
      { action: 'press', key: 'Enter' },
      { action: 'wait', ms: 250 },
    ])(ctx);

    expect(calls).toEqual(['goto http://localhost:4173', 'goto /settings', 'press Enter', 'wait 250']);
  });

  it('refuses a file: goto before any page call', async () => {
    const { calls, ctx } = setup();

    await expect(flowFromSteps([{ action: 'goto', url: 'file:///etc/hosts' }])(ctx)).rejects.toMatchObject({
      code: 'capture_host_refused',
    });
    expect(calls).toEqual([]);
  });

  it('refuses an ftp:, data: or chrome: goto too', async () => {
    const { calls, ctx } = setup();

    for (const url of ['ftp://example.com/x', 'data:text/html,hi', 'chrome://settings']) {
      await expect(flowFromSteps([{ action: 'goto', url }])(ctx)).rejects.toMatchObject({
        code: 'capture_host_refused',
      });
    }

    expect(calls).toEqual([]);
  });
});
