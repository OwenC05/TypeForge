// Production coach and native typing flows on an isolated IndexedDB and accelerated browser clock.
//   PLAYWRIGHT_MODULE=<playwright-core/index.mjs> COACH_OUT=<evidence dir> COACH_PHASE=real node tests/browser/coach-app.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { installSyntheticDatabase, launchBrowser } from './browser-engine.mjs';
import { timedPractice } from '../fixtures/timed-practice.ts';
import { coachSentences, evaluateCoach } from '../../src/coach.ts';
import { loadCoachModel } from '../../src/coach-model.ts';

assert.ok(process.env.COACH_OUT, 'Set COACH_OUT to the evidence directory');
const PORT = Number(process.env.BROWSER_PORT ?? 5324);
const BASE = `http://127.0.0.1:${PORT}`;
const PHASE = process.env.COACH_PHASE ?? 'real';
const OUT = path.resolve(process.env.COACH_OUT);
const SHOTS = path.join(OUT, 'screens');
mkdirSync(SHOTS, { recursive: true });
const WIDTHS = [[1440, 900], [390, 844], [320, 640]];
const START = new Date('2026-11-18T09:00:00.000Z');
const BAD = /undefined|NaN|\[object|\bnull\b/;

const checks = [];
const check = (id, source, pass, observed) => {
  checks.push({ id, source, pass: Boolean(pass), observed });
  console.log(pass ? 'PASS' : 'FAIL', `[${source}]`, id, pass ? '' : JSON.stringify(observed ?? null).slice(0, 600));
};
const errors = [];
const receipts = { phase: PHASE, port: PORT, node: process.execPath, started: new Date().toISOString() };

// ---------- Owned helper: one hidden Vite server on the strict port ----------
const portOpen = () => new Promise(resolve => { const socket = net.connect(PORT, '127.0.0.1'); socket.once('connect', () => { socket.destroy(); resolve(true); }); socket.once('error', () => resolve(false)); });
assert.ok(['real', 'typing-flow', 'stage'].includes(PHASE), 'Use COACH_PHASE=real, typing-flow or stage');
assert.equal(await portOpen(), false, `port ${PORT} must be free before the run`);
const args = ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'];
const server = spawn(process.execPath, args, { cwd: process.cwd(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
receipts.server = { pid: server.pid, executable: process.execPath, args, cwd: process.cwd(), windowsHide: true, shell: false };
let serverOutput = '', serverExited = false;
server.stdout.on('data', chunk => { serverOutput += chunk; });
server.stderr.on('data', chunk => { serverOutput += chunk; });
server.on('exit', code => { serverExited = true; receipts.server.exitCode = code; });
for (let attempt = 0; !serverOutput.replace(/\u001b\[[0-9;]*m/g, '').includes(`${BASE}/`); attempt++) {
  assert.ok(!serverExited && attempt < 200, `own strict-port server did not start: ${serverOutput}`);
  await new Promise(resolve => setTimeout(resolve, 100));
}
let browser;

// ---------- Fresh isolated contexts with a synthetic database ----------
const databases = new Set();
async function world(label) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const name = `typeforge-ui-synthetic-${randomUUID()}`;
  databases.add(name);
  await context.addInitScript(installSyntheticDatabase, name);
  await context.clock.install({ time: START });
  await context.clock.pauseAt(new Date(START.getTime() + 1000));
  async function open(url) {
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push({ world: label, url, message: error.message }));
    page.on('console', message => { if (message.type() === 'error') errors.push({ world: label, url, console: message.text() }); });
    await page.goto(BASE + url);
    await page.waitForSelector('#app > *');
    // Interception is verified before any check relies on storage: the page sees only the synthetic name.
    const synthetic = await page.evaluate(() => globalThis.__synthetic?.name);
    assert.equal(synthetic, name, 'synthetic database interception installed before app code');
    return page;
  }
  return { context, name, open, label };
}
async function verifyIsolation(w, page) {
  const names = await page.evaluate(async () => (await indexedDB.databases()).map(d => d.name));
  check(`isolation ${w.label}: only the UUID synthetic database exists`, 'real', names.every(n => n === w.name) && !names.includes('typeforge'), { names });
}

// ---------- Page helpers ----------
async function savedSources(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('typeforge');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('currentResults')) { db.close(); resolve([]); return; }
      const all = db.transaction('currentResults').objectStore('currentResults').getAll();
      all.onsuccess = () => { db.close(); resolve(all.result); };
      all.onerror = () => { db.close(); reject(all.error); };
    };
  }));
}
async function typeSentences(page, count, interval) {
  const input = page.locator('#typing-input');
  await input.focus();
  for (let i = 0; i < count; i++) {
    const text = (await page.locator('#target-description').textContent()).replace('Passage to copy: ', '');
    for (let at = 0; at <= text.length; at++) {
      const ch = text[at] ?? ' ';
      await page.clock.fastForward(interval(text.slice(at - 1, at + 1), i));
      await page.keyboard.press(ch === ' ' ? 'Space' : ch);
    }
    assert.equal(await input.inputValue(), '', 'Space submitted the passage');
  }
}
async function finishBlock(page, duration) {
  await page.clock.fastForward(duration + 150);
  await page.locator('#full-result:not([hidden])').waitFor({ state: 'attached' });
  const id = new URL(await page.locator('#full-result').getAttribute('href'), BASE).searchParams.get('id');
  return (await savedSources(page)).find(source => source.id === id);
}

