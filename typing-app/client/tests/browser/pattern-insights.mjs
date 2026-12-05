// Isolated component check. Run from typing-app/client with PLAYWRIGHT_MODULE set.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { launchBrowser } from './browser-engine.mjs';

const port = Number(process.env.BROWSER_PORT || 5364);
const server = await createServer({ configFile: false, logLevel: 'error',
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false } });
let browser;
try {
  await server.listen();
  const launched = await launchBrowser();
  browser = launched.browser;
  const page = await browser.newPage({ viewport: { width: 320, height: 720 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const base = `http://127.0.0.1:${port}`;
  await page.route(base + '/pattern-test', route => route.fulfill({ contentType: 'text/html',
    body: '<!doctype html><html lang="en"><title>Pattern check</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/src/style.css"><link rel="stylesheet" href="/src/insights.css"><main id="test"></main></html>' }));
  await page.goto(base + '/pattern-test');
  await page.evaluate(async () => {
    const { mountPatternResult, mountPatternHistory } = await import('/src/pattern-insights.ts');
    const { patternRuns, run, passage, word } = await import('/tests/fixtures/patterns.ts');
    const { practiceHref } = await import('/src/pair-insights-data.ts');
    const host = document.querySelector('#test');
    const [recent, earlier] = patternRuns();
    const old = run('old', [{ promptText: 'before', diagnosticsAvailable: true }]);
    const options = { practiceHref };
    window.patternCheck = {
      first: () => mountPatternResult(host, recent, options),
      old: () => mountPatternResult(host, old, options),
      clean: () => mountPatternResult(host, run('one', [passage('be', [word(0, { pairAttempts: [0], cleanMs: 140 })])])),
      partial: () => mountPatternResult(host, run('partial', [...recent.sentences, ...old.sentences])),
      unknown: () => mountPatternResult(host, run('ambiguous', [passage('be', [
        word(0, { firstPass: 'unknown', outcome: 'unknown', edited: true, repairCount: 1, removedCharacters: 1 }),
      ])])),
      missed: () => mountPatternResult(host, run('missed', [passage('be', [
        word(0, { firstPass: 'missed', outcome: 'incorrect', pairAttempts: [0], pairMisses: [0] }),
      ])])),
      history: () => mountPatternHistory(host, [recent, earlier, old, { ...recent, id: 'manual', manualDrill: { pair: 'be', source: 'manual' } }], options),
      incomplete: () => mountPatternHistory(host, [], { historyIncomplete: true }),
    };
    window.patternCheck.first();
  });

  const host = page.locator('#test');
  // Each row is read as header plus cells, so a denominator can never lose its column.
  const row = (table, subject) => table.locator('tbody tr').filter({ has: page.locator('th', { hasText: new RegExp(`^${subject}$`) }) }).first()
    .evaluate(tr => [...tr.cells].map(cell => cell.textContent.trim()));
  const section = label => page.locator('section.insight').filter({ has: page.locator('.insight-label', { hasText: label }) });

  // One run: problems first, with their own denominators; clean words are counted, not listed.
  await section('Words').waitFor();
  assert.deepEqual(await row(section('Words').locator('table'), 'because'), ['because', '1/2', '1', '0', '480 ms']);
  assert.match(await section('Words').innerText(), /1 other word right first time\. 1 word unfinished when time ran out\./);
  assert.equal(await section('Words').getByRole('link').count(), 0, 'one slip in one run is not a practice target');
  assert.deepEqual(await row(section('Pairs').locator('table'), 'be'), ['be', '2/4', '1', 'because, before', 'practise →']);
  assert.equal(await section('Pairs').getByRole('link', { name: 'Practise the pair “be”' }).getAttribute('href'),
    './index.html?mode=practice&practice=manual&pair=be');

  // The full lists open from the keyboard and render only when opened.
  await page.keyboard.press('Tab');
  const allWords = page.locator('summary', { hasText: 'All 2 words' });
  assert.equal(await allWords.evaluate(el => el === document.activeElement), true);
  assert.equal(await section('Words').locator('table').count(), 1);
  await page.keyboard.press('Enter');
  const full = section('Words').locator('details table');
  await full.waitFor();
  assert.deepEqual(await row(full, 'because'), ['because', '2', '1/2', '1', '2', '600 ms', '480 ms']);
  assert.deepEqual(await row(full, 'before'), ['before', '2', '1/1', '0', '0', '500 ms', '—']);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'tables scroll inside their own box at 320px');

  // History: ordinary sessions, ranked by recurrence, with selected practice kept apart.
  await page.evaluate(() => window.patternCheck.history());
  const mistakes = section('Mistakes');
  assert.match(await mistakes.innerText(), /latest 2 sessions of General practice and assessments/);
  assert.match(await mistakes.innerText(), /4 recent sessions checked\. 1 without word tracking\./);
  const words = mistakes.locator('table').first();
  assert.deepEqual(await row(words, 'because'), ['because', '2/2', '2/4', '2', '1', '300 ms', 'general →']);
  assert.equal(await words.getByRole('link', { name: 'No dedicated “because” exercise. Start General practice' }).getAttribute('href'),
    './index.html?mode=practice&practice=general');
  assert.deepEqual(await row(mistakes.locator('table').nth(1), 'be'), ['be', '2/2', '3/6', '1', 'because, before', 'practise →']);
  assert.match(await mistakes.innerText(), /Typed instead\s+e for b ×3/);
  assert.doesNotMatch(await mistakes.innerText(), /second measured session is needed/);
  await page.locator('summary', { hasText: 'Targeted practice · 1 session' }).click();
  // The disclosure fills on its toggle event, one task after the click.
  await mistakes.locator('details', { has: page.locator('summary', { hasText: 'Targeted practice' }) }).locator('.insight-stack').waitFor();
  assert.match(await mistakes.locator('details', { has: page.locator('summary', { hasText: 'Targeted practice' }) }).innerText(), /second measured session is needed/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

  // Missing, clean, partial and ambiguous evidence say so without inventing a zero.
  await page.evaluate(() => window.patternCheck.old());
  assert.match(await host.innerText(), /Word and correction tracking is unavailable for this run\./);
  assert.equal(await page.locator('summary').count(), 0);
  await page.evaluate(() => window.patternCheck.clean());
  assert.match(await host.innerText(), /All 1 scored word right first time\./);
  assert.match(await host.innerText(), /All 1 letter pair right first time\./);
  await page.evaluate(() => window.patternCheck.partial());
  assert.match(await host.innerText(), /Word tracking covers 2 of 3 passages\./);
  await page.evaluate(() => window.patternCheck.unknown());
  assert.deepEqual(await row(section('Words').locator('table'), 'be'), ['be', '—', '1', '0', 'untimed']);
  assert.match(await host.innerText(), /1 first pass couldn’t be scored\./);
  assert.match(await host.innerText(), /No within-word letter pairs could be scored\./);
  assert.doesNotMatch(await host.innerText(), /0 other|0%|NaN|Infinity/);
  await page.evaluate(() => window.patternCheck.missed());
  assert.deepEqual(await row(section('Words').locator('table'), 'be'), ['be', '0/1', '0', '1', '—']);
  assert.deepEqual(await row(section('Pairs').locator('table'), 'be'), ['be', '1/1', '0', 'be']);
  await page.evaluate(() => window.patternCheck.incomplete());
  assert.match(await host.innerText(), /Only part of your history is shown/);
  assert.deepEqual(errors, []);
  console.log(`Passed ${launched.engine} pattern tables, denominators, drill callback, keyboard disclosure and 320px layout on port ${port}.`);
} finally {
  await browser?.close();
  await server.close();
}
