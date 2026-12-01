import { test, expect, type Page } from '@playwright/test';

// The home page's touch floor: everything a finger can press is at least 44 px square, counting a hit area a
// ::before or ::after grows around a smaller glyph.

const smallTargets = (page: Page) =>
  page.evaluate(() => {
    const px = (value: string) => (value.endsWith('px') ? Number.parseFloat(value) : 0);
    const hitBox = (element: Element) => {
      const box = element.getBoundingClientRect();
      let { width, height } = box;

      for (const pseudo of ['::before', '::after']) {
        const style = getComputedStyle(element, pseudo);

        if (style.content === 'none' || style.position !== 'absolute') continue;

        width = Math.max(width, box.width - px(style.left) - px(style.right), px(style.width));
        height = Math.max(height, box.height - px(style.top) - px(style.bottom), px(style.height));
      }

      return { width: Math.round(width), height: Math.round(height) };
    };

    return [...document.querySelectorAll('main button, main summary, main [role="tab"]')]
      .filter((element) => !element.closest('[aria-hidden="true"], [inert]'))
      .map((element) => ({
        name: element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 40),
        ...hitBox(element),
      }))
      .filter(({ width, height }) => width > 0 && height > 0 && (width < 44 || height < 44));
  });

test('nothing tappable on the home page is under 44 px at 390', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('main [role="tab"]').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  // Let the client take over from the prerendered markup.
  await page.waitForTimeout(1500);

  expect(await smallTargets(page)).toEqual([]);
});
