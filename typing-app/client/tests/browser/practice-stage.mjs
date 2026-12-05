// Production-stage cases for COACH_PHASE=stage. Every read goes through the real coach and synthetic IndexedDB.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { foldCoachHistory, laterMeanRange, loadCoachModel, update } from '../../src/coach-model.ts';
import { validateResult } from '../../src/storage.ts';

const firstVisit = 'New here? Type a few General blocks and TypeForge will find the letter pairs that slow you down.';
const hint = "Underlined: ou, the pair you're practising.";
const outsideNote = 'Your speed is outside the range the model learned from (about 32–150 WPM), so its expectations are extrapolated.';
const legacy = JSON.parse(readFileSync(new URL('../fixtures/legacy-v1.json', import.meta.url), 'utf8'));
const states = [
  ['empty', 0, 'Suggested needs clean General typing first, so this block is General.',
    'Suggested looks for a letter pair that takes you longer than expected at your speed. It learns from General practice passages you finish without a slip. None are saved yet.'],
  ['watching', 6, "Suggested is watching ou. It isn't sure yet, so this block is General.",
    "From 6 clean passages, ou may take you longer than expected (3 timings). Suggested only names a pair when it's confident, so keep typing General practice."],
  ['building', 24, 'No pair stands out yet, so this block is General.',
    'Suggested has read 24 clean passages and no letter pair stands out yet. It names a pair only when one clearly takes you longer than expected at your speed.'],
  ['settled', 140, 'No pair is clearly slow for you, so this block is General.',
    'From 140 clean passages, none of your letter pairs clearly takes longer than expected at your speed. General practice is the best use of your time.'],
  ['full-window', 205, 'No pair is clearly slow for you, so this block is General.',
    'From 200+ clean passages, none of your letter pairs clearly takes longer than expected at your speed. General practice is the best use of your time.'],
  ['paused', 21, "Suggested is paused because your recent typing doesn't fit the model well, so this block is General.",
    "Suggested checks its predictions against your recent passages. Only 64% of 120 checks fell inside its ranges (it needs 70%), so it's paused until your typing fits better. Keep typing General practice."],
  ['paused-near', 21, "Suggested is paused because your recent typing doesn't fit the model well, so this block is General.",
    "Suggested checks its predictions against your recent passages. Just under 70% of 200 checks fell inside its ranges (it needs 70%), so it's paused until your typing fits better. Keep typing General practice."],
  ['ready', 15, hint + '\nYour ou takes about 2.2× as long as expected at your speed.',
    'Your ou takes about 2.2× as long as expected at your speed (15 timings). These passages repeat it. See your timings in the Lab →'],
  ['extrapolated', 15, hint + '\nYour ou takes about 2.2× as long as expected at your speed.',
    'Your ou takes about 2.2× as long as expected at your speed (15 timings). These passages repeat it. See your timings in the Lab →'],
  ['unsupported-keyboard', 0, 'Suggested needs clean General typing first, so this block is General.',
    'Suggested looks for a letter pair that takes you longer than expected at your speed. It learns from General practice passages you finish without a slip. None are saved yet. Your last run didn’t count: Suggested needs a physical QWERTY keyboard, which TypeForge detects as you type.'],
];

