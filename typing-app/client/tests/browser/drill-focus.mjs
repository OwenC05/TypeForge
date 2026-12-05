// Run after npm run build with PLAYWRIGHT_MODULE and BROWSER_PORT. FOCUS_SCREENS enables full-page captures.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { preview } from 'vite';
import { foldCoachHistory, loadCoachModel, update } from '../../src/coach-model.ts';
import { practicePrompts } from '../../src/corpus.ts';
import { assessmentPrompts } from '../../src/corpus-v2.ts';
import { TypingEngine } from '../../src/engine.ts';
import { validateResult } from '../../src/storage.ts';
import { qwertyKeydown } from '../physical-key.ts';
import { launchBrowser } from './browser-engine.mjs';

const port = Number(process.env.BROWSER_PORT ?? 5404);
const base = `http://127.0.0.1:${port}`;
const widths = [[1440, 900], [390, 844], [320, 640]];
const out = process.env.FOCUS_SCREENS;
const layouts = [];
const model = await loadCoachModel();
let server, browser;
before(async () => {
  server = await preview({ preview: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'error' });
  ({ browser } = await launchBrowser());
  if (out) await mkdir(out, { recursive: true });
});
after(async () => {
  await browser?.close();
  await server?.close();
  if (out) await writeFile(path.join(path.dirname(out), 'layouts.json'), JSON.stringify(layouts, null, 2));
});

async function fresh(t) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'Europe/London', locale: 'en-GB' });
  t.after(() => context.close());
  const name = `typeforge-ui-synthetic-${crypto.randomUUID()}`;
  await context.addInitScript(dbName => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name, version) => {
      if (name !== 'typeforge') throw new Error('Unexpected database in test');
      return open(dbName, version);
    };
    Math.random = () => 0.999999;
  }, name);
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.clock.install({ time: new Date('2026-12-05T12:00:00Z') });
  await page.clock.pauseAt(new Date('2026-12-05T12:00:01Z'));
  await page.goto(base + '/progress.html');
  await page.getByText('No eligible pair timings in the history checked yet.').waitFor();
  assert.deepEqual(await page.evaluate(async () => (await indexedDB.databases()).map(d => d.name)), [name]);
  return page;
}

