// Run after npm run build with PLAYWRIGHT_MODULE and BROWSER_PORT set.
import assert from 'node:assert/strict';
import test from 'node:test';
import { preview } from 'vite';
import { launchBrowser } from './browser-engine.mjs';

test('identical final responses keep different observed repairs after reopen and deletion', async t => {
  const port = Number(process.env.BROWSER_PORT ?? 5367);
  const base = `http://127.0.0.1:${port}`;
  const server = await preview({ preview: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'error' });
  t.after(() => server.close());
  const { browser } = await launchBrowser();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 320, height: 740 } });
  await context.addInitScript(() => { Math.random = () => 0.999999; });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await page.goto(base + '/?practice=general&duration=15');

  async function press(key) {
    await page.keyboard.press(key === ' ' ? 'Space' : key);
    await page.clock.runFor(15);
  }
  async function inspectWord(host, title) {
    const toggle = host.locator('summary').filter({hasText: 'Word outcomes and repairs'});
    await toggle.focus();
    await page.keyboard.press('Enter');
    return host.getByRole('listitem').filter({has: page.getByText(title, {exact: true})}).innerText();
  }
  const results = [];
  for (const swapped of [false, true]) {
    if (swapped) await page.goto(base + '/?practice=general&duration=15');
    assert.match(await page.locator('#target-description').innerText(), /^Passage to copy: the morning light /);
    await page.locator('#typing-input').focus();
    await press('h');
    if (swapped) { await press('t'); await press('Backspace'); }
    await press('Backspace');
    for (const ch of 'the morninx x') await press(ch);
    await press('Backspace'); // Unresolved repair in the third word.
    await page.clock.fastForward(16000);
    await page.locator('#save-state').filter({hasText: 'Saved in this browser'}).waitFor();
    await page.getByRole('button', {name: 'Inspect letters and run details'}).click();
    const host = page.locator('#result-patterns');
    const live = await inspectWord(host, 'the');
    assert.match(live, /First pass correct on 0\/1 .*Finished correctly on 1\/1/);
    assert.ok(live.includes(`Recovery averaged ${swapped ? 45 : 15} ms (1/1 repairs timed)`));
    assert.match(await page.locator('#result-pairs').innerText(), /on this run|This run has no/i);
    await page.locator('#result-pairs').getByRole('heading', {name: 'Current Suggested focus'}).waitFor();
    await page.locator('#full-result').click();
    await page.reload();
    assert.equal(await inspectWord(host, 'the'), live);
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#export-result').click()]);
    const stream = await download.createReadStream();
    let json = '';
    for await (const chunk of stream) json += chunk;
    const saved = JSON.parse(json);
    results.push(saved);
    const sentence = saved.sentences[0];
    assert.equal(sentence.response, 'the morninx ');
    const {words, confusions} = sentence.typingEvidence;
    assert.equal(words.length, 3);
    assert.deepEqual(words[0].swaps, swapped ? [0] : []);
    assert.deepEqual(words[0].pairAttempts, swapped ? [0] : [1]);
    assert.deepEqual(words[0].pairMisses, swapped ? [0] : []);
    assert.equal(words[0].removedCharacters, swapped ? 2 : 1);
    assert.deepEqual(confusions.filter(c => c.expected === 't'), [{expected: 't', actual: 'h', count: 1}]);
    assert.equal(confusions.some(c => c.expected === 'h' && c.actual === 't'), swapped);
    assert.equal(words[1].firstPass, 'missed');
    assert.equal(words[1].outcome, 'incorrect');
    assert.equal(words[1].repairCount, 0);
    assert.deepEqual([words[2].firstPass, words[2].outcome, words[2].repairCount, words[2].timedRepairs],
      ['unknown', 'unfinished', 1, 0]);
  }

  await page.getByRole('button', {name: 'menu'}).click();
  await page.getByRole('link', {name: /^progress$/i}).click();
  const history = page.locator('#pattern-history');
  await history.getByRole('heading', {name: 'General practice and assessments · 2 sessions'}).waitFor();
  const repeated = await inspectWord(history, 'the');
  assert.match(repeated, /2 occurrences in 2 sessions/);
  assert.match(repeated, /Recovery averaged 30 ms \(2\/2 repairs timed\)/);
  assert.match(repeated, /“th” was reversed on 1\/1 attempts/);
  await history.getByRole('link', {name: 'Practise the word “the”'}).waitFor();
  const unfinished = history.getByRole('listitem').filter({has: page.getByText('light', {exact: true})});
  assert.match(await unfinished.innerText(), /No scored completions · 2 unfinished/);
  assert.match(await unfinished.innerText(), /Recovery time unavailable/);
  await page.goto(base + '/results.html?id=' + results[1].id);
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', {name: 'Delete result'}).click();
  await history.getByRole('heading', {name: 'General practice and assessments · 1 session'}).waitFor();
  const remaining = await inspectWord(history, 'the');
  assert.match(remaining, /Recovery averaged 15 ms \(1\/1 repairs timed\)/);
  assert.equal(await history.getByRole('link', {name: 'Practise the word “the”'}).count(), 0);
  assert.doesNotMatch(await history.innerText(), /was reversed|You typed “ht”/);
  assert.deepEqual(errors, []);
});
