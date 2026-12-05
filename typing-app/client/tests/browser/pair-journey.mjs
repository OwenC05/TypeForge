// Production build, temporary Chrome profiles and redirected IndexedDB. Set JOURNEY_SCREENS to capture the matrix.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { preview } from 'vite';
import { almostCaughtUp, date, drill, earlyJourneyHistory, exampleBlock, improvingHistory, interval, ordinary } from '../fixtures/pair-journey.ts';
import { timedPractice } from '../fixtures/timed-practice.ts';
import { validateResult } from '../../src/storage.ts';
import { installSyntheticDatabase, launchBrowser } from './browser-engine.mjs';

const port = Number(process.env.BROWSER_PORT ?? 5471);
const base = `http://127.0.0.1:${port}`;
const screens = process.env.JOURNEY_SCREENS;
const screenNames = process.env.JOURNEY_SCREEN_NAMES?.split(',');
const recordScreen = name => screens && (!screenNames || screenNames.includes(name));
const baseline = process.env.JOURNEY_BASELINE;
const widths = [[1440, 900], [390, 844], [320, 640]];
const manifest = [];
let server, browser, executable;
before(async () => {
  server = await preview({ ...(baseline ? { build: { outDir: baseline } } : {}),
    preview: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'error' });
  ({ browser, executable } = await launchBrowser());
  if (screens) await mkdir(screens, { recursive: true });
});
after(async () => {
  await browser?.close();
  await server?.close();
  if (screens) await writeFile(path.join(screens, baseline ? 'baseline.json' : 'captures.json'), JSON.stringify(manifest, null, 2));
});

async function fresh(t, rows = [], existing) {
  const context = existing ?? await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'Europe/London', locale: 'en-GB', reducedMotion: 'reduce' });
  t.after(() => context.close());
  const name = 'typeforge-ui-synthetic-' + crypto.randomUUID();
  await context.addInitScript(installSyntheticDatabase, name);
  await context.addInitScript(() => { Math.random = () => 0.999999; });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  // Pause before navigation. A busy Chrome process can take over a second
  // between commands, so give the clock a full day before the target instant.
  await page.clock.install({ time: new Date(date(8)) });
  await page.clock.pauseAt(new Date(+new Date(date(9)) + 1000));
  await page.goto(base + '/progress.html');
  await page.locator('#history-content').waitFor();
  assert.deepEqual(await page.evaluate(async () => (await indexedDB.databases()).map(db => db.name)), [name]);
  await add(page, rows);
  return page;
}

