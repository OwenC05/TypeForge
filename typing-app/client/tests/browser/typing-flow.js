// Playwright MCP browser_run_code_unsafe function; see README.md in this directory.
async (page, base = 'http://127.0.0.1:5324', screenshot = async () => {}) => {
  const browser = page.context().browser();
  // Storage isolation: before any app code, indexedDB.open('typeforge') is redirected to a UUID synthetic name;
  // other names and deleteDatabase are refused. Saved sources live in C's `currentResults` store.
  const synthetic = name => {
    const target = globalThis.indexedDB;
    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: new Proxy(target, { get(t, property) {
      if (property === 'open') return (requested, version) => {
        if (requested !== 'typeforge') throw new Error(`synthetic fixture refused database ${requested}`);
        return version === undefined ? t.open(name) : t.open(name, version);
      };
      if (property === 'deleteDatabase') return () => { throw new Error('synthetic fixture refuses deleteDatabase'); };
      const value = Reflect.get(t, property, t); return typeof value === 'function' ? value.bind(t) : value; } }) });
    Object.defineProperty(globalThis, '__synthetic', { value: name });
  };

  const results = [], errors = [];
  const check = (name, ok, details) => {
    results.push({name, status: ok ? 'PASS' : 'FAIL', ...(details === undefined ? {} : {details})});
    if (!ok) throw new Error(name);
  };
  // SDK settings expose their state as element properties, not native form values.
  const value = (p, selector) => p.locator(selector).evaluate(e => String(e.value));
  const savedInPlace = p => p.waitForFunction(() => document.querySelector('#save-state')?.textContent?.startsWith('Saved in this browser'), null, {polling: 100});
  const target = p => p.locator('#target-description').innerText().then(text => text.replace('Passage to copy: ', ''));
  const saved = p => p.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('typeforge');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains('currentResults')) { db.close(); resolve([]); return; }
      const request = db.transaction('currentResults').objectStore('currentResults').getAll();
      request.onsuccess = () => { db.close(); resolve(request.result); };
      request.onerror = () => { db.close(); reject(request.error); };
    };
  }));
  async function run(name, path, test, {viewport, initScript} = {}) {
    // Every case gets a fresh database without touching the runner's real context.
    const context = await browser.newContext({viewport});
    const database = `typeforge-ui-synthetic-${crypto.randomUUID()}`;
    await context.addInitScript(synthetic, database);
    if (initScript) await context.addInitScript(initScript);
    const p = await context.newPage();
    p.setDefaultTimeout(10000);
    p.on('pageerror', error => errors.push({case: name, message: error.message}));
    try {
      await p.clock.install();
      await p.clock.pauseAt(new Date(Date.now() + 1000)); // a lead: the page clock started at install and may already be past Node's now
      await p.goto(base + path);
      const input = p.locator('#typing-input');
      await input.waitFor();
      if (await p.evaluate(() => globalThis.__synthetic) !== database) throw new Error('synthetic database interception missing');
      await test(p, input);
    } catch (error) {
      results.push({name: `${name}: execution`, status: 'FAIL', details: String(error)});
    } finally { await context.close(); }
  }
  await run('passage Tab shortcut', '/?practice=general&duration=30', async (p, input) => {
    const stage = p.locator('#stage');
    const ids = () => stage.getAttribute('data-prompt-ids');
    const focused = () => input.evaluate(el => el === document.activeElement);
    const chromium = browser.browserType().name() === 'chromium';
    const initial = await ids();
    check('idle passage has native focus and the Tab restart hint', await focused()
      && (await p.locator('.foot-hints .wide-only').last().innerText()).trim() === '· tab restart');
    if (chromium) await screenshot(p, 'idle-tab-hint');
    await p.keyboard.press('Tab');
    const second = await ids();
    check('idle Tab loads fresh prompts and keeps the empty passage focused',
      second !== initial && await focused() && await input.inputValue() === '' && await stage.getAttribute('data-state') === 'idle');
    check('idle Tab saves nothing', (await saved(p)).length === 0);

    await p.keyboard.type((await target(p)).slice(0, 5));
    await p.clock.fastForward(2100);
    check('typing starts the countdown before Tab', await stage.getAttribute('data-state') === 'running'
      && Number(await p.locator('#remaining').innerText()) < 30);
    if (chromium) await screenshot(p, 'running-before-tab');
    await p.keyboard.press('Tab');
    const third = await ids();
    check('running Tab loads fresh prompts, clears the response and resets the countdown',
      third !== second && await input.inputValue() === '' && await stage.getAttribute('data-state') === 'idle'
      && await p.locator('#remaining').innerText() === '30');
    check('running Tab keeps native focus and clears the notice slot', await focused()
      && await stage.getAttribute('data-focus') === 'in' && await p.locator('#slot').innerText() === '');
    await screenshot(p, 'fresh-after-tab');
    check('the abandoned run was never saved', (await saved(p)).length === 0);
    const letter = (await target(p))[0];
    await p.keyboard.press(letter);
    check('the first key starts the replacement passage', await input.inputValue() === letter
      && await stage.getAttribute('data-state') === 'running');

    await p.keyboard.press('Shift+Tab');
    check('Shift+Tab leaves the running passage and flags the interruption',
      !await focused() && (await p.locator('#exercise-warning').innerText()).includes('Focus left the typing field') && await ids() === third);
    await input.focus();
    await p.keyboard.press('Escape');
    await p.keyboard.press('Tab');
    check('Escape then Tab reaches Restart without changing prompts',
      await p.locator('#restart').evaluate(el => el === document.activeElement) && await ids() === third);
  }, {viewport:{width:1280, height:900}});
  await run('native correction capture and saved export', '/?practice=general&duration=15', async (p, input) => {
    const words = (await target(p)).split(' ');
    const index = words.findIndex(word => word.length > 1 && word[0] !== word[1]);
    if (index < 0) throw new Error('Expected a word with two distinct opening letters');
    const word = words[index];
    await input.focus();
    const press = async key => { await p.keyboard.press(key); await p.clock.runFor(15); };
    for (const earlier of words.slice(0, index)) {
      for (const char of earlier) await press(char);
      await press('Space');
    }
    await press(word[1]); await press(word[0]);
    await press('Backspace'); await press('Backspace');
    for (const char of word) await press(char);
    await p.clock.fastForward(15000);
    await savedInPlace(p);
    const [source] = await saved(p);
    const row = source.sentences[0].typingEvidence.words.find(w => w.index === index);
    check('native reversal and two Backspaces survive IndexedDB', row.firstPass === 'missed' &&
      row.outcome === 'correct' && row.edited && row.swaps.length === 1 && row.swaps[0] === 0 &&
      row.removedCharacters === 2 && row.repairCount === 1 && row.timedRepairs === 1 && row.recoveryMs === 45);
    // A table row read as its header and cells: words are the first table, pairs the second.
    async function readRow(host, subject, table = 0) {
      const row = host.locator('table').nth(table).locator('tbody tr').filter({has: p.locator('th', {hasText: new RegExp(`^${subject}$`)})}).first();
      return row.evaluate(tr => [...tr.cells].map(cell => cell.textContent.trim()));
    }
    await p.getByRole('button', {name: 'Inspect keys and words'}).click();
    const patterns = p.locator('#result-patterns');
    const wordDetails = await readRow(patterns, word);
    check('the live word reports the witnessed repair and timed recovery',
      JSON.stringify(wordDetails) === JSON.stringify([word, '0/1', '1', '0', '45 ms']), wordDetails);
    const pairRow = await readRow(patterns, word.slice(0, 2), 1);
    check('the live pair counts the observed reversal', pairRow[2] === '1' && pairRow[3].split(', ').includes(word), pairRow);
    check('the findings name the reversal first',
      (await p.locator('#key-observation li').first().innerText()).includes(`typed “${word[1]}${word[0]}” instead`));
    await p.locator('#full-result').click();
    check('the saved result shows the same word outcome and recovery cost',
      JSON.stringify(await readRow(patterns, word)) === JSON.stringify(wordDetails));
    const [download] = await Promise.all([p.waitForEvent('download'), p.locator('#export-result').click()]);
    let json = '';
    for await (const chunk of await download.createReadStream()) json += chunk;
    const reopened = JSON.parse(json);
    check('reopened result exports the original evidence', reopened.id === source.id &&
      JSON.stringify(reopened.sentences[0].typingEvidence) === JSON.stringify(source.sentences[0].typingEvidence));
    await p.getByRole('link', {name: /^progress$/i}).click();
    const history = p.locator('#pattern-history');
    await history.getByText(/latest 1 session of General practice and assessments/).waitFor();
    check('Progress attributes the same word evidence to one ordinary session',
      JSON.stringify(await readRow(history, word)) === JSON.stringify([word, '1/1', ...wordDetails.slice(1)]));
  });
  await run('native safety stop', '/practice.html?duration=120', async (p, input) => {
    await input.focus();
    // Native key/beforeinput/input sequences, never a bulk value assignment.
    // This deliberately performs 600 native edits/renders, unlike short control actions.
    await input.pressSequentially('x'.repeat(600), {timeout: 120000});
    check('600 native characters remain accepted', (await input.inputValue()).length === 600);
    check('600 characters do not stop prematurely', !await input.evaluate(e => e.readOnly));
    // A native blur flags the run; later paints must retain the partial-only warning.
    await input.press('Shift+Tab');
    await input.focus();
    await input.press('x');
    check('601st native character safely stops without overwriting',
      (await input.inputValue()) === 'x'.repeat(600) && await input.evaluate(e => e.readOnly));
    check('safety stop does not save progress', (await saved(p)).length === 0);
    await input.press('Shift+Tab');
    check('stopped textarea allows Shift+Tab navigation', !await input.evaluate(e => e === document.activeElement));
    await input.focus();
    await input.press('Tab');
    check('stopped textarea Tab reaches Restart', await p.locator('#restart').evaluate(e => e === document.activeElement));
    await p.keyboard.press('Tab');
    check('keyboard reaches diagnostic Export', await p.locator('#export-stopped').evaluate(e => e === document.activeElement));
    check('flagged stopped warning stays partial-only after keyboard navigation',
      (await p.locator('#exercise-warning').innerText()).includes('will not be saved')
      && !(await p.locator('#exercise-warning').innerText()).includes('It will be saved'));
    const download = p.waitForEvent('download');
    await p.keyboard.press('Enter');
    check('keyboard Export downloads diagnostic', (await download).suggestedFilename().startsWith('typeforge-stopped-'));
    await p.keyboard.press('Shift+Tab');
    check('Shift+Tab from Export reaches Restart', await p.locator('#restart').evaluate(e => e === document.activeElement));
    await p.keyboard.press('Enter');
    await p.waitForFunction(() => !document.querySelector('#typing-input').readOnly && !document.querySelector('#typing-input').disabled);
    check('keyboard restart clears response and returns native focus',
      await input.inputValue() === '' && await input.evaluate(e => e === document.activeElement));
  });
  await run('native editing and rolling passage', '/practice.html', async (p, input) => {
    await input.focus();
    const prompt = await target(p);
    if (prompt[1] !== ' ') {
      // Space over a letter keeps the space (a textarea wrap point) and still shows the letter.
      await input.press(prompt[0]);
      await input.press('Space');
      const ghost = await p.locator('#prompt .typed-space').evaluate(e => ({ letter: e.dataset.letter, text: e.textContent,
        content: getComputedStyle(e, '::before').content, wrong: e.classList.contains('wrong') }));
      check('Space typed over a letter still shows that letter', ghost.letter === prompt[1] && ghost.text === ' '
        && ghost.content === JSON.stringify(prompt[1]) && ghost.wrong, ghost);
      await input.press('Backspace');
      await input.press('Backspace');
    }
    const wrong = prompt[0] === 'x' ? 'z' : 'x';
    await input.press(wrong);
    check('mistake exposes expected character correction',
      (await p.locator('#typing-help').innerText()).includes(`expected ${JSON.stringify(prompt[0])}`));
    await input.press('Home');
    await input.press('Shift+ArrowRight');
    check('native selection is retained and mirrored', await input.evaluate(e => e.selectionStart === 0 && e.selectionEnd === 1)
      && await p.locator('#prompt .selected').count() === 1);
    await input.press(prompt[0]);
    check('selection replacement corrects response', await input.inputValue() === prompt[0]);
    check('corrected character clears correction hint', !(await p.locator('#typing-help').innerText()).includes('Correction at'));
    await input.press('End');
    await input.pressSequentially(prompt.slice(1));
    await input.press('Enter');
    check('Enter neither adds text nor advances', await input.inputValue() === prompt && await target(p) === prompt);
    await input.press('Space');
    check('terminal Space rolls previous/current without Enter', await input.inputValue() === ''
      && await p.locator('#previous-prompt').innerText() === prompt && await target(p) !== prompt);
    check('rolling passage keeps native focus', await input.evaluate(e => e === document.activeElement));
  });
  if (browser.browserType().name() === 'chromium') {
    // Seed the General shuffle before the app loads. This passage wraps before its final word.
    const seedGeneral = () => {
      let state = 1611;
      Math.random = () => {
        state = state * 16807 % 2147483647;
        return state / 2147483647;
      };
    };
    for (const viewport of [{width: 390, height: 844}, {width: 320, height: 640}]) {
      const name = 'active passage keeps whole words at narrow widths';
      await run(name, '/?practice=general', async (p, input) => {
        const passage = await target(p);
        const layout = () => p.locator('#prompt').evaluate(prompt => {
          const input = document.querySelector('#typing-input');
          const spans = [...prompt.querySelectorAll(':scope > span')];
          const rowWidth = prompt.getBoundingClientRect().width;
          // The final zero-width span holds the caret at the end of the passage.
          const contentSpans = spans.slice(0, -1);
          const text = contentSpans.map(span => span.textContent).join('');
          const glyphs = contentSpans.map((span, index) => {
            const rect = span.getBoundingClientRect();
            const x = rect.left + 1, y = rect.top + rect.height / 2;
            const hit = document.caretPositionFromPoint(x, y);
            return {index, top: rect.top, width: rect.width, x, y, hit: hit?.offsetNode === input ? hit.offset : null};
          });
          const words = [...text.matchAll(/\S+/g)].map(({0: word, index}) => {
            const letters = glyphs.slice(index, index + word.length);
            const width = letters.reduce((sum, glyph) => sum + glyph.width, 0);
            const split = width <= rowWidth && letters.some(g => g.top !== letters[0].top);
            return {word, index, top: letters[0].top, split};
          });
          return {text, glyphs, words, cursor: spans.findIndex(s => s.classList.contains('cursor')), selectionEnd: input.selectionEnd};
        });
        const ready = await layout();
        const label = name + ' @' + viewport.width;
        check(label + ' in ready state', ready.text === passage && ready.words.every(w => !w.split), ready.words);
        const wrapped = ready.words.find(w => w.top > ready.words[0].top);
        check(label + ' has a wrapped word followed by a space', wrapped && passage[wrapped.index + wrapped.word.length] === ' ', passage);
        const prefix = passage.slice(0, wrapped.index + 1);
        await input.pressSequentially(prefix);
        const partial = await layout();
        check(label + ' while typing', partial.text === passage && partial.words.every(w => !w.split), partial.words);
        check(label + ' mirrors the native caret', partial.cursor === prefix.length && partial.cursor === partial.selectionEnd);
        const before = partial.glyphs.filter(g => g.top < partial.glyphs[wrapped.index].top);
        check(label + ' hit-tests every earlier glyph', before.length === wrapped.index && before.every(g => g.hit === g.index),
          before.filter(g => g.hit !== g.index));
        const firstRow = before.filter(g => g.top === before[0].top);
        const clicked = firstRow[Math.floor(firstRow.length / 2)];
        await p.mouse.click(clicked.x, clicked.y);
        check(label + ' places a real click on row one', await input.evaluate((e, index) =>
          e.selectionStart === index && e.selectionEnd === index, clicked.index));
        await input.press('Control+End');
        const end = wrapped.index + wrapped.word.length + 1;
        await input.pressSequentially(passage.slice(prefix.length, end));
        const typed = (await layout()).glyphs.slice(0, end);
        check(label + ' hit-tests every typed glyph after the space', await input.inputValue() === passage.slice(0, end)
          && typed.every(g => g.hit === g.index), typed.filter(g => g.hit !== g.index));
      }, {viewport, initScript: seedGeneral});
    }
  }
  for (const seconds of [15, 30, 60, 120]) {
    await run(`duration ${seconds}`, `/practice.html?duration=${seconds}`, async (p, input) => {
      check(`${seconds}s URL selects duration`, await value(p, '#duration') === String(seconds));
      check(`${seconds}s timer starts idle`, await p.locator('#remaining').innerText() === String(seconds));
      await input.press('a');
      // Settings stay focusable but refuse changes while a block runs (no disabled-state focus loss).
      const refused = await p.locator('#duration').evaluate((e, next) => { e.api.setValue(next); return String(e.value); }, seconds === 15 ? '30' : '15');
      check(`${seconds}s refuses duration changes after native input`, refused === String(seconds)
        && (await p.locator('#settings-status').innerText()).includes('refused'));
      if (seconds !== 15) return;
      await p.clock.fastForward(15000);
      await savedInPlace(p);
      check('15s result renders in place without navigation', new URL(p.url()).pathname.endsWith('/practice.html'));
      const rows = await saved(p);
      check('accelerated 15s deadline saves exactly one result', rows.length === 1);
      check('saved result retains 15s duration and frozen elapsed', rows[0].settings.durationMs === 15000 && rows[0].metrics.elapsedMs === 15000);
      await p.clock.fastForward(30000);
      check('later accelerated ticks do not duplicate save', (await saved(p)).length === 1);
    });
  }
  await run('transient storage failure', '/practice.html?duration=15', async (p, input) => {
    // As in the app, the load-time status check creates the database before any save; the fault starts after it.
    await p.clock.runFor(100);
    await p.waitForFunction(async () => (await indexedDB.databases()).some(d => d.name === globalThis.__synthetic), null, {polling: 50});
    await p.evaluate(() => {
      window.__originalAdd = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function () { throw new DOMException('Test quota failure', 'QuotaExceededError'); };
    });
    try {
      await input.press('a');
      await p.clock.fastForward(15000);
      await p.locator('#retry-save').waitFor();
      check('transient failed save retains readable result', await p.locator('#completion').isVisible()
        && (await p.locator('#save-state').innerText()).includes('could not be saved'));
      check('transient failed save offers retry', await p.locator('#retry-save').isVisible());
      const download = p.waitForEvent('download');
      await p.locator('#export-current').click();
      check('unsaved result remains exportable', (await download).suggestedFilename().endsWith('.json'));
    } finally {
      await p.evaluate(() => { IDBObjectStore.prototype.add = window.__originalAdd; delete window.__originalAdd; });
    }
    await p.locator('#retry-save').click();
    await savedInPlace(p);
    check('retry after storage recovery saves exactly once', (await saved(p)).length === 1);
  });
  await run('direct practice at /', '/', async (p, input) => {
    check('/ is ready practice with 30 s default and native focus', await p.locator('#remaining').innerText() === '30'
      && await value(p, '#duration') === '30' && await input.evaluate(e => e === document.activeElement));
    check('/ shows no landing gate', await p.locator('#stage').isVisible() && await p.locator('.hero, .page-intro, .page-heading').count() === 0 && new URL(p.url()).search === '');
    await input.press('a');
    check('first accepted key starts the block', await p.locator('#stage').evaluate(e => e.dataset.state) === 'running');
    await p.clock.fastForward(30000);
    await savedInPlace(p);
    check('practice result is in place with Again focused', await p.locator('#again').evaluate(e => e === document.activeElement));
    const rows = await saved(p);
    check('practice block saved once as practice', rows.length === 1 && rows[0].mode === 'practice' && rows[0].settings.durationMs === 30000);
    await p.keyboard.press('Enter');
    await p.waitForFunction(() => document.querySelector('#stage').dataset.state === 'idle' && !document.querySelector('#typing-input').disabled);
    check('Enter on Again starts a fresh ready block with native focus', await input.evaluate(e => e === document.activeElement && e.value === ''));
  });
  await run('native Tab exit to an unsaved result', '/?duration=15', async (p, input) => {
    await p.evaluate(() => {
      IDBObjectStore.prototype.add = () => { throw new DOMException('Test quota failure', 'QuotaExceededError'); };
    });
    await input.press('a');
    await p.clock.fastForward(15000);
    await p.locator('#retry-save').waitFor();
    await p.locator('#again').click();
    const ids = await p.locator('#stage').getAttribute('data-prompt-ids');
    await p.keyboard.press('Escape');
    for (const action of ['retry', 'export', 'discard']) {
      await p.keyboard.press('Tab');
      check('Escape then native Tab reaches unsaved ' + action,
        await p.locator(`#carried [data-act="${action}"]`).evaluate(el => el === document.activeElement)
        && await p.locator('#stage').getAttribute('data-prompt-ids') === ids);
    }
  });
  await run('letter inspection before and after saving', '/?duration=15', async (p, input) => {
    const first = await target(p);
    for (const char of first + ' ') {
      await p.clock.fastForward(40);
      await input.press(char === ' ' ? 'Space' : char);
    }
    const expected = (await target(p))[0];
    await input.press(expected === 'z' ? 'x' : 'z');
    await input.press('Backspace');
    await input.press(expected);
    await p.evaluate(() => {
      window.__originalAdd = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = () => { throw new DOMException('Test quota failure', 'QuotaExceededError'); };
    });
    await p.clock.fastForward(15100);
    await p.locator('#retry-save').waitFor();
    const again = p.locator('#again');
    const toggle = p.getByRole('button', {name: 'Inspect keys and words'});
    const focused = el => el === document.activeElement;
    check('unsaved General result keeps Again focused and details collapsed',
      await again.evaluate(focused) && !await p.locator('#letter-inspector').isVisible());
    for (let i = 0; i < 4 && !await toggle.evaluate(focused); i++) await p.keyboard.press('Tab');
    check('Tab from Again reaches the letter inspector', await toggle.evaluate(focused));
    await p.keyboard.press('Enter');
    const observed = await p.locator('#key-observation').innerText();
    const count = [...first].filter(ch => ch === expected).length + 1;
    check('a single repaired miss stays in the key inspector',
      !/missed 1 of \d+ first tr/.test(observed) && (await p.locator('.letter-reading').innerText()).includes(`1 of ${count} first tr`), observed);
    await p.keyboard.press('Tab');
    const chosen = p.locator('.letter-cap input:checked');
    check('Tab enters the keyboard on the observed letter', await chosen.evaluate(focused) && await chosen.inputValue() === expected);
    await p.keyboard.press('ArrowRight');
    const nextKey = await chosen.inputValue();
    check('arrow keys inspect another letter with one group tab stop',
      nextKey !== expected && await chosen.evaluate(focused)
      && (await p.locator('.letter-reading h4').innerText()).toLowerCase() === (nextKey === ' ' ? 'space' : nextKey));
    await p.keyboard.press('Tab');
    const all = p.locator('.letter-list summary');
    check('Tab leaves the map for the equivalent list', await all.evaluate(focused));
    await p.keyboard.press('Enter');
    const table = p.locator('.letter-list table');
    const before = await table.innerText();
    const untyped = ((await p.locator('.letter-list').innerText()).match(/Not typed this run: (.*)\./)?.[1] ?? '').split(', ').filter(Boolean);
    check('typed keys list clean incoming time and sample size, untyped keys are named once, and Space is not timed',
      await table.locator('tbody tr').count() + untyped.length === 27 && /40 ms · \d+ interval/.test(before) && before.includes('Not timed'));
    check('320px result fits the viewport with the full list open',
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const pairPanel = p.locator('#result-pairs');
    // The pinned shuffle starts with “a bowl of warm oats …”. Its bo timing is in the disclosure.
    const pair = 'bo';
    check('bo is outside the five-row preview', first.startsWith('a bowl ')
      && await pairPanel.getByRole('rowheader', {name: pair, exact: true}).count() === 0);
    const pairCells = async () => {
      await pairPanel.locator('details > summary').click();
      return pairPanel.locator('tbody tr').filter({has: p.locator('th', {hasText: new RegExp(`^${pair}$`)})}).first()
        .evaluate(tr => [...tr.cells].slice(0, 3).map(cell => cell.textContent));
    };
    const pairTime = await pairCells();
    await pairPanel.getByText(/coach needs clean physical QWERTY/i).waitFor();
    check('a failed save keeps the actual pair timing and hides its saved-history link',
      pairTime[1] === '40 ms' && await pairPanel.getByRole('link', {name: /See later/}).count() === 0 &&
      (await p.locator('#result-patterns').innerText()).includes('right first time'), pairTime);
    await p.evaluate(() => { IDBObjectStore.prototype.add = window.__originalAdd; delete window.__originalAdd; });
    await p.locator('#retry-save').click();
    await savedInPlace(p);
    await pairPanel.getByText(/Fit check warming up/).waitFor();
    check('saving refreshes the coach and enables follow-up for the inspected pair',
      await pairPanel.getByRole('link', {name: `See later “${pair}” timings`}).isVisible());
    await p.locator('#full-result').click();
    check('reopened pair timing agrees with the in-memory observation',
      JSON.stringify(await pairCells()) === JSON.stringify(pairTime));
    await p.locator('.letter-list summary').click();
    check('saved letter counts, intervals, and observation match the unsaved view',
      await table.innerText() === before && await p.locator('#key-observation').innerText() === observed);
    check('320px reopened result fits the viewport', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.setViewportSize({width: 1280, height: 900});
    await p.locator('#result-keys').evaluate(panel => panel.scrollIntoView({block: 'start'}));
    await screenshot(p, 'saved-letter-inspector');
  }, {viewport: {width: 320, height: 640}, initScript: () => { Math.random = () => .034; }});
  await run('layout-neutral letter inspection', '/?duration=15', async (p, input) => {
    const expected = (await target(p))[0];
    await input.evaluate(el => el.addEventListener('keydown', original => {
      original.stopImmediatePropagation();
      el.dispatchEvent(new KeyboardEvent('keydown', { key: original.key, code: original.key === 'q' ? 'KeyA' : 'KeyQ', bubbles: true }));
    }, {capture: true, once: true}));
    await input.press(expected);
    await p.clock.fastForward(15100);
    await savedInPlace(p);
    await p.getByRole('button', {name: 'Inspect keys and words'}).click();
    const picker = p.getByRole('combobox', {name: 'Inspect a letter'});
    const reading = p.locator('.letter-reading');
    check('unsupported physical layout keeps observed letter counts and uses an alphabetical selector',
      await picker.inputValue() === expected && await p.locator('.letter-board').count() === 0
      && (await reading.innerText()).includes('0 of 1 first try') && !(await reading.innerText()).includes('Incoming time')
      && (await p.locator('#letter-inspector').textContent()).includes('Incoming time needs a physical QWERTY keyboard.'));
    await picker.selectOption(' ');
    check('an unattempted Space has no recorded attempts or incoming timing',
      (await reading.innerText()).includes('Not typed this run') && !(await reading.innerText()).includes('Incoming time'));
  });
  await run('untracked first attempts', '/?duration=15', async (p) => {
    await p.keyboard.insertText((await target(p))[0]);
    await p.clock.fastForward(15100);
    await savedInPlace(p);
    const text = await p.locator('#key-observation').innerText();
    check('untracked input has unavailable letter counts', text.includes('unavailable'));
    await p.getByRole('button', {name: 'Inspect keys and words'}).click();
    check('untracked input shows its coverage without a keyboard of false zeroes',
      (await p.locator('#letter-inspector').innerText()).includes('0 of 1 passage')
      && await p.locator('.letter-board, .letter-list').count() === 0);
    await p.locator('#full-result').click();
    check('reopening preserves the unavailable result', await p.locator('#key-observation').innerText() === text);
  });
  await run('legacy fallback explanations', '/TypingDrill.html?duration=bogus&practice=manual&pair=zz', async (p) => {
    check('legacy invalid duration visibly explains fallback',
      await value(p, '#duration') === '60' && (await p.locator('#exercise-warning').innerText()).includes('Unsupported duration'));
    check('legacy invalid manual pair visibly explains fallback',
      await value(p, '#practice-kind') === 'general' && (await p.locator('#focus-state').textContent()).includes('Unsupported manual pair'));
  });
  return {suite: 'committed-native-typing-flow', browser: browser.version(), base,
    assertions: results.filter(r => !r.name.endsWith(': execution')).length,
    passed: results.filter(r => r.status === 'PASS').length, failed: results.filter(r => r.status === 'FAIL').length,
    results, errors, limits: ['Accelerated Playwright clock; not wall-clock duration evidence',
      'One engine per run; physical AT, OS IME, devices and browser UI zoom remain unverified']};
}
