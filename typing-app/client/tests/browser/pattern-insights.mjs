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
    body: '<!doctype html><html lang="en"><title>Pattern check</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/src/style.css"><main id="test"></main></html>' }));
  await page.goto(base + '/pattern-test');
  await page.evaluate(async () => {
    const { mountPatternResult, mountPatternHistory } = await import('/src/pattern-insights.ts');
    const { patternRuns, run, passage, word } = await import('/tests/fixtures/patterns.ts');
    const { manualPairs } = await import('/src/corpus-v2.ts');
    const host = document.querySelector('#test');
    const [recent, earlier] = patternRuns();
    const old = run('old', [{ promptText: 'before', diagnosticsAvailable: true }]);
    const options = { practiceHref(intent) {
      if (intent.kind === 'pair' && manualPairs.includes(intent.pair)) return './practice.html?mode=practice&practice=manual&pair=' + intent.pair;
    } };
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

  const summary = page.locator('summary');
  await page.locator('h2').filter({ hasText: 'Words and corrections' }).waitFor();
  assert.match(await page.locator('#test').innerText(), /typed “eb” for “be” on 1\/4 attempts/);
  await page.keyboard.press('Tab');
  assert.equal(await summary.first().evaluate(el => el === document.activeElement), true);
  await page.keyboard.press('Enter');
  const words = page.locator('details').first();
  await words.locator('li').first().waitFor();
  assert.match(await words.innerText(), /1 repair episode across 1 occurrence in 1 session, 2 characters deleted/);
  assert.match(await words.innerText(), /1 unfinished/);
  assert.equal(await words.getByRole('link').count(), 0);

  await page.evaluate(() => window.patternCheck.history());
  const host = page.locator('#test');
  assert.match(await host.innerText(), /4 recent sessions checked\. 1 without word tracking/);
  assert.match(await host.innerText(), /General practice and assessments · 2 sessions/);
  assert.match(await host.innerText(), /Targeted practice · 1 session/);
  assert.match(await host.innerText(), /second measured session is needed/);
  await summary.filter({ hasText: 'Word outcomes' }).first().click();
  const because = page.locator('li').filter({ has: page.getByText('because', { exact: true }) }).first();
  await because.waitFor();
  assert.match(await because.innerText(), /2\/4 \(50%\)/);
  assert.match(await because.innerText(), /3\/4 \(75%\)/);
  assert.match(await because.innerText(), /650 ms \(2 timings\)/);
  assert.match(await because.innerText(), /300 ms \(2\/3 repairs timed\)/);
  assert.match(await because.innerText(), /“be” was reversed on 1\/4 attempts here\. Across 1 other word \(“before”\), it was reversed on 0\/2 attempts/);
  await summary.filter({ hasText: 'Letter-pair' }).first().click();
  const pair = page.locator('li').filter({ has: page.getByText('be', { exact: true }) }).first();
  await pair.waitFor();
  assert.match(await pair.innerText(), /3\/6 \(50%\)/);
  assert.match(await pair.innerText(), /1\/6 \(16.7%\)/);
  assert.match(await pair.innerText(), /Missed in 2 of 2 words/);
  assert.match(await pair.innerText(), /Reversal observed in 1 of those 2 words/);
  assert.equal(await pair.getByRole('link', { name: 'Practise the pair “be”' }).getAttribute('href'),
    './practice.html?mode=practice&practice=manual&pair=be');
  await summary.filter({ hasText: 'key confusions' }).first().click();
  await page.getByText('Expected “b”, typed “e”', { exact: true }).first().waitFor();
  assert.match(await host.innerText(), /3 first attempts in 2 sessions/);
  const more = host.getByRole('button', { name: /^Show \d+ more/ }).first();
  await more.focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'LI');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.evaluate(() => window.patternCheck.old());
  assert.match(await host.innerText(), /tracking is unavailable/);
  assert.equal(await summary.count(), 0);
  await page.evaluate(() => window.patternCheck.clean());
  assert.match(await host.innerText(), /1 of 1 scored word correct on the first pass\. 0 repair episodes/);
  await page.evaluate(() => window.patternCheck.partial());
  assert.match(await host.innerText(), /tracking covers 2 of 3 passages/);
  await page.evaluate(() => window.patternCheck.unknown());
  await summary.first().click();
  await host.locator('li').waitFor();
  assert.match(await host.innerText(), /1 with unknown outcome/);
  assert.match(await host.innerText(), /Recovery time unavailable/);
  assert.match(await host.innerText(), /No scoreable within-word pair attempts/);
  assert.doesNotMatch(await host.innerText(), /0%|NaN|Infinity/);
  await page.evaluate(() => window.patternCheck.missed());
  assert.match(await host.innerText(), /“be” finished incorrectly on 1\/1 scored completions/);
  await summary.first().click();
  await host.locator('li').waitFor();
  assert.match(await host.innerText(), /No repair episodes observed\. 0 characters deleted/);
  await page.evaluate(() => window.patternCheck.incomplete());
  assert.match(await host.innerText(), /Only part of your history is shown/);
  assert.deepEqual(errors, []);
  console.log(`Passed ${launched.engine} pattern views, denominators, drill callback, keyboard disclosure and 320px layout on port ${port}.`);
} finally {
  await browser?.close();
  await server.close();
}