// Layout at three widths: no horizontal overflow, no undefined/NaN copy, plus a capture.
const shots = [];
async function capture(page, name, source, widths = WIDTHS, fullPage = false) {
  const original = page.viewportSize();
  for (const [width, height] of widths) {
    await page.setViewportSize({ width, height });
    if ((name === 'lab' || name === 'keyboard-lab') && width <= 390) await page.locator('#coach-heading').evaluate(el => el.scrollIntoView({ block: 'start' }));
    if (source === 'stage' && name.startsWith('why-')) {
      // ResizeObserver runs on the browser's rendering clock. Only advance the paused
      // animation clock once the panel has delivered its size at this viewport.
      await page.locator('.why-panel').evaluate(panel => new Promise(resolve => {
        const observer = new ResizeObserver(() => { observer.disconnect(); resolve(); });
        observer.observe(panel);
      }));
      await page.clock.runFor(32);
      const unobscured = await page.evaluate(() => {
        const bottom = document.querySelector('.why-panel').getBoundingClientRect().bottom;
        return getComputedStyle(document.querySelector('.typing-surface')).opacity === '0' ||
          document.querySelector('#prompt > span').getBoundingClientRect().top >= bottom;
      });
      assert.ok(unobscured, `${name} at ${width}: the explanation never leaves a partly covered passage visible`);
    } else await page.waitForTimeout(80);
    const layout = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth - window.innerWidth, text: document.querySelector('#app')?.innerText ?? '',
      // Check both the explanation and any recovery keys against the slot bounds.
      clipped: [...document.querySelectorAll('.slot .key-small, #exercise-warning')].filter(k => k.offsetParent !== null).filter(k => { const r = k.getBoundingClientRect(), box = k.closest('.slot').getBoundingClientRect(); return r.bottom > box.bottom + 1 || r.right > box.right + 1; }).map(k => k.textContent) }));
    if (source === 'stage' && width <= 390) {
      const controls = await page.evaluate(() => {
        const visible = selector => [...document.querySelectorAll(selector)].filter(el => el.checkVisibility({visibilityProperty: true}));
        const keys = visible('#rail ui-segmented-control-item, #manual-pair button');
        const small = [...keys, ...visible('#why button, #coach-why a, #restart, .nav-menu button')].filter(el => {
          const rect = el.getBoundingClientRect(); return rect.width < 44 || rect.height < 44;
        });
        const rail = document.querySelector('#rail').getBoundingClientRect();
        const outside = keys.filter(el => el.getBoundingClientRect().right > rail.right + 1);
        const panel = visible('.why-panel')[0];
        const restart = document.querySelector('#restart').getBoundingClientRect();
        const gap = panel ? restart.top - panel.getBoundingClientRect().bottom : null;
        const warning = visible('#exercise-warning')[0]?.firstChild;
        let textGap = null;
        if (restart.height && warning) {
          const range = document.createRange();
          range.selectNodeContents(warning);
          textGap = range.getBoundingClientRect().top - restart.bottom;
        }
        return { rows: new Set(keys.map(el => Math.round(el.getBoundingClientRect().top))).size,
          practiceRail: visible('#practice-kind').length > 0, small: small.map(el => el.textContent), gap, textGap, outside: outside.map(el => el.textContent) };
      });
      assert.deepEqual(controls.small, [], 'stage touch targets are at least 44px');
      assert.deepEqual(controls.outside, [], 'rail keys remain inside the content column');
      assert.ok(controls.gap === null || controls.gap >= 8, `${name} at ${width}: long explanations leave Restart clear (gap ${controls.gap}px)`);
      assert.ok(controls.textGap === null || controls.textGap >= 8, `${name} at ${width}: slot text clears Restart (${controls.textGap}px)`);
      if (width === 320 && controls.practiceRail) assert.equal(controls.rows, 2, 'the 320px practice rail occupies two rows');
    }
    const file = `${name}-${width}.png`;
    await page.screenshot({ path: path.join(SHOTS, file), fullPage: fullPage || PHASE === 'stage' });
    shots.push({ file, source, width });
    check(`layout ${name} @${width}: no horizontal overflow, clipped coach text or invalid copy`, source, layout.overflow <= 0 && !BAD.test(layout.text) && !layout.clipped.length, { overflow: layout.overflow, bad: layout.text.match(BAD)?.[0], clipped: layout.clipped });
  }
  await page.setViewportSize(original);
}