async function add(page, rows, validate = true) {
  if (validate) for (const row of rows) validateResult(row);
  const latest = Math.max(...rows.map(row => Date.parse(row.completedAt)));
  if (latest > await page.evaluate(() => Date.now())) await page.clock.setSystemTime(new Date(latest + 1000));
  await page.evaluate(data => new Promise((resolve, reject) => {
    const open = indexedDB.open('typeforge');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('currentResults', 'readwrite');
      for (const row of data) tx.objectStore('currentResults').add(row);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), rows);
}

async function capture(page, name, description, { fold = false, card = false, viewports = fold ? [widths[0]] : widths } = {}) {
  for (const [width, height] of viewports) {
    await page.setViewportSize({ width, height });
    // Full-page screenshots also paint fixed content. Capture at the document origin
    // so the offscreen skip link stays outside the image after following a deep link.
    await page.evaluate(() => window.scrollTo(0, 0));
    // Let resize observers redraw at the actual width with the test clock paused.
    await page.clock.runFor(32);
    const geometry = await page.evaluate(state => {
      const selector = { 'link-lookup': '.pair-lookup', 'link-no-timings': '.pair-lookup', 'link-archived': '.journey-row[open]', 'several-journeys': '.journey-ledger',
        'real-text': '#real-trend', 'mistakes-five': '#pattern-history', 'ready-why': '.why-panel',
        'drill-caveat': '#drill-focus', 'graduation-saved': '.graduation-line', 'graduation-in-place': '.graduation-line' }[state] ?? '#pair-progress';
      const target = document.querySelector(selector)?.getBoundingClientRect();
      if (state === 'card-estimate') {
        const chart = document.querySelector('.journey-chart');
        const right = chart.querySelector('tbody td:last-child').getBoundingClientRect().right;
        if (right > chart.getBoundingClientRect().right + 1) throw new Error('The estimate table clips its ratios.');
      }
      const controls = [...document.querySelectorAll('#pair-progress summary, #pair-progress select, #pair-progress .go, #real-trend button')]
        .map(el => el.getBoundingClientRect()).filter(rect => rect.height && rect.width);
      return { pageWidth: document.documentElement.scrollWidth, viewport: innerWidth, pageHeight: document.documentElement.scrollHeight,
        shortestControl: controls.length ? Math.min(...controls.map(r => r.height)) : null,
        targetTop: target ? Math.round(target.top + scrollY) : 0, firstSection: document.querySelector('main .insight h2')?.textContent };
    }, name);
    assert.ok(geometry.pageWidth <= geometry.viewport, JSON.stringify({ name, width, geometry }));
    if (width < 760 && geometry.shortestControl !== null) assert.ok(geometry.shortestControl >= 44, JSON.stringify({ name, width, geometry }));
    const file = `${name}-${width}x${height}.png`;
    if (recordScreen(name)) {
      const options = { path: path.join(screens, file), animations: 'disabled' };
      if (card) await lead(page).screenshot(options);
      else await page.screenshot({ ...options, fullPage: !fold });
      manifest.push({ name, description, file, width, height, fullPage: !fold && !card, ...geometry });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

const progress = async (page, query = '') => {
  await page.goto(base + '/progress.html' + query);
  await page.locator('.journey-card, .journey-empty').first().waitFor();
};
const lead = page => page.locator('#pair-progress .journey-card').first();
const finished = () => [...almostCaughtUp(), ordinary(11, 1)];

test('journey calibration matches the selection-day why and measures the same saved history on either build', async t => {
  const history = earlyJourneyHistory();
  const digest = createHash('sha256').update(JSON.stringify(history)).digest('hex');
  const page = await fresh(t, history.slice(0, 2));
  await page.goto(base + '/index.html?practice=recommended');
  await page.locator('#block-identity').filter({ hasText: /Suggested practice.*ou/i }).waitFor();
  await page.locator('#why-trigger').click();
  const why = await page.locator('#coach-why').innerText();
  const estimate = why.match(/Your ou takes (.+?) at your speed \(12 timings\)/)?.[1];
  assert.ok(estimate, why);
  await add(page, history.slice(2, 4));
  await progress(page);
  const card = lead(page);
  if (!baseline) {
    const measuring = await card.locator('.journey-summary').innerText();
    assert.ok(measuring.includes('ou took ' + estimate), measuring);
    assert.match(measuring, /Measuring: 10 of 20/);
    await capture(page, 'card-measuring', 'Ten ordinary timings after selection; the card repeats the original Suggested estimate.', { card: true });
  }
  await add(page, history.slice(4));
  await progress(page);
  const summary = await card.locator('.journey-summary').innerText();
  if (baseline) {
    assert.equal(await card.locator('.journey-state').textContent(), 'improving');
    assert.ok(!summary.includes('it took ' + estimate), summary);
    await capture(page, 'card-before', `Original rule, 26 later timings. Saved history SHA-256 ${digest}.`, { card: true });
    return;
  }
  assert.equal(await card.locator('.journey-state').textContent(), 'practising');
  assert.ok(summary.includes('When Suggested picked it on 5 Dec, it took ' + estimate), summary);
  await capture(page, 'card-after', `Posterior baseline, same 26 later timings. Saved history SHA-256 ${digest}.`, { card: true });
  await add(page, [ordinary(10, 10, 1.35)]);
  await progress(page);
  assert.equal(await card.locator('.journey-state').textContent(), 'improving');
  assert.match(await card.locator('.journey-summary').innerText(), /likely \d+–\d+% less/);
  await capture(page, 'card-improving', 'Ten further ordinary timings support improvement on both windows.', { card: true });
  await card.getByText('Chart values').click();
  await card.getByRole('rowheader', { name: 'Estimate · 5 Dec' }).waitFor();
  await capture(page, 'card-estimate', 'Chart values distinguish the selection estimate from daily observations.', { card: true });

  const finishedPage = await fresh(t, finished());
  await progress(finishedPage);
  assert.equal(await lead(finishedPage).locator('.journey-state').textContent(), 'caught up');
  await capture(finishedPage, 'card-caught-up', 'Fifty ordinary timings meet the graduation guard.', { card: true });
  await add(finishedPage, [ordinary(12, 10, 1, 'practice', 4), drill(13, 'th')]);
  await progress(finishedPage);
  await finishedPage.locator('.journey-row > summary').click();
  await finishedPage.locator('.journey-row[open] .journey-card').waitFor();
  assert.deepEqual(await finishedPage.locator('.journey-glyph').allTextContents(), ['th', 'ou']);
  await capture(finishedPage, 'progress-two', 'Progress with the current th journey and the completed ou journey expanded.');
  const thin = await fresh(t, [drill(5), ordinary(6, 4)]);
  await progress(thin);
  assert.match(await lead(thin).locator('.journey-summary').innerText(), /Suggested picked ou on 5 Dec\. Measuring: 4 of 20/);
  await capture(thin, 'card-no-baseline', 'Historical selection without an eligible starting estimate.', { card: true });
});

test('empty, first suggestion and measuring are distinct; manual practice cannot start the journey', { skip: !!baseline }, async t => {
  const page = await fresh(t);
  await progress(page);
  await page.getByText(/None are saved yet/).waitFor();
  await capture(page, 'empty-first-visit', 'Fresh synthetic profile with no saved sessions or journey.');
  await add(page, [ordinary(1, 4), drill(2, 'ou', true)]);
  await progress(page);
  assert.deepEqual(await page.getByRole('heading', { level: 2 }).allTextContents(), ['Pairs', 'Speed', 'Mistakes', 'Sessions']);
  await page.getByText(/Suggested has read 4 clean passages/).waitFor();
  assert.equal(await page.locator('#real-trend').count(), 0);
  assert.equal(await page.locator('.journey-card').count(), 0);
  await capture(page, 'empty', 'Four clean ordinary passages and one manual block. Suggested has no focus.');
  const first = await fresh(t, [ordinary(3, 8, 2.4)]);
  await progress(first);
  assert.equal(await lead(first).locator('.journey-state').textContent(), 'Up next');
  assert.match(await lead(first).innerText(), /Its progress starts with your first Suggested block/);
  assert.match(await lead(first).getByRole('link').getAttribute('href'), /practice=recommended/);
  await capture(first, 'up-next-first', 'One ordinary block qualifies ou, with no earlier drills or journeys.');
  await add(first, [drill(5), ordinary(6, 12, 1.65)]);
  await progress(first);
  await lead(first).getByText(/Measuring: 12 of 20/).waitFor();
  assert.equal(await lead(first).locator('.journey-state').textContent(), 'practising');
  assert.equal(await lead(first).locator('circle').count(), 2);
  assert.equal(await lead(first).locator('.series').count(), 0);
  await capture(first, 'measuring', 'First Suggested block followed by 12 ordinary pair timings.');
  await add(first, [ordinary(7, 8, 1.65)]);
  await progress(first);
  assert.equal(await lead(first).locator('circle').count(), 3);
  assert.equal(await lead(first).locator('.series').count(), 2, 'connect the observed points at exactly 20 later timings');
});

test('improving and no clear change, chart data, disclosure ordering, drill caveat and ready why', { skip: !!baseline }, async t => {
  const page = await fresh(t, improvingHistory());
  await progress(page);
  const card = lead(page);
  assert.equal(await card.locator('.journey-state').textContent(), 'improving');
  assert.match(await card.innerText(), /1 Suggested block · 1 Pair block · 36 timings/);
  assert.equal(await card.locator('[aria-hidden="true"] circle').count(), 5);
  await capture(page, 'improving', 'Two baseline blocks, a Suggested and a manual block, then General and assessment measurements.');
  await capture(page, 'fold-after', 'Improving after 36 ordinary timings, at the top of Progress.', { fold: true });
  await card.getByText('Chart values').click();
  assert.deepEqual(await card.locator('tbody td:first-of-type').allTextContents(), ['12', '10', '8', '8', '10']);
  await capture(page, 'chart-values', 'The daily ratio chart’s text alternative is open.');
  await progress(page, '?pair=ou');
  assert.equal(await card.evaluate(el => el === document.activeElement), true);
  assert.equal(await page.locator('.pair-lookup').evaluate(el => el.open), false);
  await capture(page, 'link-journey', 'Opened progress.html?pair=ou; the existing journey has keyboard focus.');
  await progress(page, '?pair=th');
  const select = page.getByLabel('Letter pair', {exact: true});
  await select.waitFor(); assert.equal(await select.inputValue(), 'th');
  assert.equal(await select.locator('option').first().textContent(), 'ou');
  const rows = improvingHistory().filter(r => !r.practiceFocus && !r.manualDrill);
  const totals = new Map();
  for (const r of rows) for (const s of r.sentences) for (const [p, v] of Object.entries(s.pairs)) totals.set(p, (totals.get(p) ?? 0) + v.count);
  const counts = (await select.locator('option').allTextContents()).slice(1).map(p => totals.get(p));
  assert.deepEqual(counts, counts.toSorted((a, b) => b - a));
  await capture(page, 'link-lookup', 'Opened progress.html?pair=th; the ordinary timing lookup opens at th.');
  const pairBlock = drill(11);
  await add(page, [pairBlock]);
  await page.goto(base + '/results.html?id=' + pairBlock.id);
  await page.locator('.drill-journey').filter({ hasText: /improving/ }).waitFor();
  await capture(page, 'drill-caveat', 'Saved Suggested result with its frozen General-practice journey state.');
  await page.goto(base + '/index.html?practice=recommended');
  await page.locator('#block-identity').filter({ hasText: /Suggested practice.*ou/i }).waitFor();
  await page.locator('#why-trigger').click();
  await page.locator('#coach-why').getByText(/Since Suggested picked it on 5 Dec.*36 timings/).waitFor();
  const why = page.locator('#coach-why');
  assert.equal((await why.innerText()).match(/×|% longer/g)?.length, 1, 'the coach supplies the only gap figure');
  const journey = why.getByRole('link', { name: 'View the journey in Progress' });
  assert.equal(await journey.getAttribute('href'), './progress.html?pair=ou#pair-progress');
  assert.doesNotMatch(await page.locator('#exercise-warning').innerText(), /Since Suggested picked/);
  await capture(page, 'ready-why', 'Ready Suggested explanation after 36 ordinary timings; the reserved slot keeps its original copy.');
  await journey.click();
  await page.waitForFunction(() => document.activeElement?.matches('.journey-card[data-journey]'));
  assert.equal(await lead(page).locator('.journey-glyph').innerText(), 'ou');
  const steady = await fresh(t, [ordinary(2, 8, 2.3), drill(5), ordinary(6, 12, 2.3), ordinary(7, 12, 2.3)]);
  await progress(steady);
  await lead(steady).getByText(/No clear change yet/).waitFor();
  await capture(steady, 'no-clear-change', 'The 24 post-start timings remain near the start ratio.');
});

test('a link to a pair with no timings selects it first and opens its Pair practice', { skip: !!baseline }, async t => {
  const measured = { ...timedPractice(['001']), completedAt: date(3) };
  assert.equal(measured.sentences[0].pairs.ou, undefined);
  const page = await fresh(t, [measured, drill(5, 'th')]);
  await progress(page);
  const lookup = page.locator('.pair-lookup');
  await lookup.getByText('Look up a pair').click();
  const select = lookup.getByLabel('Letter pair', { exact: true });
  await select.waitFor();
  assert.equal(await select.locator('option[value="ou"]').count(), 0);
  await progress(page, '?pair=ou');
  const message = lookup.getByText('No timings for ou yet in General practice or assessments.', { exact: true });
  await message.waitFor();
  assert.equal(await select.inputValue(), 'ou');
  assert.equal(await select.evaluate(el => el === document.activeElement), true);
  assert.deepEqual((await select.locator('option').allTextContents()).slice(0, 2), ['ou', 'th']);
  assert.equal(await lookup.getByRole('table').count(), 0);
  await capture(page, 'link-no-timings', 'Opened ?pair=ou with a th journey and no ordinary ou timings.', { viewports: [widths[1]] });
  await select.selectOption('th');
  await lookup.getByRole('table').waitFor();
  await select.selectOption('ou');
  await message.waitFor();
  await lookup.getByRole('link', { name: 'Practise ou →' }).click();
  await page.locator('#block-identity').filter({ hasText: /Pair practice.*ou/i }).waitFor();
  await progress(page, '?pair=qz');
  await lookup.getByText('No timings for qz yet in General practice or assessments.').waitFor();
  assert.match(await lookup.getByRole('link', { name: 'Practise General →' }).getAttribute('href'), /practice=general/);
});

test('graduation freezes; the next suggestion leads and older journeys remain reachable', { skip: !!baseline }, async t => {
  const page = await fresh(t, finished());
  await progress(page);
  assert.equal(await lead(page).locator('.journey-state').textContent(), 'caught up');
  assert.match(await lead(page).locator('.journey-summary').textContent(), /Suggested will look for your next pair\.$/);
  assert.match(await lead(page).getByRole('link', { name: 'Practise General →' }).getAttribute('href'), /practice=general/);
  await capture(page, 'caught-up', 'Fifty post-start timings satisfy both ordinary windows, with no next pair issued.');
  await add(page, [ordinary(12, 10, 1, 'practice', 4)]);
  await progress(page);
  assert.equal(await lead(page).locator('.journey-glyph').textContent(), 'th');
  assert.equal(await lead(page).locator('.journey-state').textContent(), 'Up next');
  assert.match(await page.locator('.journey-row > summary').innerText(), /ou/);
  await capture(page, 'up-next-after-graduation', 'Suggested issues th, with the completed ou journey in Caught up.');
  await add(page, [drill(13, 'er'), drill(14, 'th'), ordinary(15, 8, 1, 'practice', 3.5)]);
  await progress(page);
  assert.deepEqual(await page.locator('.journey-ledger > h3').allTextContents(), ['Other pairs', 'Caught up']);
  await capture(page, 'several-journeys', 'The current th card, an earlier unfinished er journey and the archived ou journey.');
  await progress(page, '?pair=ou');
  const archive = page.locator('.journey-row[open] .journey-card');
  assert.equal(await archive.locator('.journey-glyph').textContent(), 'ou');
  assert.equal(await archive.evaluate(el => el === document.activeElement), true);
  assert.match(await archive.getByRole('link').getAttribute('href'), /practice=manual&pair=ou/);
  await capture(page, 'link-archived', 'Opened ?pair=ou while th is current; the archived card expands and takes focus.');
});

test('only the graduating ordinary result shows its line in place and after reopening', { skip: !!baseline }, async t => {
  const seeds = almostCaughtUp();
  const page = await fresh(t, seeds);
  await page.goto(base + '/results.html?id=' + seeds.at(-1).id);
  await page.locator('#key-observation').waitFor();
  assert.equal(await page.locator('.graduation-line').count(), 0);
  await page.goto(base + '/index.html?practice=general&duration=120&text=standard');
  await page.locator('#typing-input').focus();
  // The fifth unshuffled General passage contains the next 'ou'. Use native key events at expected speed.
  for (let i = 0; i < 5; i++) {
    const passage = await page.locator('#target-description').textContent();
    const text = passage.replace('Passage to copy: ', '') + ' ';
    for (let j = 0; j < text.length; j++) {
      if (i === 0 && j === 0) {
        await page.keyboard.press('x');
        await page.clock.fastForward(120);
        await page.keyboard.press('Backspace');
      }
      await page.clock.fastForward(interval(text.slice(j - 1, j + 1)));
      await page.keyboard.press(text[j] === ' ' ? 'Space' : text[j]);
    }
    assert.equal(await page.locator('#typing-input').inputValue(), '');
  }
  await page.clock.fastForward(120100);
  const line = page.locator('.graduation-line');
  await line.waitFor();
  const wording = await line.innerText();
  assert.match(wording, /ou has caught up.*50 timings since 5 Dec.*Suggested will look for your next pair/);
  assert.equal(await page.locator('.graduation-line + #key-observation').count(), 1);
  assert.match(await page.locator('#key-observation').innerText(), /What stood out/i);
  await page.locator('#save-state').filter({hasText: 'Saved in this browser'}).waitFor();
  const href = await page.locator('#full-result').getAttribute('href');
  await capture(page, 'graduation-in-place', 'A native General block adds the fiftieth ou timing to the seeded 49.');
  const later = ordinary(17, 10, 3.1);
  await add(page, [later]);
  await page.goto(new URL(href, base).href);
  await line.waitFor(); assert.equal(await line.innerText(), wording);
  assert.equal(await page.locator('.graduation-line + #key-observation').count(), 1);
  await capture(page, 'graduation-saved', 'The graduating result reopened after a later, much slower ordinary block was saved.');
  await page.goto(base + '/results.html?id=' + later.id);
  await page.locator('#result-pairs .pair-focus .micro').waitFor();
  assert.equal(await line.count(), 0);
});

test('Progress keeps its ledger while loading and explains an unavailable coach reading', { skip: !!baseline }, async t => {
  const page = await fresh(t);
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/assets/coach-table-*.js', async route => { await held; await route.abort(); });
  await page.goto(base + '/progress.html', { waitUntil: 'domcontentloaded' });
  await page.getByText('Reading your pair journeys…').waitFor();
  await capture(page, 'loading', 'The local model module is held by the synthetic browser fixture.');
  release();
  await page.getByText('Suggested could not read your saved timings.').waitFor();
  await capture(page, 'reading-unavailable', 'The held module fails; General practice and the ordinary lookup stay accessible.');
});

test('Real text has its own duration control and excludes custom and assessment text', { skip: !!baseline }, async t => {
  const rows = [exampleBlock(9, 30000, 'real', 'practice', 3), exampleBlock(10, 120000, 'real', 'practice', 7),
    exampleBlock(11, 120000, 'real', 'practice', 9), exampleBlock(12, 120000, 'custom'), exampleBlock(13, 120000, 'real', 'assessment')];
  const page = await fresh(t, [...improvingHistory(), ...rows.slice(3)]);
  await progress(page);
  assert.equal(await page.locator('#real-trend').count(), 0);
  await add(page, rows.slice(0, 3));
  await progress(page);
  const trend = page.locator('#real-trend');
  await trend.getByRole('button', { name: '30 s', exact: true }).click();
  assert.match(await trend.innerText(), /1 real-text General practice block at 30 s/);
  await trend.getByRole('button', { name: '120 s', exact: true }).click();
  assert.match(await trend.innerText(), /2 real-text General practice blocks at 120 s/);
  assert.equal(await trend.locator('svg circle').count(), 2);
  assert.match(await lead(page).innerText(), /36 timings/);
  await capture(page, 'real-text', 'Separate TypeForge real-text speed series; both duration choices are exercised.');
});

test('mixed-format historical blocks give the journey and the drill’s usual row the same eligible baseline', { skip: !!baseline }, async t => {
  const target = drill(5);
  const page = await fresh(t, [target]);
  const mixed = ordinary(2, 4, 2.3);
  mixed.sentences[0].pairs = { ou: { count: 1, oldTotal: 126 } };
  assert.throws(() => validateResult(mixed));
  await add(page, [mixed], false);
  await progress(page, '?pair=ou');
  const card = lead(page);
  await card.getByText('Chart values').click();
  assert.equal(await card.locator('tbody tr').first().locator('td').first().textContent(), '3');
  await page.goto(base + '/results.html?id=' + target.id);
  await page.locator('#drill-focus dd').nth(1).getByText('3 timings').waitFor();
});

test('Mistakes shows five rows and preserves every word and pair behind its counted disclosures', { skip: !!baseline }, async t => {
  const page = await fresh(t, [...improvingHistory(), exampleBlock(10, 30000)]);
  await progress(page);
  const tables = page.locator('#pattern-history .insight-body > .table-scroll tbody');
  assert.equal(await tables.count(), 2);
  for (const table of await tables.all()) assert.equal(await table.locator('tr').count(), 5);
  await capture(page, 'mistakes-five', 'Seven distinct words with first-pass errors seed the two five-row previews.');
  const lists = page.locator('#pattern-history .insight-body > details').filter({has: page.locator('summary', {hasText: /^All /})});
  for (const list of await lists.all()) {
    const summary = list.locator('summary');
    const expected = Number((await summary.innerText()).match(/All (\d+)/)[1]);
    assert.ok(expected > 5);
    await summary.click();
    const body = list.locator('tbody');
    await body.waitFor();
    assert.equal(await body.locator('tr').count(), expected);
  }
});

test('an empty baseline has a date and no start point; graduation can happen on an assessment', { skip: !!baseline }, async t => {
  const page = await fresh(t, [drill(5), ordinary(6, 4)]);
  await progress(page);
  const card = lead(page);
  assert.match(await card.innerText(), /Suggested picked ou on 5 Dec\. Measuring: 4 of 20/);
  assert.equal(await card.locator('.dot:not(.is-latest)').count(), 0);
  await capture(page, 'no-start-ratio', 'The first Suggested block has no earlier eligible timings. Only the observed day is plotted.');
  const assessment = ordinary(11, 1, 1, 'assessment');
  const other = await fresh(t, [...almostCaughtUp(), assessment]);
  await other.goto(base + '/results.html?id=' + assessment.id);
  await other.locator('.graduation-line + #key-observation').waitFor();
  assert.match(await other.locator('.graduation-line').innerText(), /50 timings since 5 Dec/);
});

test('the pair ledger fits actual 200% browser zoom in a 1440px Chrome window', { skip: !!baseline || (process.env.BROWSER_ENGINE ?? 'chromium') !== 'chromium' }, async t => {
  const { chromium } = await import(pathToFileURL(path.resolve(process.env.PLAYWRIGHT_MODULE)).href);
  const context = await chromium.launchPersistentContext('', { headless: true, viewport: null, args: ['--window-size=1440,900'],
    executablePath: executable, locale: 'en-GB', timezoneId: 'Europe/London' });
  // Chrome's own appearance setting in a fresh temporary profile; no CSS or device-scale emulation.
  const settings = context.pages()[0];
  await settings.goto('chrome://settings/appearance');
  await settings.evaluate(() => chrome.settingsPrivate.setDefaultZoom(2));
  const page = await fresh(t, improvingHistory(), context);
  await progress(page, '?pair=ou');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.clock.runFor(32);
  const geometry = await page.evaluate(() => ({ outerWidth, innerWidth, dpr: devicePixelRatio, pageWidth: document.documentElement.scrollWidth }));
  assert.equal(geometry.outerWidth, 1440); assert.equal(geometry.dpr, 2);
  assert.ok(geometry.innerWidth <= 720 && geometry.pageWidth <= geometry.innerWidth);
  const file = 'zoom-200-1440.png';
  if (recordScreen('zoom-200')) {
    const cdp = await context.newCDPSession(page);
    const { contentSize } = await cdp.send('Page.getLayoutMetrics');
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
      clip: { ...contentSize, scale: 1 } });
    const png = Buffer.from(shot.data, 'base64');
    assert.equal(png.readUInt32BE(16), geometry.innerWidth * geometry.dpr, 'all physical pixels of the zoomed page captured');
    await writeFile(path.join(screens, file), png);
    await cdp.detach();
    manifest.push({ name: 'zoom-200', file, description: 'Actual Chrome appearance zoom at 200%, improving history and focused journey.', ...geometry });
  }
});
