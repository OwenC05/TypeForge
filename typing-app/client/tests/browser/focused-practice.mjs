// Run after npm run build. The browser uses a fresh temporary profile and native keyboard input.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { preview } from 'vite';
import { practicePrompts } from '../../src/corpus.ts';
import { assessmentPrompts, selectPairPrompts, wordPassages } from '../../src/corpus-v2.ts';
import { launchBrowser } from './browser-engine.mjs';

const port = Number(process.env.BROWSER_PORT ?? 5365);
const base = `http://127.0.0.1:${port}`;
let browser, server;
before(async () => {
  server = await preview({ preview: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'error' });
  ({browser} = await launchBrowser());
});
after(async () => { await browser?.close(); await server?.close(); });

async function prompt(page) {
  const visible = (await page.locator('#prompt').textContent()).replaceAll('\u200b', '');
  assert.equal(await page.locator('#target-description').textContent(), 'Passage to copy: ' + visible);
  return visible;
}

async function press(page, key) {
  await page.keyboard.press(key === ' ' ? 'Space' : key);
  await page.clock.runFor(15);
}

async function typePassage(page, text, repairHe = false) {
  for (let i = 0; i < text.length; i++) {
    if (repairHe && text.startsWith('he', i)) {
      for (const key of ['e', 'h', 'Backspace', 'Backspace']) await press(page, key);
    }
    await press(page, text[i]);
  }
  await press(page, ' ');
}

async function finish(page) {
  await page.clock.fastForward(125000);
  await page.locator('#save-state').filter({hasText: 'Saved in this browser'}).waitFor();
  await page.getByRole('button', {name: 'Inspect keys and words'}).click();
}

async function readSaved(page) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#export-result').click()]);
  let text = '';
  for await (const chunk of await download.createReadStream()) text += chunk;
  return JSON.parse(text);
}

// Practice targets lead their tables, so the link is visible without opening a disclosure.
async function openFinding(host, name, kind) {
  const link = host.getByRole('link', {name: `Practise the ${kind} “${name}”`, exact: true}).first();
  await link.waitFor();
  return link;
}

async function completeDrill(page, name, kind) {
  const passages = kind === 'word' ? wordPassages(name) : selectPairPrompts(name, () => 0.999999);
  const ids = new Map(passages.map(p => [p.id, p.text]));
  const stage = page.locator('#stage');
  await page.locator('#block-identity').filter({hasText: name}).waitFor();
  const plan = (await stage.getAttribute('data-prompt-ids')).split(' ');
  assert.ok(plan.length && plan.every(id => ids.has(id)));
  const first = await prompt(page);
  assert.equal(first, ids.get(plan[0]));
  if (kind === 'pair') {
    assert.equal(plan.filter(id => id.startsWith('warmup-')).length, 1);
    assert.equal(plan[0], `warmup-v3-${name}-${first.replaceAll(' ', '-')}`);
    assert.ok(first.split(' ').every(w => w.includes(name)));
    assert.match(plan[1], /^tatoeba-\d+$/);
  } else assert.ok(plan.every(id => !id.startsWith('warmup-')));
  const repeat = kind === 'word' && plan.length === 1;
  if (repeat) assert.match(await page.locator('#block-identity').innerText(), /repeated passage/i);
  await page.locator('#typing-input').focus();
  await typePassage(page, first);
  assert.equal(await prompt(page), ids.get(plan[1] ?? plan[0]));
  await finish(page);
  assert.match(await page.locator('.result-label').innerText(), new RegExp(name, 'i'));
  assert.equal(await page.locator('#result-actions .action-note').textContent(), `keep practising ${kind === 'word' ? `“${name}”` : name}`);
  await page.locator('#full-result').click();
  const row = await readSaved(page);
  assert.deepEqual(row.qualityFlags, []);
  assert.equal(row.mode, 'practice');
  assert.equal(row.sentences[0].promptId, plan[0]);
  assert.equal(row.sentences[0].promptText, first);
  assert.equal(row.sentences[0].response, first);
  assert.equal(row.sentences[0].eligible, true);
  if (kind === 'word') assert.deepEqual(row.wordDrill, {word: name, passageCount: plan.length});
  else assert.deepEqual(row.manualDrill, {source: 'manual', pair: name});
  assert.match(await page.locator('#result-patterns').innerText(), /selected practice text/);
  const savedLabel = page.locator('h1');
  assert.match(await savedLabel.innerText(), new RegExp(name, 'i'));
  if (repeat) assert.match(await savedLabel.innerText(), /repeated passage/i);
  await page.getByRole('link', {name: 'Keep practising'}).click();
  assert.equal(new URL(page.url()).searchParams.get(kind), name);
  assert.equal(new URL(page.url()).searchParams.get('duration'), String(row.settings.durationMs / 1000));
  const replay = await prompt(page);
  assert.ok(passages.some(p => p.text === replay));
  if (repeat) assert.equal(replay, first);
  return row.id;
}