function savedGeneral(state, count, model) {
  if (state === 'unsupported-keyboard') {
    const source = { ...legacy, mode: 'practice', settings: { ...legacy.settings, qwerty: false },
      sentences: legacy.sentences.map(s => ({ ...s, eligible: false, qualityFlags: ['unsupported-layout'], pairs: {} })) };
    validateResult(source);
    return [source];
  }
  const sentences = [];
  let checks = 0;
  for (let i = 0; i < count; i++) {
    const hasOu = state === 'ready' || state === 'extrapolated' || (state === 'watching' && i % 2);
    const prompt = 'the red sun' + (hasOu ? ' outside' : state === 'paused-near' ? ' sits by' : '');
    const pairs = {};
    const keys = {};
    for (const letter of prompt) {
      const stats = keys[letter] ??= { attempts: 0, firstAttempts: 0, correct: 0, firstErrors: 0 };
      stats.attempts++; stats.firstAttempts++; stats.correct++;
    }
    const prior = state.startsWith('paused') && i ? update(model, foldCoachHistory(sentences)) : null;
    for (const word of prompt.split(' ')) for (let j = 1; j < word.length; j++) {
      const pair = word.slice(j - 1, j + 1);
      const p = (pair.charCodeAt(0) - 97) * 26 + pair.charCodeAt(1) - 97;
      let mean = model.a[p];
      if (state === 'extrapolated') mean += model.b[p] * (model.low - model.center) - .55;
      if (pair === 'ou') mean += Math.log(state === 'extrapolated' ? 2.7 : state === 'ready' ? 2.6 : 1.4);
      if (prior) {
        const [low, high] = laterMeanRange(model, prior, pair, 1);
        mean = checks++ < (state === 'paused-near' ? 139 : 77) ? (low + high) / 2 : low - .1;
      }
      const observation = pairs[pair] ??= { count: 0, logSum: 0 };
      observation.count++; observation.logSum += mean;
    }
    sentences.push({ ...legacy.sentences[0], promptId: 'stage-' + i, promptText: prompt, response: prompt, keys, pairs });
  }
  const sources = [];
  for (let i = 0; i < count; i += 5) {
    const block = sentences.slice(i, i + 5);
    const characters = block.reduce((sum, s) => sum + s.response.length, 0);
    const wpm = characters * 12000 / 60000;
    const source = { ...legacy, id: crypto.randomUUID(), mode: 'practice', completedAt: new Date(Date.UTC(2026, 10, 17, 9, i)).toISOString(),
      sentences: block, metrics: { ...legacy.metrics, correctCharacters: characters, correctAttempts: characters, attemptedCharacters: characters, wpm },
      chartSamples: [{ ...legacy.chartSamples[0], wpm }] };
    validateResult(source);
    sources.push(source);
  }
  return sources;
}

