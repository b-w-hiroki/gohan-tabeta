// Inject a real IndexedDB transaction abort, without using auth or production data.
import assert from 'node:assert/strict';
import { openPage, assertNoErrors, PHONES } from './helpers.mjs';

export default {
  async 'guest can retry an aborted meal save without duplicates'({ browser, base }) {
    for (const device of PHONES) {
      const page = await openPage(browser, base, { device, local: false });
      try {
        await page.addInitScript(() => {
          window.qaMealWrites = { abortNext: false, writes: 0, aborts: 0 };
          const put = IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.put = function (...args) {
            const req = Reflect.apply(put, this, args);
            if (this.name === 'days' && this.transaction.db.name === 'gohan-tabeta') {
              window.qaMealWrites.writes++;
              if (window.qaMealWrites.abortNext) {
                window.qaMealWrites.abortNext = false;
                this.transaction.addEventListener('abort', () => { window.qaMealWrites.aborts++; }, { once: true });
                this.transaction.abort();
              }
            }
            return req;
          };
        });
        await page.clock.setFixedTime(new Date('2026-06-15T12:00:00Z'));
        const breakfast = page.locator('.meal-breakfast');
        const rows = breakfast.locator('.item-main');
        const sheet = page.locator('.sheet');
        const form = sheet.locator('form');
        const name = sheet.getByRole('textbox', { name: '料理名' });
        const kcal = sheet.getByRole('spinbutton', { name: 'カロリー (kcal)' });
        const save = sheet.getByRole('button', { name: '保存', exact: true });
        const remove = sheet.getByRole('button', { name: '削除', exact: true });
        const menu = sheet.getByRole('checkbox', { name: /マイメニューに保存/ });
        const alert = sheet.getByRole('alert');
        const arm = () => page.evaluate(() => { window.qaMealWrites.abortNext = true; });
        const persisted = () => page.evaluate(async () => {
          const db = await import('/js/db.js');
          return (await db.localStore.getAllDays()).flatMap((d) => d.meals.breakfast.items);
        });
        const original = { name: 'テスト用おにぎり', kcal: 150 };
        const edited = { name: 'テスト用おにぎり', kcal: 200 };

        await page.goto(`${base}/app.html`);
        await page.locator('.launch-actions .primary').click();
        await page.locator('.cal-grid').waitFor();
        await page.getByRole('link', { name: '今日の記録' }).click();
        await page.locator('.tab-breakfast').click();
        await breakfast.locator('.primary-soft').click();
        await name.fill(original.name);
        await kcal.fill('150');
        await menu.check();
        await arm();
        await save.click();
        await alert.waitFor();
        assert.match(await alert.innerText(), /入力は残っています/);
        assert.equal(await name.evaluate((el) => el.value), original.name, device);
        assert.equal(await kcal.evaluate((el) => el.value), '150', device);
        assert.equal(await rows.count(), 0, device);
        assert.deepEqual(await persisted(), [], device);
        assert.equal(await page.evaluate(() => localStorage.getItem('myFoods')), null, device);

        // Two submissions in the same turn must still produce one write on retry.
        await form.evaluate((el) => { el.requestSubmit(); el.requestSubmit(); });
        await sheet.waitFor({ state: 'hidden' });
        await rows.first().waitFor();
        assert.equal(await rows.count(), 1, device);
        assert.deepEqual(await persisted(), [original], device);
        assert.deepEqual(await page.evaluate(() => window.qaMealWrites), { abortNext: false, writes: 2, aborts: 1 }, device);
        assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('myFoods'))), [original], device);
        await page.reload();
        await page.locator('.tab-breakfast').click();
        await rows.first().waitFor();
        assert.equal(await rows.count(), 1, device);
        assert.match(await rows.first().innerText(), /150\s*kcal/i);

        // Edit and delete use the same save path. An abort must preserve the old meal.
        await rows.first().click();
        await kcal.fill('200');
        await arm();
        await save.click();
        await alert.waitFor();
        assert.deepEqual(await persisted(), [original], device);
        assert.equal(await kcal.evaluate((el) => el.value), '200', device);
        await save.click();
        await sheet.waitFor({ state: 'hidden' });
        await page.getByRole('button', { name: /200kcal を編集/ }).waitFor();
        assert.deepEqual(await persisted(), [edited], device);

        await rows.first().click();
        await arm();
        await remove.click();
        await alert.waitFor();
        assert.match(await alert.innerText(), /削除できませんでした/);
        assert.deepEqual(await persisted(), [edited], device);
        await remove.click();
        await sheet.waitFor({ state: 'hidden' });
        await rows.first().waitFor({ state: 'hidden' });
        await page.reload();
        await page.locator('.tab-breakfast').click();
        await breakfast.waitFor();
        assert.equal(await rows.count(), 0, device);
        assert.deepEqual(await persisted(), [], device);
        assertNoErrors(page, device);
      } finally {
        await page.context().close();
      }
    }
  },
};