async function capture(page, name) {
  for (const [width, height] of widths) {
    await page.setViewportSize({ width, height });
    const layout = await page.evaluate(() => {
      const focus = document.querySelector('#drill-focus');
      const figures = focus?.nextElementSibling;
      const ticks = [...document.querySelectorAll('.ruler-tick')].map(el => el.getBoundingClientRect());
      const featured = focus ?? document.querySelector('#key-observation, #pair-progress .pair-focus, .coach-readout');
      const bounds = featured.getBoundingClientRect();
      const link = featured.querySelector('.go')?.getBoundingClientRect();
      return { width: document.documentElement.scrollWidth, viewport: innerWidth,
        featured: { x: bounds.x, y: bounds.y + scrollY, width: bounds.width, height: bounds.height }, linkHeight: link?.height,
        ordered: !figures?.matches('.result-figures') || focus.getBoundingClientRect().bottom <= figures.getBoundingClientRect().top,
        size: figures?.matches('.result-figures') ? getComputedStyle(figures.querySelector('dd')).fontSize : null,
        ticksClear: ticks.every((r, i) => i === 0 || ticks[i - 1].right + 2 <= r.left) };
    });
    assert.ok(layout.width <= layout.viewport && layout.ordered && layout.ticksClear, JSON.stringify({ name, width, layout }));
    if (layout.size) assert.equal(layout.size, width < 760 ? '40px' : '56px');
    if (width < 760 && (name === 'progress-focus' || layout.size) && layout.linkHeight) assert.ok(layout.linkHeight >= 44);
    layouts.push({ name, width, height, ...layout });
    if (out) await page.screenshot({ path: path.join(out, `${name}-${width}x${height}.png`), fullPage: true, animations: 'disabled' });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

const pairIndex = pair => (pair.charCodeAt(0) - 97) * 26 + pair.charCodeAt(1) - 97;
function ordinary(completedAt, ouMs = 403, mode = 'practice') {
  const prompts = (mode === 'assessment' ? assessmentPrompts : practicePrompts).filter(p => p.text.includes('ou')).slice(0, 8);
  const engine = new TypingEngine({ id: crypto.randomUUID(), prompts, mode, durationMs: 120000, inputMode: 'flow-v1', corpusVersion: '1' });
  let time = 0;
  for (const { text } of prompts) {
    for (const [i, ch] of [...(text + ' ')].entries()) {
      const pair = text.slice(i - 1, i + 1), p = pairIndex(pair);
      time += pair === 'ou' ? ouMs : /^[a-z]{2}$/.test(pair) ? Math.round(Math.exp(model.a[p] + model.b[p] * (Math.log(200) - model.center))) : 150;
      qwertyKeydown(engine, ch, time);
      const start = engine.value.length;
      assert.ok(engine.edit({ start, end: start, text: ch, pressTime: time }, time));
    }
  }
  engine.tick(time + 120000);
  const source = engine.result(completedAt);
  validateResult(source);
  return source;
}

async function stored(page, seed = []) {
  return page.evaluate(rows => new Promise((resolve, reject) => {
    const open = indexedDB.open('typeforge');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('currentResults', rows.length ? 'readwrite' : 'readonly');
      const store = tx.objectStore('currentResults');
      for (const row of rows) store.add(row);
      const all = store.getAll();
      tx.oncomplete = () => { db.close(); resolve(all.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), seed);
}

async function start(page, query) {
  await page.goto(base + '/index.html?duration=30&practice=' + query);
  await page.locator('#typing-input').focus();
}
async function press(page, char, ms = 100) {
  await page.clock.fastForward(ms);
  await page.keyboard.press(char === ' ' ? 'Space' : char);
}
async function passages(page, count, edit) {
  for (let n = 0; n < count; n++) {
    const prompt = (await page.locator('#target-description').textContent()).replace('Passage to copy: ', '');
    for (let i = 0; i < prompt.length; i++) {
      const action = edit?.(prompt, i, n);
      if (action) await press(page, 'x');
      if (action === 'repair') await press(page, 'Backspace');
      if (action !== 'wrong') await press(page, prompt[i], prompt.slice(i - 1, i + 1) === 'ou' ? 290 : 100);
    }
    await press(page, ' ');
    assert.equal(await page.locator('#typing-input').inputValue(), '');
  }
}
async function finish(page) {
  await page.clock.fastForward(30100);
  await page.locator('#save-state').filter({ hasText: 'Saved in this browser' }).waitFor();
  const id = new URL(await page.locator('#full-result').getAttribute('href'), base).searchParams.get('id');
  return (await stored(page)).find(row => row.id === id);
}

test('Suggested shows the actual drill and pre-block General and L5 values on both result routes', async t => {
  const page = await fresh(t);
  const earlier = [ordinary('2026-12-03T12:00:00.000Z'), ordinary('2026-12-04T12:00:00.000Z')];
  await stored(page, earlier);
  await start(page, 'recommended');
  await page.locator('#block-identity').filter({ hasText: /Suggested practice\s*·\s*ou/i }).waitFor();
  await page.setViewportSize({ width: 320, height: 640 });
  await passages(page, 3);
  const saved = await finish(page);
  assert.equal(saved.practiceFocus?.pair, 'ou');
  const p = pairIndex('ou');
  const drill = foldCoachHistory(saved.sentences), history = foldCoachHistory(earlier.flatMap(r => r.sentences));
  const measured = counts => Math.round(Math.exp(counts.logSums[p] / counts.counts[p])) + ' ms';
  const expected = Math.round(Math.exp(update(model, history).expected[p]));
  const panel = page.locator('#drill-focus');
  const verify = async () => {
    const readings = panel.locator('dd');
    await readings.nth(2).waitFor();
    assert.deepEqual(await readings.locator('strong').allTextContents(), [measured(drill), measured(history), `about ${expected} ms`]);
    assert.deepEqual(await readings.locator('span').allTextContents(), [`${drill.counts[p]} timings`, `in General practice · ${history.counts[p]} timings`, 'for typists at your speed']);
    const tableRow = page.locator('#result-pairs tbody tr').first();
    assert.deepEqual(await tableRow.evaluate(tr => [...tr.cells].slice(0, 3).map(cell => cell.textContent)), ['ou', measured(drill), String(drill.counts[p])]);
    assert.equal(await panel.locator('.focus-ruler[aria-hidden="true"] .ruler-mark').count(), 3);
    assert.match(await panel.innerText(), /like-for-like comparison/);
    assert.equal(await panel.getByRole('link', { name: 'ou in Progress →' }).getAttribute('href'), './progress.html?pair=ou#pair-progress');
  };
  await verify();
  const opening = await page.locator('#focus-glyph').boundingBox();
  assert.ok(opening.y >= 0 && opening.y + opening.height <= 640, `Narrow result opened with its focus above the viewport at ${opening.y}`);
  assert.equal(await page.locator('#again').evaluate(el => el === document.activeElement), true);
  assert.equal(await page.locator('.action-note').textContent(), 'keep practising ou');
  await capture(page, 'suggested-in-place');
  const sameTimeLaterId = { ...ordinary(saved.completedAt, 1000), id: 'ffffffff-ffff-4fff-bfff-ffffffffffff' };
  await stored(page, [sameTimeLaterId, ordinary('2026-12-06T12:00:00.000Z', 900)]);
  await page.goto(base + '/results.html?id=' + saved.id);
  await verify();
  await capture(page, 'suggested-saved');
  await panel.getByRole('link').click();
  await page.locator('#pair-progress select').first().waitFor();
  assert.equal(await page.locator('#pair-progress select').first().inputValue(), 'ou');
  const box = page.locator('#pair-progress .pair-focus');
  await box.getByRole('link', { name: 'Start Suggested practice' }).waitFor();
  assert.match(await box.innerText(), /ou takes about .+ expected at your speed, from \d+ clean timings/);
  await capture(page, 'progress-focus');
  await page.goto(base + '/lab.html');
  await page.locator('.coach-readout dd').last().getByText('ou').waitFor();
  assert.match(await page.locator('.coach-readout dd').last().innerText(), /ou about .+ expected at your speed/);
  await capture(page, 'lab-gaps');
});

test('new manual pair results handle a recorded drill and a block without a clean timing', async t => {
  const page = await fresh(t);
  for (const clean of [true, false]) {
    await start(page, 'manual&pair=ou');
    if (clean) await passages(page, 3);
    else await press(page, 'w');
    const saved = await finish(page);
    const panel = page.locator('#drill-focus');
    await panel.getByText('not enough ordinary typing yet. General practice adds it.').waitFor();
    assert.equal(await panel.locator('dt').count(), 2);
    assert.equal(await panel.locator('.focus-ruler').count(), 0);
    assert.equal(await panel.getByRole('link').count(), Number(clean));
    if (!clean) assert.match(await panel.innerText(), /no clean timing this block/);
    const name = clean ? 'manual-new' : 'drill-no-timing';
    await capture(page, name);
    await page.goto(base + '/results.html?id=' + saved.id);
    await panel.getByText('not enough ordinary typing yet. General practice adds it.').waitFor();
    await capture(page, name + '-saved');
  }
});

test('word results report only observed outcomes and compare with the latest earlier block for that word', async t => {
  const page = await fresh(t);
  for (let run = 0; run < 2; run++) {
    await start(page, 'word&word=before');
    await passages(page, 4, (prompt, i, n) => prompt.slice(i).startsWith('before') ? n === 0 ? 'repair' : n === 1 && run === 0 ? 'wrong' : undefined : undefined);
    const saved = await finish(page);
    const panel = page.locator('#drill-focus');
    const counts = run === 0 ? 'right first time 2 of 4 · repaired 1 · left wrong 1' : 'right first time 3 of 4 · repaired 1 · left wrong 0';
    assert.equal(await panel.locator('dd').first().textContent(), counts);
    assert.equal(await page.locator('.action-note').textContent(), 'keep practising “before”');
    const verify = async () => {
      if (run) await panel.getByText('right first time 2 of 4', {exact: true}).waitFor();
      else await panel.getByText('previous block').waitFor({state: 'detached'});
      assert.equal(await panel.locator('dd').count(), run + 1);
    };
    await verify();
    const name = run ? 'word-previous' : 'word-first';
    await capture(page, name);
    await page.goto(base + '/results.html?id=' + saved.id);
    await panel.getByText(counts, {exact: true}).waitFor();
    await verify();
    await capture(page, name + '-saved');
  }
});

test('General retains the original figures and shows meaningful key and clean findings', async t => {
  const page = await fresh(t);
  for (const clean of [false, true]) {
    await start(page, 'general');
    let misses = 0;
    await passages(page, 4, (prompt, i) => !clean && prompt[i] === 'e' && misses++ < 3 ? 'repair' : undefined);
    const saved = await finish(page);
    const finding = page.locator('#key-observation');
    const tries = saved.sentences.reduce((n, s) => n + (s.keys.e?.firstAttempts ?? 0), 0);
    const all = saved.sentences.reduce((n, s) => n + Object.values(s.keys).reduce((a, k) => a + k.firstAttempts, 0), 0);
    if (clean) assert.equal(await finding.innerText(), `Clean run: no slips in ${all} first tries.`);
    else assert.match(await finding.innerText(), new RegExp(`E\\s+missed 3 of ${tries} first tries`));
    assert.equal(await page.locator('#drill-focus').count(), 0);
    assert.equal(await page.locator('.action-note').textContent(), 'same settings, new sentences');
    const name = clean ? 'general-clean' : 'general-key';
    await capture(page, name);
    await page.goto(base + '/results.html?id=' + saved.id);
    await finding.waitFor();
    await capture(page, name + '-saved');
  }
});

test('a clean drill can have an extrapolated estimate before its pair has ever been timed in ordinary typing', async t => {
  const page = await fresh(t);
  const seed = ordinary('2026-12-04T12:00:00.000Z');
  // Simulate a fast ordinary typist with a window containing only another pair.
  for (const sentence of seed.sentences) {
    if (sentence.eligible) sentence.pairs = { th: { count: 1, logSum: Math.log(40) } };
  }
  validateResult(seed);
  await stored(page, [seed]);
  await start(page, 'manual&pair=ou');
  await passages(page, 1);
  await finish(page);
  const panel = page.locator('#drill-focus');
  await panel.getByText('for typists at your speed (extrapolated)').waitFor();
  assert.match(await panel.innerText(), /not enough ordinary typing yet/);
  assert.equal(await panel.locator('.ruler-mark').count(), 2);
  await capture(page, 'pair-extrapolated');
});

test('earlier timings remain readable when the drill has no timing; the empty drill never gets a marker', async t => {
  const page = await fresh(t);
  await stored(page, [ordinary('2026-12-04T12:00:00.000Z')]);
  await start(page, 'manual&pair=ou');
  await press(page, 'w');
  await finish(page);
  const panel = page.locator('#drill-focus');
  await panel.getByText('for typists at your speed').waitFor();
  assert.equal(await panel.locator('.ruler-mark').count(), 2);
  assert.equal(await panel.locator('.mark-drill, .drill-caveat').count(), 0);
  await capture(page, 'drill-no-timing-with-history');
});

test('coincident drill and usual markers retain their measured positions and name mixed ordinary evidence', async t => {
  const page = await fresh(t);
  await stored(page, [ordinary('2026-12-03T12:00:00.000Z', 290), ordinary('2026-12-04T12:00:00.000Z', 290, 'assessment')]);
  await start(page, 'manual&pair=ou');
  await passages(page, 1);
  await finish(page);
  const panel = page.locator('#drill-focus');
  await panel.getByText(/in General practice and assessments/).waitFor();
  const a = await panel.locator('.near-drill').boundingBox(), b = await panel.locator('.near-usual').boundingBox();
  assert.ok(Math.abs(a.x + a.width / 2 - b.x - b.width / 2) <= 1 && a.y + a.height < b.y);
  await capture(page, 'pair-coincident');
});

test('word results distinguish unfinished words, unreached words and missing traces', async t => {
  const page = await fresh(t);
  for (const reached of [false, true]) {
    await start(page, 'word&word=before');
    const prompt = (await page.locator('#target-description').textContent()).replace('Passage to copy: ', '');
    const startOfWord = prompt.indexOf('before');
    assert.ok(startOfWord > 0);
    for (const ch of prompt.slice(0, reached ? startOfWord + 2 : 1)) await press(page, ch);
    await finish(page);
    const panel = page.locator('#drill-focus');
    assert.equal(await panel.locator('dd').first().textContent(), 'no recorded first tries' + (reached ? ' · 1 unfinished' : ''));
    await panel.getByText('Reading earlier typing…').waitFor({ state: 'detached' });
    await capture(page, reached ? 'word-unfinished' : 'word-unreached');
  }
  await start(page, 'word&word=before');
  await passages(page, 2);
  const saved = await finish(page);
  for (const missing of [1, 2]) {
    const fixture = structuredClone(saved);
    fixture.id = crypto.randomUUID();
    fixture.completedAt = `2026-12-0${missing}T12:00:00.000Z`;
    for (const s of fixture.sentences.slice(0, missing)) delete s.typingEvidence;
    validateResult(fixture);
    await stored(page, [fixture]);
    await page.goto(base + '/results.html?id=' + fixture.id);
    const panel = page.locator('#drill-focus');
    assert.match(await panel.locator('dd').first().textContent(), missing === 1 ? /right first time 1 of 1.*tracked 1 of 2 passages/ : /Word tracking was unavailable/);
    await panel.getByText('Reading earlier typing…').waitFor({ state: 'detached' });
    await capture(page, missing === 1 ? 'word-partial-tracking' : 'word-untracked');
  }
});

test('drill results remain usable while history is pending or unavailable', async t => {
  for (const kind of ['pair', 'word']) {
    const page = await fresh(t);
    await start(page, kind === 'word' ? 'word&word=before' : 'manual&pair=ou');
    await passages(page, 1);
    // Hold the open requests in this synthetic context only, then fail the queued reads and save.
    await page.evaluate(() => {
      const requests = [];
      indexedDB.open = () => {
        const req = { error: new DOMException('Fixture storage failure', 'UnknownError') };
        requests.push(req);
        return req;
      };
      window.failFixtureReads = () => {
        indexedDB.open = () => { throw new Error('Fixture storage failure'); };
        for (const req of requests) req.onerror?.();
      };
    });
    await page.clock.fastForward(30100);
    const panel = page.locator('#drill-focus');
    await panel.getByText('Reading earlier typing…').waitFor();
    await capture(page, kind + '-history-loading');
    await page.evaluate(() => window.failFixtureReads());
    await panel.getByText('Earlier typing could not be read.').waitFor();
    await page.locator('#retry-save').waitFor();
    assert.equal(await page.locator('#again').isEnabled(), true);
    await capture(page, kind + '-history-unavailable');
  }
});