async function keyboardFlows() {
  const widths = [[1280, 900], [390, 844]];
  const resultLine = 'This run doesn’t count toward trends or Suggested, which need a physical QWERTY keyboard. TypeForge detects one as you type.';
  const suggestedLine = 'Suggested needs clean General typing first, so this block is General.';
  const labLine = 'Your last run didn’t count: these timings need a physical QWERTY keyboard, which TypeForge detects as you type.';
  for (const kind of ['mismatch', 'insertText']) {
    const w = await world(kind);
    const page = await w.open('/index.html');
    if (kind === 'mismatch') await capture(page, 'practice', 'keyboard', widths);
    // The old link explicitly requested QWERTY. Only this assessment's events decide.
    await page.goto(BASE + '/practice.html?duration=15&qwerty=1');
    const input = page.locator('#typing-input');
    await input.focus();
    if (kind === 'mismatch') await typeSentences(page, 1, () => 45);
    const letter = (await page.locator('#target-description').textContent()).replace('Passage to copy: ', '')[0];
    if (kind === 'mismatch') {
      // Substitute only the keydown seen by the app. The native key still inserts the letter.
      await input.evaluate(el => el.addEventListener('keydown', event => {
        event.stopImmediatePropagation();
        el.dispatchEvent(new KeyboardEvent('keydown', {
          key: event.key, code: event.key === 'q' ? 'KeyA' : 'KeyQ', bubbles: true, cancelable: true,
        }));
      }, {capture: true, once: true}));
      await page.keyboard.press(letter);
    } else {
      await page.keyboard.insertText(letter);
    }
    await page.locator('#layout-status').filter({hasText: 'Timing predictions need a physical QWERTY keyboard.'}).waitFor();
    check(kind + ' shows the timing message below the passage', 'keyboard', await page.locator('#layout-status').isVisible());
    const saved = await finishBlock(page, 15000);
    check(kind + ' saves the detected layout and flags every passage', 'keyboard',
      saved.settings.qwerty === false && saved.sentences.length === (kind === 'mismatch' ? 2 : 1) &&
      saved.sentences.every(s => s.qualityFlags.includes('unsupported-layout') && !s.eligible && !s.prediction && !Object.keys(s.pairs).length));
    check(kind + ' preserves the appropriate accuracy diagnostics', 'keyboard',
      kind === 'mismatch' ? saved.metrics.accuracy === 100 : saved.metrics.accuracy === null,
      {accuracy: saved.metrics.accuracy, flags: saved.qualityFlags});
    await page.goto(BASE + '/results.html?id=' + saved.id);
    await page.getByText(resultLine, {exact: true}).waitFor();
    check(kind + ' saved result explains keyboard eligibility and creates clean links', 'keyboard',
      !await page.locator('a[href*="qwerty="]').count());
    await page.locator('summary', {hasText: 'Predictions against this run'}).click();
    const predictionRow = page.locator('#prediction-comparison li').filter({hasText: 'Not recorded'});
    check(kind + ' result explains why timing predictions were not recorded', 'keyboard',
      await predictionRow.locator('span').last().innerText() === 'Timing predictions need a physical QWERTY keyboard.');
    if (kind === 'mismatch') await capture(page, 'keyboard-result', 'keyboard', widths);
    await page.goto(BASE + '/index.html?practice=recommended');
    const warning = page.locator('#exercise-warning');
    await warning.filter({hasText: suggestedLine}).waitFor();
    await page.locator('#why-trigger').click();
    check(kind + ' starts General and explains the missing keyboard evidence in why', 'keyboard',
      await warning.innerText() === suggestedLine && (await page.locator('#block-identity').textContent()).includes('General practice') &&
      (await page.locator('#coach-why').innerText()).includes('Suggested needs a physical QWERTY keyboard'));
    if (kind === 'mismatch') await capture(page, 'keyboard-suggested', 'keyboard', widths);
    await page.goto(BASE + '/lab.html');
    await page.getByText(labLine, {exact: true}).waitFor();
    check(kind + ' Lab explains the latest saved run', 'keyboard', await page.locator('#last-keyboard').innerText() === labLine);
    const readout = page.locator('#coach-readout');
    check(kind + ' Lab reports that fit and gaps have no evidence yet', 'keyboard',
      await readout.getByText('No pair checks yet · the check starts at 8 sentences.', {exact: true}).isVisible() &&
      await readout.getByText('No saved timings yet.', {exact: true}).isVisible());
    if (kind === 'mismatch') await capture(page, 'keyboard-lab', 'keyboard', widths);
    await verifyIsolation(w, page);
    await w.context.close();
  }
}

