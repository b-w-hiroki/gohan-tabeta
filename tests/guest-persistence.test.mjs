// Verify the first guest meal through the UI, without seeding auth or meal data.
import assert from 'node:assert/strict';
import { openPage, assertNoErrors, PHONES } from './helpers.mjs';

export default {
  async 'a first-time guest sees exactly one saved breakfast after reload'({ browser, base }) {
    const name = 'テスト用おにぎり';
    for (const device of PHONES) {
      const page = await openPage(browser, base, { device, local: false, cloud: false });
      try {
        // Keep "today" stable even if the suite runs across midnight.
        await page.clock.setFixedTime(new Date('2026-06-15T12:00:00Z'));
        const breakfast = page.locator('.meal-breakfast');
        const rows = breakfast.locator('.item-main');
        const confirmMeal = async (stage) => {
          const label = `${device}: ${stage}`;
          const item = rows.filter({ has: page.getByText(name, { exact: true }) });
          await item.waitFor({ state: 'visible', timeout: 5000 });
          assert.equal(await rows.count(), 1, `${label}: breakfast row count`);
          assert.match(await item.innerText(), /\b150\s*kcal\b/i, `${label}: saved calories`);
          assert.equal(await page.locator('.auth-card').isVisible(), false, `${label}: no login prompt`);
        };

        await page.goto(`${base}/app.html`);
        await page.locator('.launch-welcome').waitFor();
        await page.locator('.launch-actions .primary').click();
        await page.locator('.cal-grid').waitFor();
        await page.getByRole('link', { name: '今日の記録' }).click();
        await page.locator('.tab-breakfast').click();
        await breakfast.waitFor();
        assert.equal(await rows.count(), 0, `${device}: fresh guest starts empty`);

        await breakfast.locator('.primary-soft').click();
        const sheet = page.locator('.sheet');
        await sheet.locator('input[type=text]').fill(name);
        await sheet.locator('input[type=number]').first().fill('150');
        await sheet.locator('button.primary').click();
        await sheet.waitFor({ state: 'hidden' });
        await confirmMeal('after save');

        await page.reload();
        await page.locator('.tab-breakfast').click();
        await confirmMeal('after reload');
        assertNoErrors(page, device);
      } finally {
        await page.context().close();
      }
    }
  },
};
