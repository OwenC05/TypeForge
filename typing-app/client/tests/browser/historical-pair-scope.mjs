// Run against the production build with PLAYWRIGHT_MODULE and BROWSER_PORT set.
import assert from 'node:assert/strict';
import test from 'node:test';
import { preview } from 'vite';
import { launchBrowser } from './browser-engine.mjs';

test('reopening an older General result keeps its measured timing while the current focus uses newer runs', async t => {
  const port = Number(process.env.BROWSER_PORT ?? 5367);
  const base = `http://127.0.0.1:${port}`;
  const server = await preview({preview: {host: '127.0.0.1', port, strictPort: true}, logLevel: 'error'});
  t.after(() => server.close());
  const {browser} = await launchBrowser();
  t.after(() => browser.close());
  const context = await browser.newContext();
  await context.addInitScript(() => { Math.random = () => 0.999999; });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let timings = 0;
  async function general(passages, thMs) {
    await page.goto(base + '/?practice=general&duration=30');
    await page.locator('#typing-input').focus();
    for (let sentence = 0; sentence < passages; sentence++) {
      const text = (await page.locator('#target-description').innerText()).replace('Passage to copy: ', '') + ' ';
      for (let i = 0; i < text.length; i++) {
        const isPair = i > 0 && text.slice(i - 1, i + 1) === 'th';
        await page.clock.runFor(isPair ? thMs : 40);
        await page.keyboard.press(text[i] === ' ' ? 'Space' : text[i]);
        if (isPair) timings++;
      }
    }
    await page.clock.fastForward(30000);
    await page.locator('#save-state').filter({hasText: 'Saved in this browser'}).waitFor();
    await page.getByRole('button', {name: 'Inspect letters and run details'}).click();
    await page.locator('#full-result').click();
    await page.getByLabel('Pair on this run').selectOption('th');
    return page.url();
  }
  const first = await general(1, 40);
  assert.equal(timings, 2);
  const panel = page.locator('#result-pairs');
  const original = panel.getByText('40 ms · 2 clean timings on this run.');
  await original.waitFor();
  const later = await general(6, 500);
  assert.ok(timings > 8);
  await panel.getByText(`500 ms · ${timings - 2} clean timings on this run.`).waitFor();
  await page.goto(first);
  await page.getByLabel('Pair on this run').selectOption('th');
  await original.waitFor();
  const current = panel.locator('.pair-focus');
  await current.getByRole('heading', {name: 'Current Suggested focus'}).waitFor();
  assert.equal(await current.locator('strong').textContent(), 'th');
  assert.ok((await current.innerText()).includes(`from ${timings} clean timings`));
  assert.match(await current.innerText(), /recent eligible passages/);
  await panel.getByRole('link', {name: 'See later “th” timings'}).click();
  const rows = page.locator('#pair-progress tbody tr');
  await rows.first().waitFor();
  assert.equal(await rows.count(), 1);
  assert.match(await rows.innerText(), /500 ms/);
  assert.equal(new URL(await rows.getByRole('link').getAttribute('href'), base).href, later);
  assert.deepEqual(errors, []);
});