async function suggestedDoubleTab(page) {
  const input = page.locator('#typing-input');
  const stage = page.locator('#stage');
  const before = await stage.getAttribute('data-prompt-ids');
  await input.focus();
  // Hold reads on this fixture's saved timings until both native Tabs have arrived.
  await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('typeforge');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const store = db.transaction('currentResults', 'readwrite').objectStore('currentResults');
      let holding = true;
      const hold = () => { if (holding) store.get('hold-suggested-read').onsuccess = hold; };
      hold();
      db.close();
      const restart = document.querySelector('#restart');
      window.suggestedRestartClicks = 0;
      const countRestart = () => { window.suggestedRestartClicks++; };
      restart.addEventListener('click', countRestart);
      window.releaseSuggestedRead = () => {
        holding = false;
        restart.removeEventListener('click', countRestart);
      };
      Math.random = () => 0; // A different shuffle from the real phase's fixed initial order.
      resolve();
    };
  }));
  try {
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    const pending = await page.evaluate(() => {
      const passage = document.querySelector('#typing-input');
      const active = document.activeElement;
      return {
        disabled: passage.disabled,
        focusAllowed: [passage, document.body, document.querySelector('#stage')].includes(active),
        activeElement: active?.id || active?.tagName,
        restartClicks: window.suggestedRestartClicks,
        coverVisible: document.querySelector('#continue-typing').getClientRects().length > 0,
      };
    });
    check('Suggested double Tab restarts once and keeps focus on the passage, body or stage during the read', 'real',
      pending.disabled && pending.focusAllowed && pending.restartClicks === 1, pending);
  } finally {
    await page.evaluate(() => window.releaseSuggestedRead());
  }
  await page.locator('#block-identity').filter({hasText: /Suggested practice\s*·\s*th/}).waitFor();
  check('Suggested double Tab restores passage focus and loads new prompts', 'real',
    await input.evaluate(el => el === document.activeElement && !el.disabled) && await stage.getAttribute('data-prompt-ids') !== before);
  await capture(page, 'suggested-double-tab', 'real', [[1280, 900]]);
  const letter = (await page.locator('#target-description').textContent()).replace('Passage to copy: ', '')[0];
  await page.keyboard.press(letter);
  check('the first key starts the new Suggested run', 'real',
    await stage.getAttribute('data-state') === 'running' && await input.inputValue() === letter);
}