async function seed(page, sources) {
  await page.evaluate(sources => new Promise((resolve, reject) => {
    const open = indexedDB.open('typeforge');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('currentResults', 'readwrite');
      for (const source of sources) tx.objectStore('currentResults').add(source);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), sources);
}

async function positions(page, target, kind) {
  return page.evaluate(({ target, kind }) => {
    const marked = (el, name) => {
      const indices = [];
      let index = 0;
      for (const node of el.childNodes) {
        const text = node.textContent;
        if (node.classList?.contains(name)) for (let offset = 0; offset < text.length; offset++) indices.push(index + offset);
        index += text.length;
      }
      return indices;
    };
    return ['#previous-prompt', '#prompt', '#next-prompt'].map(id => {
      const el = document.querySelector(id);
      const text = id === '#prompt' ? document.querySelector('#target-description').textContent.slice('Passage to copy: '.length) : el.textContent;
      const errors = marked(el, id === '#prompt' ? 'wrong' : 'missed');
      const expected = [];
      const re = new RegExp(kind === 'word' ? '\\b' + target + '\\b' : target, 'g');
      for (const match of text.matchAll(re)) for (let j = 0; j < target.length; j++) {
        if (!errors.includes(match.index + j)) expected.push(match.index + j);
      }
      return { id, expected, actual: marked(el, 'practice-target'), errors };
    });
  }, { target, kind });
}

async function key(page, ch) { await page.keyboard.press(ch === ' ' ? 'Space' : ch); }

export async function stageFlows({ world, capture, verifyIsolation, check, base, screens, widths }) {
  const model = await loadCoachModel();
  const manifest = ['# U2 practice-stage screenshots', '', 'Installed Chrome, production preview, synthetic IndexedDB and native keyboard events. Each link opens a full-page capture at the stated viewport.', '',
    '| State and fixture | 1440 × 900 | 390 × 844 | 320 × 640 |', '| --- | --- | --- | --- |'];
  async function shot(page, name, description) {
    await capture(page, name, 'stage');
    const links = widths.map(([width]) => `[${name}-${width}.png](${name}-${width}.png)`).join(' | ');
    manifest.push(`| ${description} | ${links} |`);
  }
  async function why(page, name, description) {
    const passageTop = () => page.locator('#prompt').evaluate(el => el.getBoundingClientRect().top + scrollY);
    const before = await passageTop();
    await page.locator('#why-trigger').click();
    await shot(page, name, description);
    await page.locator('#typing-input').focus();
    await page.locator('.why-panel').waitFor({state:'hidden'});
    assert.equal(await passageTop(), before, 'returning to typing restores the same active line');
  }

  for (const [state, count, slotText, whyText] of states) {
    const w = await world('stage-' + state);
    try {
      await w.context.addInitScript(() => { Math.random = () => .112; });
      const page = await w.open('/index.html');
      const today = page.locator('#today-summary .first-visit');
      await today.waitFor();
      assert.equal(await today.innerText(), firstVisit);
      if (state === 'empty') await shot(page, 'first-visit', 'General on an empty profile, before the first keystroke.');
      await seed(page, savedGeneral(state, count, model));
      await page.goto(base + '/index.html?practice=recommended&duration=15');
      const warning = page.locator('#exercise-warning');
      await warning.filter({ hasText: slotText.split('\n').at(-1) }).waitFor();
      assert.equal(await warning.textContent(), slotText);
      assert.ok(await warning.evaluate(el => el.offsetHeight <= 2 * parseFloat(getComputedStyle(el).lineHeight)), 'slot fits two desktop lines');
      assert.deepEqual(await page.locator('#coach-why p').allTextContents(), state === 'extrapolated' ? [whyText, outsideNote] : [whyText]);
      assert.equal(await today.isVisible(), state === 'empty', 'any saved result, including yesterday’s, ends the welcome');
      assert.equal(await page.locator('#prediction-state').isVisible(), false);
      const issued = state === 'ready' || state === 'extrapolated';
      assert.equal(await page.locator('#suggested-item').innerText(), issued ? 'suggested · ou' : 'suggested');
      if (!issued) assert.equal(await page.locator('.practice-target').count(), 0);
      await page.locator('#typing-input').focus();
      await shot(page, 'suggested-' + state, `Suggested, ${state}, with ${count} saved clean passages. The slot and selected rail key are visible.`);
      await why(page, 'why-' + state, `Suggested explanation for the same ${state} history.`);
      check(state + ': real history selects the expected slot, explanation, key and first-visit state', 'stage', true);
      if (state === 'empty') {
        await key(page, 't');
        await page.clock.fastForward(15500);
        await page.locator('#save-state').filter({hasText:'Saved in this browser.'}).waitFor();
        const activity = page.locator('#today-count');
        await activity.filter({hasText:'Today:'}).waitFor();
        assert.equal(await today.isVisible(), false);
        assert.doesNotMatch(await activity.innerText(), /Europe|London|UTC|local time/i);
        await shot(page, 'today-saved', 'First General result successfully saved. The activity line replaces the welcome.');
      }
      if (state === 'building') {
        await page.goto(base + '/index.html?practice=general');
        await page.locator('#coach-why').filter({hasText:'(24 so far)'}).waitFor({state:'attached'});
        await why(page, 'why-general', 'General with 24 clean passages. The explanation includes the timer and interruption sentence.');
      }
      if (state === 'ready') {
        await focusedCases(page, base, widths, shot, why, check);
      }
      await verifyIsolation(w, page);
    } finally { await w.context.close(); }
  }
  writeFileSync(path.join(screens, 'manifest.md'), manifest.join('\n') + '\n');
}

async function focusedCases(page, base, widths, shot, why, check) {
  await page.goto(base + '/index.html?practice=manual&pair=ou&duration=120');
  await page.locator('#coach-why').filter({hasText:'(15 timings)'}).waitFor({state:'attached'});
  await why(page, 'why-pair', 'Manual ou with 15 eligible timings for that pair.');
  const input = page.locator('#typing-input');
  const prompt = () => page.locator('#target-description').textContent().then(s => s.slice('Passage to copy: '.length));
  const first = await prompt();
  const priorMiss = first.indexOf('ou');
  for (const [i, ch] of [...first + ' '].entries()) await key(page, i === priorMiss ? 'x' : ch);
  const second = await prompt();
  const miss = second.indexOf('ou', second.indexOf('ou') + 2);
  assert.ok(miss > 1 && second.indexOf('ou', miss + 2) > miss);
  for (const ch of second.slice(0, miss)) await key(page, ch);
  await key(page, 'x');
  assert.equal(await page.locator('#exercise-warning').textContent(), '');
  assert.equal(await page.locator('#practice-target-help').textContent(), ' Practising ou.');
  for (const [width, height] of widths) {
    await page.setViewportSize({width, height});
    const lines = await positions(page, 'ou', 'pair');
    for (const line of lines) { assert.deepEqual(line.actual, line.expected, line.id); assert.ok(line.actual.length); }
    assert.deepEqual(lines[0].errors, [priorMiss]);
    assert.deepEqual(lines[1].errors, [miss]);
    const metrics = await page.evaluate(() => {
      const glyphs = [...document.querySelector('#prompt').children];
      const coords = () => glyphs.map(el => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; });
      const painted = coords();
      const marks = [...document.querySelectorAll('.practice-target')];
      const item = cl => document.querySelector(cl);
      const color = el => getComputedStyle(el).textDecorationColor;
      const palette = variable => { const el = document.createElement('span'); el.style.color = 'var(' + variable + ')'; document.body.append(el); const c = getComputedStyle(el).color; el.remove(); return c; };
      const colours = [color(item('#prompt .correct.practice-target')), color(item('#prompt .practice-target:not(.correct)')),
        color(item('#previous-prompt .practice-target')), color(item('#next-prompt .practice-target')), color(item('#prompt .wrong'))];
      const expectedColours = ['--edge', '--ink', '--context', '--context', '--vermilion'].map(palette);
      for (const m of marks) m.classList.remove('practice-target');
      const plain = coords();
      for (const m of marks) m.classList.add('practice-target');
      return { painted, plain, colours, expectedColours, caret: glyphs.indexOf(item('#prompt .cursor')), native: item('#typing-input').selectionEnd,
        firstError: glyphs.indexOf(item('#prompt .first-mismatch')), expected: item('#prompt .first-mismatch').dataset.expected,
        errorStyle: getComputedStyle(item('#prompt .wrong')).textDecorationStyle, wrapped: new Set(painted.map(r => r[1])).size > 1 };
    });
    assert.deepEqual(metrics.painted, metrics.plain, 'decorations never change a glyph rectangle');
    assert.deepEqual(metrics.colours, metrics.expectedColours);
    assert.equal(metrics.caret, miss + 1); assert.equal(metrics.native, metrics.caret);
    assert.equal(metrics.firstError, miss); assert.equal(metrics.expected, 'o'); assert.equal(metrics.errorStyle, 'wavy');
    if (width === 320) assert.equal(metrics.wrapped, true);
  }
  await shot(page, 'pair-mid-run', 'Manual ou. One earlier target is correct, another contains a native key error, and the last is ahead of the caret. The previous passage has a committed target error.');
  await input.press('Backspace');
  await key(page, 'o');
  assert.equal(await page.locator('#prompt .wrong').count(), 0);
  check('pair marks preserve all glyph rectangles, wrapped native caret indices and overlapping errors at all three widths', 'stage', true);

  await page.goto(base + '/index.html?practice=word&word=time&duration=30');
  await page.locator('#exercise-warning').filter({hasText:'Underlined: “time”'}).waitFor();
  for (const line of await positions(page, 'time', 'word')) assert.deepEqual(line.actual, line.expected);
  assert.equal(await page.locator('#practice-target-help').textContent(), ' Practising time.');
  await shot(page, 'word', 'The supported word exercise for “time” with whole-word marks and its first-key hint.');
  await why(page, 'why-word', 'Word practice for “time”.');
  await page.evaluate(() => {
    window.targetHelpChanges = 0;
    new MutationObserver(list => { window.targetHelpChanges += list.length; })
      .observe(document.querySelector('#practice-target-help'), { childList: true, subtree: true, characterData: true });
  });
  for (const ch of await prompt() + ' ') await key(page, ch);
  for (const line of await positions(page, 'time', 'word')) {
    assert.deepEqual(line.actual, line.expected);
    assert.ok(line.actual.length, line.id);
  }
  assert.equal(await page.evaluate(() => window.targetHelpChanges), 0, 'the accessible target stays put while typing and advancing');
  await page.goto(base + '/index.html?practice=word&word=time');
  await page.locator('#practice-kind [value=manual]').click();
  await page.locator('#coach-why').filter({hasText:'looks about as fast as expected (15 timings)'}).waitFor({state:'attached'});
  await input.focus();
  await shot(page, 'rail-word-to-pair', 'Changing a word drill to manual Pair preserves the word key. All four choices and the pair selector fit the rail.');
  await why(page, 'why-pair-as-expected', 'Manual th. Its measured gap is below the expectation at this speed.');
  await page.goto(base + '/index.html?practice=manual&pair=an');
  await page.locator('#suggested-item').filter({hasText:'ou'}).waitFor();
  assert.equal(await page.locator('#coach-why').textContent(), 'You chose an. These passages repeat it, underlined.');
  await why(page, 'why-pair-unmeasured', 'Manual an. The saved history contains no timings for this pair.');
  await page.goto(base + '/practice.html?duration=60');
  assert.equal(await page.locator('.practice-target').count(), 0);
  await page.locator('#prediction-state').filter({hasText:/model|baseline/i}).waitFor({state:'attached'});
  await why(page, 'why-assessment', 'Assessment, retaining its prediction and baseline explanation.');

  for (const [width, height] of widths) {
    await page.setViewportSize({width, height});
    let release;
    const held = new Promise(resolve => { release = resolve; });
    const match = '**/coach-table-*.js';
    await page.route(match, async route => { await held; await route.continue(); });
    const rail = page.locator('#suggested-item');
    const geometry = () => page.evaluate(() => ['#suggested-item', '#rail', '#prompt', '#prompt .cursor'].map(id => {
      const r = document.querySelector(id).getBoundingClientRect(); return [r.x, r.y, r.width, r.height];
    }));
    let before;
    try {
      // WebKit waits for the held coach chunk at window.load. The passage is ready earlier.
      await page.goto(base + '/index.html?practice=general', {waitUntil: 'commit'});
      await page.locator('#prompt .cursor').waitFor();
      assert.equal(await rail.innerText(), 'suggested');
      before = await geometry();
    } finally { release(); }
    await rail.filter({hasText:'suggested · ou'}).waitFor();
    assert.deepEqual(await geometry(), before, 'the late key label leaves the rail, passage and caret fixed');
    assert.equal(await page.locator('.practice-target').count(), 0, 'General stays unmarked when the rail learns its Suggested pair');
    await page.unroute(match);
  }
  await shot(page, 'rail-ready', 'General with a delayed coach read. Its existing Suggested key updates in place to show ou.');
  check('late Suggested label leaves the passage, caret and key geometry unchanged at all three widths', 'stage', true);
  let resume;
  const pending = new Promise(resolve => { resume = resolve; });
  // Finish the download so WebKit can paint the loading state. Hold the real
  // module's evaluation until every viewport has been captured.
  await page.exposeFunction('waitForStageCoach', () => pending);
  await page.route('**/coach-table-*.js', async route => {
    const response = await route.fetch();
    await route.fulfill({response, body: 'await window.waitForStageCoach();\n' + await response.text()});
  });
  try {
    await page.goto(base + '/index.html?practice=recommended', {waitUntil: 'commit'});
    await page.locator('#exercise-warning').filter({hasText:'Checking your saved timings…'}).waitFor();
    await shot(page, 'suggested-loading', 'Suggested requested while the saved coach read is held. No target has been assigned yet.');
  } finally { resume(); }
  await page.locator('#suggested-item').filter({hasText:'ou'}).waitFor();
}
