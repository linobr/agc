import { expect } from '@playwright/test';

export async function onScreen(page, ids) {
  for (const id of ids) {
    const field = page.locator('#' + id);
    await expect(field).toBeInViewport({ ratio: .99 });
    if (await field.isEnabled()) {
      await expect.poll(() => field.evaluate(el => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      }), { message: id + ' must respond to a tap' }).toBe(true);
    }
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
}