async function realFlows() {
  const w = await world('coach');
  await w.context.addInitScript(() => { Math.random = () => 0.999999; });
  const page = await w.open('/index.html?practice=recommended&duration=15');
  const goto = async (kind, seconds) => {
    await page.goto(BASE + `/index.html?practice=${kind}&duration=${seconds}`);
    await page.locator('#typing-input').waitFor();
  };
  const warning = page.locator('#exercise-warning');
  const label = page.locator('#block-identity');
  check('practice starts without a keyboard declaration control', 'real', await page.locator('#qwerty').count() === 0);
  await warning.filter({ hasText: 'Suggested needs clean General typing first' }).waitFor();
  check('empty Suggested starts an ordinary timed General block', 'real', /General practice/.test(await label.textContent()));
  await page.locator('#typing-input').focus();
  await capture(page, 'no-pair', 'real');

  // Native keyboard events at deterministic intervals. Slow th relative to each other pair at this speed.
  const table = JSON.parse(readFileSync(new URL('../../src/generated/coach-model.json', import.meta.url), 'utf8'));
  const speed = Math.log(12000 / 205);
  const interval = pair => {
    if (!/^[a-z]{2}$/.test(pair)) return 50;
    const p = (pair.charCodeAt(0) - 97) * 26 + pair.charCodeAt(1) - 97;
    const expected = table.a[p] + table.b[p] * (table.low - table.center) + speed - table.low;
    return Math.round(Math.exp(expected) * (pair === 'th' ? 2.8 : pair === 'he' || pair === 'or' ? 1.6 : 1));
  };
  await typeSentences(page, 4, interval);
  const general = await finishBlock(page, 15000);
  check('General fallback is saved unmarked and has genuine submitted evidence', 'real',
    general.mode === 'practice' && general.settings.qwerty && !general.practiceFocus && !general.manualDrill && !general.qualityFlags.length && general.sentences.filter(s => s.eligible).length === 4);
  await page.locator('#again').click();
  await label.filter({ hasText: /Suggested practice\s*·\s*th/ }).waitFor();
  check('Suggested issues th at the selected 15 seconds from General alone', 'real',
    (await label.textContent()).includes('15') && /Underlined: th[\s\S]*Your th takes/.test(await warning.textContent()));
  const suggestedIds = await page.locator('#stage').getAttribute('data-prompt-ids');
  check('issued Suggested starts on the v3 warm-up', 'real', suggestedIds.startsWith('warmup-v3-th-'));
  await capture(page, 'pair', 'real', WIDTHS, true);
  await page.getByRole('button', { name: 'why?', exact: true }).click();
  await page.locator('#coach-why').waitFor();
  check('Why explains the measured gap and extrapolated speed', 'real', /timings[\s\S]*32–150 WPM[\s\S]*extrapolated/i.test(await page.locator('#coach-why').textContent()));
  await capture(page, 'pair-why', 'real');
  await page.getByRole('button', { name: 'why?', exact: true }).click();
  await suggestedDoubleTab(page);
  await page.reload();
  await label.filter({ hasText: /Suggested practice\s*·\s*th/ }).waitFor();
  check('reload retains the selected duration, suggestion and saved reason', 'real', /15/.test(await label.textContent()) && /Your th takes/.test(await warning.textContent()));

  const lab = await w.open('/lab.html');
  const readout = lab.locator('.coach-readout');
  await readout.waitFor();
  const before = await readout.innerText();
  const expectedGaps = evaluateCoach(await loadCoachModel(), coachSentences(general)).gaps
    .filter(gap => gap.gap >= Math.log(1.1)).map(gap => gap.pair);
  const shownGaps = await readout.locator('dd').last().locator('strong').allTextContents();
  check('Lab reports extrapolation, fit denominators and gaps of at least 10%', 'real',
    /outside the training range/.test(before) && /80% ranges/.test(before) && /Largest pair gaps/.test(before)
    && expectedGaps.includes('th') && shownGaps.join(' ') === expectedGaps.join(' '), { expectedGaps, shownGaps });
  await capture(lab, 'lab', 'real');
  const oldSuggested = timedPractice(['007', '012', '058'], true);
  assert.equal(oldSuggested.sentences.filter(s => s.eligible && Object.keys(s.pairs).length).length, 2);
  await lab.evaluate(source => new Promise((resolve, reject) => {
    const open = indexedDB.open('typeforge');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('currentResults', 'readwrite');
      tx.objectStore('currentResults').add(source);
      tx.onabort = () => { db.close(); reject(tx.error); };
      tx.oncomplete = () => { db.close(); resolve(); };
    };
  }), oldSuggested);
  await lab.reload();
  await readout.waitFor();
  const afterTimeout = await readout.innerText();
  check('a saved PR #1 timeout leaves the Lab at three checked General sentences', 'real',
    /across 3 sentences\b/.test(before) && afterTimeout === before, { before, afterTimeout });
  await lab.close();
  await typeSentences(page, 1, () => 80);
  const suggested = await finishBlock(page, 15000);
  check('actual Suggested result has model source and selected duration', 'real', suggested.practiceFocus?.source === 'model' && suggested.practiceFocus.pair === 'th' && !suggested.manualDrill && suggested.settings.durationMs === 15000 && suggested.sentences[0].eligible);
  await goto('manual&pair=th', 15);
  await label.filter({ hasText: /Pair practice/ }).waitFor();
  check('manual Pair and Suggested use the same v3 warm-up and sentences with the same random input', 'real', (await page.locator('#stage').getAttribute('data-prompt-ids')) === suggestedIds);
  await typeSentences(page, 1, () => 80);
  const manual = await finishBlock(page, 15000);
  check('manual result retains its own source', 'real', manual.manualDrill?.source === 'manual' && !manual.practiceFocus && manual.sentences[0].eligible);
  await page.goto(BASE + '/lab.html');
  await page.locator('.coach-readout').waitFor();
  check('neither drill changes any evidence shown by the Lab', 'real', await page.locator('.coach-readout').innerText() === afterTimeout);
  await goto('manual&pair=ou', 30);
  await label.filter({hasText: /Pair practice/}).waitFor();
  await page.locator('#typing-input').focus();
  const warmup = (await page.locator('#target-description').textContent()).replace('Passage to copy: ', '');
  check('manual ou starts on 5–7 distinct target words', 'real',
    new Set(warmup.split(' ')).size === warmup.split(' ').length && /^[a-z]+(?: [a-z]+){4,6}$/.test(warmup)
    && warmup.split(' ').every(w => w.includes('ou')));
  await capture(page, 'pair-warmup', 'real', WIDTHS, true);
  await typeSentences(page, 1, () => 65);
  const dense = (await page.locator('#target-description').textContent()).replace('Passage to copy: ', '');
  check('Space advances from the warm-up to a dense ou sentence', 'real', (dense.match(/ou/g) ?? []).length >= 2);
  await capture(page, 'pair-sentence', 'real', WIDTHS, true);
  await goto('general', 120);
  await typeSentences(page, 16, (_pair, i) => i % 2 ? 225 : 12);
  await finishBlock(page, 120000);
  await goto('recommended', 60);
  await warning.filter({ hasText: 'Suggested is paused' }).waitFor();
  check('poor fit returns to General even with an earlier issued pair', 'real', /General practice/.test(await label.textContent()) && /60/.test(await label.textContent()));
  await capture(page, 'fit-failed', 'real');
  await page.reload();
  await warning.filter({ hasText: 'Suggested is paused' }).waitFor();
  check('reload reproduces the fit fallback', 'real', /General practice/.test(await label.textContent()));
  await verifyIsolation(w, page);
  await w.context.close();
}

