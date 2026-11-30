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
  // A row read as its header and cells, from the first table (words) or the second (pairs).
  async function row(host, subject, table = 0) {
    const rows = host.locator('table').nth(table).locator('tbody tr').filter({has: page.locator('th', {hasText: new RegExp(`^${subject}$`)})});
    if (!await rows.count()) return null;
    return rows.first().evaluate(tr => [...tr.cells].map(cell => cell.textContent.trim()));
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
    await page.getByRole('button', {name: 'Inspect keys and words'}).click();
    const host = page.locator('#result-patterns');
    const live = await row(host, 'the');
    assert.deepEqual(live, ['the', '0/1', '1', '0', `${swapped ? 45 : 15} ms`]);
    assert.deepEqual(await row(host, 'morning'), ['morning', '0/1', '0', '1', '—']);
    // The run ended inside "light": its repair started but was never timed or finished.
    assert.deepEqual(await row(host, 'light'), ['light', '—', '1', '0', 'untimed']);
    assert.match(await host.innerText(), /1 word unfinished when time ran out/);
    assert.match(await page.locator('#key-observation').innerText(), /left with a mistake: “morning”/);
    assert.doesNotMatch(await page.locator('#key-observation').innerText(), /repaired after a slip: .*light/);
    assert.match(await page.locator('#result-pairs').innerText(), /Clean intervals|This run has no/);
    await page.locator('#result-pairs .pair-focus').getByText('Suggested focus').waitFor();
    await page.locator('#full-result').click();
    await page.reload();
    assert.deepEqual(await row(host, 'the'), live);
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
  await history.getByText(/latest 2 sessions of General practice and assessments/).waitFor();
  assert.deepEqual(await row(history, 'the'), ['the', '2/2', '0/2', '2', '0', '30 ms', 'practise →']);
  await history.getByRole('link', {name: 'Practise the word “the”'}).waitFor();
  assert.deepEqual((await row(history, 'th', 1)).slice(0, 5), ['th', '1/1', '1/1', '1', 'the']);
  assert.deepEqual(await row(history, 'light'), ['light', '2/2', '—', '2', '0', 'untimed', 'practise →']);
  await page.goto(base + '/results.html?id=' + results[1].id);
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', {name: 'delete', exact: true}).click();
  await history.getByText(/latest 1 session of General practice and assessments/).waitFor();
  assert.deepEqual(await row(history, 'the'), ['the', '1/1', '0/1', '1', '0', '15 ms']);
  assert.equal(await history.getByRole('link', {name: 'Practise the word “the”'}).count(), 0);
  assert.equal(await row(history, 'th', 1), null);
  assert.doesNotMatch(await history.innerText(), /t for h/);
  assert.deepEqual(errors, []);
});