test('native General findings open matching word and pair workouts and persist through Progress and replay', async () => {
  const context = await browser.newContext({viewport: {width: 320, height: 740}});
  try {
    // Leave Fisher–Yates in source order for two reproducible General runs.
    await context.addInitScript(() => { Math.random = () => 0.999999; });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 1000));
    await page.goto(base + '/?practice=general&duration=15');
    for (let run = 0; run < 2; run++) {
      await page.locator('#typing-input').focus();
      assert.equal(await prompt(page), practicePrompts[0].text);
      await typePassage(page, practicePrompts[0].text, true);
      await typePassage(page, await prompt(page)); // eligible ordinary timing in each run
      await finish(page);
      await openFinding(page.locator('#result-patterns'), 'the', 'word');
      if (run === 0) await page.locator('#again').click();
    }
    await page.locator('#full-result').click();
    await (await openFinding(page.locator('#result-patterns'), 'the', 'word')).click();
    const multi = await completeDrill(page, 'the', 'word');
    const drills = [multi];
    for (const [kind, name] of [['word', 'kitchen'], ['pair', 'he']]) {
      await page.goto(base + '/progress.html');
      await (await openFinding(page.locator('#pattern-history'), name, kind)).click();
      drills.push(await completeDrill(page, name, kind));
    }
    await page.goto(base + '/progress.html?pair=he');
    const history = page.locator('#pattern-history');
    await history.getByText(/latest 2 sessions of General practice and assessments/).waitFor();
    await history.locator('summary', {hasText: 'Targeted practice · 3 sessions'}).waitFor();
    const sessions = page.locator('#history-rows');
    await sessions.getByText('Word practice · kitchen · repeated passage').waitFor();
    await sessions.getByText('Pair practice · he').waitFor();
    await sessions.getByText('Word practice · the').waitFor();
    const timing = page.locator('#pair-progress table tbody tr');
    await timing.first().waitFor();
    assert.equal(await timing.count(), 2);
    for (const id of drills) assert.equal(await timing.locator(`a[href*="${id}"]`).count(), 0);
    assert.match(await page.locator('#trend-summary').innerText(), /Complete an uninterrupted assessment/);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('unavailable word falls back to usable General and word parameters cannot select assessment text', async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(base + '/practice.html?mode=practice&practice=word&word=because');
    await page.locator('#exercise-warning').filter({hasText: 'Using General practice'}).waitFor();
    assert.match(await page.locator('#block-identity').innerText(), /General practice/i);
    const pageFallback = await prompt(page);
    assert.ok(practicePrompts.some(p => p.text === pageFallback));
    await page.goto(base + '/practice.html?practice=word&word=the');
    await page.locator('#block-identity').filter({hasText: 'Assessment'}).waitFor();
    const assessed = await prompt(page);
    assert.ok(assessmentPrompts.some(p => p.text === assessed));
  } finally { await context.close(); }
});

test('changing duration and replaying preserve the word while switching to General clears its provenance', async () => {
  const context = await browser.newContext({viewport: {width: 320, height: 740}});
  try {
    const page = await context.newPage();
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 1000));
    await page.goto(base + '/practice.html?mode=practice&practice=word&word=kitchen');
    await page.locator('#duration [value="15"]').click();
    await page.locator('#remaining').filter({hasText: /^15$/}).waitFor();
    const single = wordPassages('kitchen')[0].text;
    assert.equal(await prompt(page), single);
    await page.locator('#typing-input').focus();
    await typePassage(page, single);
    await finish(page);
    await page.locator('#again').click();
    assert.equal(await prompt(page), single);
    await page.locator('#practice-kind [value="manual"]').click();
    await page.locator('#manual-pair').waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.locator('#practice-kind [value="general"]').click();
    await page.locator('#block-identity').filter({hasText: 'General practice'}).waitFor();
    assert.equal(new URL(page.url()).searchParams.has('word'), false);
    const general = await prompt(page);
    assert.ok(practicePrompts.some(p => p.text === general));
    await page.locator('#typing-input').focus();
    await typePassage(page, general);
    await finish(page);
    await page.locator('#full-result').click();
    const row = await readSaved(page);
    assert.equal(row.settings.durationMs, 15000);
    for (const key of ['wordDrill', 'practiceFocus', 'manualDrill']) assert.equal(Object.hasOwn(row, key), false);
  } finally { await context.close(); }
});