// COACH_PHASE=typing-flow runs the committed MCP function (typing-flow.js) unchanged against this
// script's own preview server, as browser_run_code_unsafe would: it receives a page and makes its own contexts.
async function typingFlow() {
  const page = await (await browser.newContext()).newPage();
  const run = (0, eval)(readFileSync(new URL('./typing-flow.js', import.meta.url), 'utf8'));
  const report = await run(page, BASE, (p, name) => capture(p, name, 'typing-flow', [[1280, 900]]));
  writeFileSync(path.join(OUT, 'typing-flow.json'), JSON.stringify(report, null, 1));
  for (const result of report.results) check(`typing-flow: ${result.name}`, 'real', result.status === 'PASS', result.details);
  check('typing-flow: no page errors', 'real', report.errors.length === 0, report.errors);
}

try {
  const launched = await launchBrowser();
  browser = launched.browser;
  receipts.browser = { engine: launched.engine, executable: launched.executable, version: browser.version(), headless: true, launchedBy: 'playwright-core launch (temporary profile)' };
  if (PHASE === 'real') { await realFlows(); await keyboardFlows(); }
  else if (PHASE === 'typing-flow') await typingFlow();
  else {
    const { stageFlows } = await import('./practice-stage.mjs');
    await stageFlows({ world, capture, verifyIsolation, check, base: BASE, screens: SHOTS, widths: WIDTHS });
  }
} catch (error) {
  check(`execution (${PHASE})`, PHASE, false, { error: String(error?.stack ?? error).slice(0, 1500) });
} finally {
  await browser?.close().catch(() => {});
  if (!serverExited) { const exited = new Promise(resolve => server.once('exit', resolve)); server.kill(); await exited; }
  receipts.cleanup = { serverExited: true, portClosed: !(await portOpen()), finished: new Date().toISOString() };
  receipts.databases = [...databases];
  check(`helper cleanup: own server exited and port ${PORT} closed`, PHASE, receipts.cleanup.portClosed, receipts.cleanup);
  check('no page errors or console errors', PHASE, errors.length === 0, errors.slice(0, 20));
  const summary = { phase: PHASE, base: BASE, browser: receipts.browser?.version, total: checks.length, passed: checks.filter(c => c.pass).length, failed: checks.filter(c => !c.pass).map(c => c.id) };
  writeFileSync(path.join(OUT, `${PHASE}-flows.json`), JSON.stringify({ summary, checks, shots, errors, receipts }, null, 1));
  writeFileSync(path.join(OUT, `${PHASE}-helper-receipt.json`), JSON.stringify(receipts, null, 1));
  console.log(JSON.stringify(summary, null, 1));
  if (summary.failed.length) process.exitCode = 1;
}
