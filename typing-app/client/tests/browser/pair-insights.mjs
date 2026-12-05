// Run from typing-app/client after npm run build, with PLAYWRIGHT_MODULE set.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer, preview } from 'vite';
import { timedPractice } from '../fixtures/timed-practice.ts';
import { launchBrowser } from './browser-engine.mjs';

const port = Number(process.env.BROWSER_PORT ?? 5363);
const options = { host: '127.0.0.1', port, strictPort: true };
const base = `http://127.0.0.1:${port}`;
let browser;
before(async () => { ({ browser } = await launchBrowser()); });
after(async () => { await browser?.close(); });

async function withPage(server, check) {
  const context = await browser.newContext({ viewport: { width: 320, height: 720 } });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '/progress.html');
    await page.getByRole('link', {name: 'Practise General →'}).waitFor();
    await check(page);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
    await server.close();
  }
}

// This browser context owns its temporary profile and database.
async function seed(page, sources) {
  await page.evaluate(rows => new Promise((resolve, reject) => {
    const open = indexedDB.open('typeforge');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('currentResults', 'readwrite');
      for (const row of rows) tx.objectStore('currentResults').add(row);
      tx.onabort = () => { db.close(); reject(tx.error); };
      tx.oncomplete = () => { db.close(); resolve(); };
    };
  }), sources);
}

const run = (day, prompts) => ({ ...timedPractice(prompts), completedAt: `2026-11-${day}T12:00:00.000Z` });

test('result mount lists the practised pair first and links each pair to later dates', async () => {
  const server = await createServer({ server: options, logLevel: 'error' });
  await server.listen();
  await withPage(server, async page => {
    const source = { ...run('12', ['001']), manualDrill: { source: 'manual', pair: 'th' } };
    // Exercise the exported integration seam independently of the result-page wiring.
    const rows = await page.evaluate(async result => {
      const { mountResultPairInsights } = await import('/src/pair-insights.ts');
      mountResultPairInsights(document.querySelector('main'), result);
      return [...document.querySelectorAll('main tbody tr')].map(row => [...row.cells].map(cell => cell.textContent));
    }, source);
    assert.deepEqual(rows.slice(0, 2), [['th', '40 ms', '2', 'the', 'later →'], ['he', '40 ms', '3', 'the, kitchen', 'later →']]);
    await page.getByText(/coach needs clean physical QWERTY/).waitFor();
    const later = page.getByRole('link', { name: 'See later “th” timings' });
    assert.equal(await later.getAttribute('href'), `./progress.html?pair=th&after=${source.id}#pair-progress`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    // Before a save settles the links are hidden: there is no saved result to start from yet.
    await page.evaluate(async result => {
      const { mountResultPairInsights } = await import('/src/pair-insights.ts');
      window.refreshPairs = mountResultPairInsights(document.querySelector('main'), result, false);
    }, source);
    assert.equal(await page.getByRole('link', { name: 'See later “th” timings' }).count(), 0);
    await page.evaluate(() => window.refreshPairs(true));
    await later.click();
    await page.getByText('The starting result is unavailable in saved history.').waitFor();
  });
});

test('built Progress shows supported focus, strict follow-up, missing values and working actions at 320px', async () => {
  await withPage(await preview({ preview: options, logLevel: 'error' }), async page => {
    const anchor = { ...run('11', ['001']), manualDrill: { source: 'manual', pair: 'th' } };
    const measured = run('12', ['001', '001', '001', '001']);
    for (const sentence of measured.sentences) sentence.pairs.th.logSum = sentence.pairs.th.count * Math.log(500);
    const single = { ...run('13', ['005']), mode: 'assessment' };
    const missing = run('14', ['016']);
    const different = run('15', ['001']);
    different.settings.corpusVersion = 'another';
    const flagged = { ...run('16', ['001']), qualityFlags: ['interrupted'], eligibleForProgress: false };
    const timeout = run('17', ['003', '019']);
    await seed(page, [anchor, measured, single, missing, different, flagged, timeout, run('10', ['001'])]);
    await page.goto(`${base}/progress.html?pair=th&after=${anchor.id}#pair-progress`);
    const panel = page.locator('#pair-progress');
    await panel.getByText(/takes about .+(?:% longer than|× as long as) expected at your speed/).waitFor();
    assert.equal(await panel.locator('.journey-glyph').textContent(), 'th');
    assert.match(await panel.locator('.journey-next').innerText(), /Its progress starts with your first Suggested block/);
    const table = panel.getByRole('table');
    await table.locator('tbody tr').nth(2).waitFor();
    assert.deepEqual(await table.locator('tbody tr').evaluateAll(rows => rows.map(row =>
      [row.querySelector('small').textContent, row.cells[1].textContent, row.cells[2].textContent])), [
      ['General practice', '0', 'No timing'], ['Assessment', '1', 'Single observation'], ['General practice', '8', '500 ms'],
    ]);
    assert.deepEqual(await table.locator('a').evaluateAll(links => links.map(a => new URL(a.href).searchParams.get('id'))),
      [missing.id, single.id, measured.id]);
    assert.ok(await panel.evaluate(node => node.scrollWidth <= node.clientWidth));
    await panel.getByRole('link', { name: 'See all dates' }).click();
    const settings = panel.getByLabel('Session settings');
    await settings.selectOption('30 s · Space flow · en · corpus 1');
    assert.equal(await table.locator('tbody tr').count(), 4);
    await panel.getByLabel('Letter pair').focus();
    await page.keyboard.press('Home');
    assert.equal(new URL(page.url()).searchParams.get('pair'), await panel.getByLabel('Letter pair').inputValue());
    await panel.getByRole('link', { name: 'Practise th →' }).click();
    await page.locator('#block-identity').filter({ hasText: /Suggested practice.*th/ }).waitFor();
    await page.goto(`${base}/results.html?id=${measured.id}`);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'delete', exact: true }).click();
    await page.waitForURL('**/progress.html');
    await page.goto(`${base}/progress.html?pair=th&after=${anchor.id}#pair-progress`);
    await panel.getByRole('table').waitFor();
    assert.deepEqual(await table.locator('a').evaluateAll(links => links.map(a => new URL(a.href).searchParams.get('id'))),
      [missing.id, single.id]);
  });
});

test('built Progress reports the scan boundary and suppresses Suggested on poor fit', async () => {
  await withPage(await preview({ preview: options, logLevel: 'error' }), async page => {
    const old = run('01', ['001']);
    old.manualDrill = { source: 'manual', pair: 'th' };
    const poor = run('28', Array(12).fill('001'));
    for (const [i, sentence] of poor.sentences.entries()) {
      for (const stats of Object.values(sentence.pairs)) stats.logSum = stats.count * Math.log(i % 2 ? 3500 : 3);
    }
    await seed(page, [...Array.from({ length: 500 }, () => ({ ...old, id: crypto.randomUUID() })), poor]);
    await page.reload();
    const panel = page.locator('#pair-progress');
    await panel.getByText(/paused until your typing fits better/).waitFor();
    await panel.getByText('Look up a pair').click();
    await panel.getByText(/500 saved records checked.*history scan reached its limit/).waitFor();
    assert.equal(await panel.getByRole('link', { name: 'Start Suggested practice' }).count(), 0);
    assert.equal(await panel.getByRole('table').locator('tbody tr').count(), 1);
    await page.goto(`${base}/progress.html?pair=ou`);
    await panel.getByText('No timings for ou in the General practice or assessment history checked.').waitFor();
    await panel.getByText(/500 saved records checked.*history scan reached its limit/).waitFor();
  });
});
