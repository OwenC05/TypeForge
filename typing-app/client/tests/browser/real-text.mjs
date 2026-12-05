// Run against the production build with BROWSER_PORT and PLAYWRIGHT_MODULE.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { preview } from 'vite';
import { installSyntheticDatabase, launchBrowser } from './browser-engine.mjs';
import { CUSTOM_TEXT_KEY, selectRealPrompts, splitPassages } from '../../src/real-text.ts';

const port = Number(process.env.BROWSER_PORT ?? 5464);
const base = `http://127.0.0.1:${port}`;
const sizes = [[1440, 900], [390, 844], [320, 640]];
const directory = process.env.REAL_TEXT_SCREENS;
if (directory) mkdirSync(directory, {recursive: true});

test('General, assessment and custom text keep their settings, reading position and independent evidence', async () => {
  const server = await preview({ preview: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'error' });
  let browser;
  try {
    ({browser} = await launchBrowser());
    const context = await browser.newContext({viewport: {width: 1440, height: 900}, acceptDownloads: true});
    const database = 'typeforge-ui-synthetic-' + randomUUID();
    await context.addInitScript(installSyntheticDatabase, database);
    await context.addInitScript(() => { Math.random = () => 0.999999; });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.clock.install({time: new Date('2026-12-05T10:15:00Z')});
    await page.clock.pauseAt(new Date('2026-12-05T10:15:01Z'));
    page.setDefaultTimeout(7000);
    const toggle = page.locator('#real-text'), input = page.locator('#typing-input');
    const identity = page.locator('#block-identity');
    const why = page.getByRole('button', {name: 'why?', exact: true});
    const dialog = page.getByRole('dialog');
    const editor = dialog.getByRole('textbox', {name: 'Text to practise'});
    const whyEdit = page.locator('#edit-real-text');
    const ready = async () => { await page.locator('#stage[data-state="idle"]').waitFor(); };
    const prompt = async () => (await page.locator('#target-description').textContent()).replace('Passage to copy: ', '');
    const active = async () => page.evaluate(() => document.activeElement.id);
    const bookmark = async () => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null'), CUSTOM_TEXT_KEY);
    async function type(text) {
      for (const char of text) {
        await page.clock.runFor(18);
        await page.keyboard.press(char === ' ' ? 'Space' : /[A-Z]/.test(char) ? 'Shift+Key' + char : char);
      }
    }
    async function finish() {
      await page.clock.fastForward(125000);
      await page.locator('#save-state').filter({hasText:'Saved in this browser.'}).waitFor();
    }
    async function saved() {
      return page.evaluate(async () => {
        const db = await new Promise(resolve => { const r = indexedDB.open('typeforge'); r.onsuccess = () => resolve(r.result); });
        try {
          return await new Promise(resolve => { const r = db.transaction('currentResults').objectStore('currentResults').getAll(); r.onsuccess = () => resolve(r.result); });
        } finally { db.close(); }
      });
    }
    async function capture(name, target) {
      for (const [width, height] of sizes) {
        await page.setViewportSize({width, height});
        await page.clock.runFor(32);
        if (target) await target.scrollIntoViewIfNeeded();
        else await page.evaluate(() => window.scrollTo(0, 0));
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert.ok(overflow <= 1, name + ' overflows at ' + width + ' by ' + overflow);
        if (name.startsWith('rail-') && width <= 390) {
          const layout = await page.locator('#rail').evaluate(rail => {
            const bounds = rail.getBoundingClientRect();
            const caps = [...rail.querySelectorAll('ui-segmented-control-item, button')].filter(el => el.getClientRects().length).map(el => el.getBoundingClientRect());
            return {rows:new Set(caps.map(r => Math.round(r.top))).size, fits:caps.every(r => r.left >= bounds.left - 1 && r.right <= bounds.right + 1 && r.width >= 44 && r.height >= 44),
              overlaps:caps.some((a, i) => caps.slice(i+1).some(b => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom))};
          });
          assert.ok(layout.rows <= 2 && layout.fits && !layout.overlaps, name + ' at ' + width + ': ' + JSON.stringify(layout));
        }
        if (directory) await page.screenshot({path:path.join(directory, `${name}-${width}.png`), fullPage: !target});
      }
      await page.setViewportSize({width:1440, height:900});
    }
    async function choose(kind) {
      await page.locator('#practice-kind [value="' + kind + '"]').click();
      await ready();
      await page.waitForFunction(() => !document.querySelector('#typing-input').disabled);
    }
    async function labEvidence() {
      await page.goto(base + '/lab.html');
      const evidence = page.locator('.coach-readout');
      await evidence.waitFor();
      return evidence.innerText();
    }
    const emptyLab = await labEvidence();
    await page.goto(base + '/');
    await ready();
    await page.waitForFunction(() => globalThis.__synthetic?.opened.length > 0);
    assert.ok(await page.evaluate(name => globalThis.__synthetic.opened.every(db => db === name), database));
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    await capture('rail-off');
    await toggle.click();
    assert.match(await identity.textContent(), /General practice\u00a0· real\u00a0text\u00a0· 30\u00a0s/);
    await input.focus();
    await capture('rail-on');
    await page.reload();
    await ready();
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    await choose('manual');
    assert.equal(await toggle.getAttribute('aria-disabled'), 'true');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    assert.equal(await toggle.getAttribute('title'), 'Real text is for General practice and assessments.');
    assert.ok(await toggle.isDisabled());
    await input.focus();
    await capture('rail-disabled-pair');
    await choose('recommended');
    assert.ok(await toggle.isDisabled());
    await input.focus();
    await capture('rail-disabled-suggested');
    await choose('general');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    const real = await prompt();
    assert.ok(selectRealPrompts('practice').some(p => p.text === real));
    await input.focus();
    await type(real[0].toLowerCase());
    assert.equal(await toggle.isDisabled(), true);
    await page.keyboard.press('Tab');
    await ready();
    assert.equal(await input.inputValue(), '');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    const wrongQuote = real.indexOf("'");
    assert.ok(wrongQuote > 0);
    await type(real[0].toLowerCase() + real.slice(1, wrongQuote) + ';' + real.slice(wrongQuote + 1, wrongQuote + 3));
    assert.equal(await page.locator('#prompt .wrong').count(), 2);
    assert.equal(await page.locator('#prompt .first-mismatch').getAttribute('data-expected'), real[0]);
    await capture('real-capital-and-punctuation');
    await type(real.slice(wrongQuote + 3) + ' ');
    await type(await prompt() + ' ');
    await finish();
    assert.ok(await toggle.isEnabled());
    await capture('real-result');
    const first = (await saved())[0];
    assert.equal(first.settings.text, 'real');
    assert.equal(first.settings.qwerty, true);
    assert.ok(first.sentences.some(s => s.eligible && Object.keys(s.pairs).length));
    assert.equal(first.sentences.some(s => s.prediction), false);
    await page.getByRole('button', {name: 'Inspect keys and words'}).click();
    const keys = page.locator('#letter-inspector');
    await keys.locator('summary').filter({hasText:'All keys and counts'}).click();
    assert.equal(await keys.getByRole('rowheader', {name:"'",exact:true}).count(), 1);
    await capture('real-inspector-open');
    await capture('real-key-counts', keys.getByRole('rowheader', {name:"'",exact:true}));
    assert.equal(await page.locator('#result-pairs a').filter({hasText:'later'}).count(), 0);
    await page.locator('#again').click();
    await ready();
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    await why.click();
    await whyEdit.click();
    assert.equal(await active(), 'custom-input');
    assert.ok(await page.locator('#apply-custom').isDisabled());
    await capture('dialog-empty');
    await editor.fill('“Café” at 3:30 — by the café…\nUse desk 2.🙂');
    assert.match(await dialog.getByRole('status').innerText(), /2 curly quotes.*1 dash.*1 ellipsis.*2 accented letters/);
    assert.match(await dialog.getByRole('status').innerText(), /Removed 1 character/);
    await capture('dialog-normalisation');
    await page.evaluate(key => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function(name, value) {
        if (name !== key) return set.call(this, name, value);
        Storage.prototype.setItem = set;
        throw new DOMException('Synthetic quota', 'QuotaExceededError');
      };
    }, CUSTOM_TEXT_KEY);
    await page.locator('#apply-custom').click();
    assert.match(await dialog.getByRole('status').innerText(), /Browser storage is unavailable/);
    assert.match(await editor.inputValue(), /Café/);
    await capture('dialog-storage-unavailable');
    await editor.fill('Friday notes. '.repeat(1550));
    assert.match(await dialog.getByRole('status').innerText(), /20,000 characters/);
    await capture('dialog-cap');
    await page.keyboard.press('Escape');
    assert.ok(!(await dialog.count()));
    assert.equal(await active(), 'edit-real-text');
    assert.equal(await bookmark(), null);
    await whyEdit.click();
    const story = 'Pack the blue bag for the morning train. Meet at platform 2 at 8:30. Lunch is at noon.';
    const parts = splitPassages(story);
    assert.equal(parts.length, 2);
    await editor.fill(story);
    await page.locator('#apply-custom').click();
    assert.equal(await active(), 'edit-real-text');
    assert.equal(await whyEdit.textContent(), 'edit your text…');
    await capture('your-text-why');
    await why.click();
    await input.focus();
    assert.equal(await toggle.textContent(), 'your text');
    assert.equal(await prompt(), parts[0]);
    await capture('your-text-block');
    await type(parts[0] + ' ');
    assert.equal(await prompt(), parts[1]);
    await page.keyboard.press('Tab');
    assert.equal(await prompt(), parts[0]);
    assert.equal((await bookmark()).position, 0);
    await type(parts[0] + ' ' + parts[1].slice(0, 4));
    await finish();
    assert.equal((await bookmark()).position, 1);
    assert.match(await page.locator('.result-label').textContent(), /^Your text\u00a0· 30\ss/);
    await capture('your-text-result');
    await page.locator('#again').click();
    assert.equal(await prompt(), parts[1]);
    await type(parts[1] + ' ');
    assert.equal(await prompt(), parts[0]);
    assert.match(await identity.textContent(), /repeated\spassage/);
    await capture('your-text-repeated');
    await page.keyboard.press('Tab');
    await page.reload();
    await ready();
    assert.equal(await prompt(), parts[1]);
    await why.click();
    await whyEdit.click();
    assert.equal(await editor.inputValue(), story);
    assert.ok(await page.locator('#remove-custom').isVisible());
    await capture('dialog-edit-saved');
    await dialog.getByRole('button', {name:'cancel', exact:true}).click();
    await page.locator('#use-bank').click();
    assert.equal(await toggle.textContent(), 'real text');
    assert.equal((await bookmark()).position, 1);
    // Switching text returns focus to the passage, which closes the why panel.
    if (!(await whyEdit.isVisible())) await why.click();
    await whyEdit.click();
    await page.locator('#remove-custom').click();
    assert.equal(await bookmark(), null);
    await page.goto(base + '/practice.html');
    await ready();
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    await toggle.click();
    assert.match(await identity.textContent(), /Assessment\u00a0· real\u00a0text\u00a0· 60\u00a0s/);
    await input.focus();
    await capture('assessment-real');
    await why.click();
    assert.ok(await page.getByText("Predictions aren't made for real text.",{exact:true}).isVisible());
    await capture('assessment-why');
    await why.click();
    await input.focus();
    const origin = [await prompt()];
    await type(origin[0] + ' ');
    origin.push(await prompt());
    await type(origin[1].slice(0, 4));
    await finish();
    assert.match(await page.locator('.result-label').textContent(), /Assessment\u00a0· real text\u00a0· 60\ss/);
    await capture('assessment-result');
    const link = page.locator('#retest-next');
    assert.equal((await link.textContent()).trim(), 'fresh retest');
    await link.click();
    await ready();
    const excluded = (await saved()).find(r => r.mode === 'assessment').sentences.map(s => s.promptId);
    const plan = (await page.locator('#stage').getAttribute('data-prompt-ids')).split(' ');
    assert.ok(excluded.length === 2 && excluded.every(id => !plan.includes(id)) && plan.length === 298);
    await toggle.click();
    await page.reload();
    await ready();
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    await toggle.click();
    await why.click();
    await whyEdit.click();
    await editor.fill('Read page 6. Meet at 4:30.');
    await page.locator('#apply-custom').click();
    await why.click();
    await input.focus();
    assert.equal(await prompt(), 'Read page 6. Meet at 4:30.');
    await capture('assessment-your-text');
    await type(await prompt() + ' ');
    await finish();
    assert.match(await page.locator('.result-label').textContent(), /^Your text\u00a0· 60\ss/);
    assert.equal((await page.locator('#retest-next').textContent()).trim(), 'new assessment');
    await capture('your-text-repeated-result');
    await page.goto(base + '/?practice=recommended');
    await ready();
    await page.locator('#coach-why').filter({hasText:'None are saved yet.'}).waitFor({state:'attached'});
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    assert.ok(await toggle.isDisabled());
    await page.goto(base + '/?practice=word&word=the');
    await ready();
    assert.ok(await toggle.isDisabled());
    await capture('rail-disabled-word');
    await choose('manual');
    await capture('rail-word-to-pair');
    await page.goto(base + '/progress.html');
    const table = page.getByRole('table', {name:'Your locally saved typing sessions, newest first'});
    await table.waitFor();
    for (const label of ['General practice · real text','General practice · your text','Assessment · real text','Assessment · your text'])
      assert.equal(await table.getByRole('cell', {name:label,exact:true}).count(), 1);
    assert.match(await page.locator('#practice-trend').innerText(), /start this chart/);
    assert.match(await page.locator('#trend-summary').innerText(), /start this trend/);
    assert.equal(await page.locator('#pattern-history table tbody tr').count(), 0);
    await capture('progress-sessions');
    const mode = table.getByRole('cell', {name:'General practice · your text',exact:true});
    await capture('progress-mode-column', mode);
    const customAssessment = (await saved()).find(r => r.mode === 'assessment' && r.settings.text === 'custom');
    await page.goto(base + '/results.html?id=' + customAssessment.id);
    assert.equal(await page.getByRole('heading', {level:1}).innerText(), 'Assessment\u00a0· your text');
    assert.ok(await page.getByText("Predictions aren't made for real text.",{exact:true}).isVisible());
    await capture('saved-assessment-your-text');
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#export-result').click()]);
    let exported = '';
    for await (const chunk of await download.createReadStream()) exported += chunk;
    assert.equal(JSON.parse(exported).settings.text, 'custom');
    assert.equal(await labEvidence(), emptyLab);
    assert.deepEqual(errors, []);
    await context.close();
  } finally { await browser?.close(); await server.close(); }
});
