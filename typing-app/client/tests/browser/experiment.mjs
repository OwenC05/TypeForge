import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { createServer } from 'vite';
import { installSyntheticDatabase, launchBrowser } from './browser-engine.mjs';

// Real IndexedDB in isolated browser contexts. The dev endpoint serves no application UI.
const port = Number(process.env.BROWSER_PORT ?? 5481), base = 'http://127.0.0.1:' + port;
let browser, server;
before(async () => {
  server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port, strictPort: true },
    plugins: [{ name: 'experiment-test-origin', configureServer(s) {
      s.middlewares.use('/experiment-test', (_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><title>U8</title>'); });
    } }] });
  await server.listen();
  ({ browser } = await launchBrowser());
});
after(async () => { await browser?.close(); await server?.close(); });
async function context() {
  const ctx = await browser.newContext({ timezoneId: 'Europe/London' });
  await ctx.addInitScript(installSyntheticDatabase, 'typeforge-u8-' + randomUUID());
  await ctx.addInitScript(() => {
    const original = Crypto.prototype.getRandomValues;
    Crypto.prototype.getRandomValues = function(array) {
      if (array instanceof Uint8Array && array.length === 8) { array.set([1,35,69,103,137,171,205,239]); return array; }
      return original.call(this, array);
    };
  });
  return ctx;
}
async function attach(page) {
  await page.goto(base + '/experiment-test');
  await page.evaluate(async () => {
    const exp = await import('/src/experiment.ts');
    const fx = await import('/tests/fixtures/experiment.ts');
    const db = await import('/src/storage.ts');
    Object.assign(window, { exp, fx, db, api: exp.createExperiment(fx.fixtureBanks), coach: fx.fixtureCoach() });
  });
}
const entry = '2026-12-01T10:00:00.000Z';
async function start(page) { return page.evaluate(now => api.startRound(coach, { optIn: true, now }), entry); }
async function finishVisit(page, id, role, at, practised) {
  return page.evaluate(async ({ id, role, at, practised }) => {
    const planned = await api.planCheck(id, role, at);
    if (planned.kind !== 'ready') throw Error('Unexpected coverage failure.');
    let p = planned.progress;
    while (!p.done) {
      const row = fx.checkpoint(p.next, role === 'follow-up' && p.next.id.split('-')[1] === practised ? 4.5 : 5);
      p = await api.savePassage(id, role, row, at);
    }
    const saved = await api.recordCheck(id, role, at);
    return { ...saved, counts: p.counts };
  }, { id, role, at, practised });
}
for (const version of [1, 2, 3]) test('upgrade from actual IndexedDB version ' + version + ' retains every prior partition and index', async () => {
  const ctx = await context();
  try {
    const page = await ctx.newPage(); await attach(page);
    const inspected = await page.evaluate(async version => {
      const source = fx.timedResult({ id: 'prior', text: 'some prior evidence' }, '2026-11-30T10:00:00.000Z');
      await new Promise((resolve, reject) => {
        const req = indexedDB.open('typeforge', version);
        req.onupgradeneeded = () => {
          const conn = req.result;
          const legacy = conn.createObjectStore('results', { keyPath: 'id' });
          if (version >= 2) legacy.createIndex('completedAt-id', ['completedAt', 'id']);
          legacy.add(source);
          if (version === 3) {
            const current = conn.createObjectStore('currentResults', { keyPath: 'id' });
            current.createIndex('completedAt-id', ['completedAt', 'id']);
            current.add({ ...source, id: crypto.randomUUID() });
            conn.createObjectStore('coachMembership', { keyPath: 'resultId' }).add({ resultId: source.id });
            conn.createObjectStore('coachMetadata').put('kept', 'marker');
          }
        };
        req.onerror = () => reject(req.error); req.onsuccess = () => { req.result.close(); resolve(); };
      });
      const conn = await db.openDatabase(), stores = [...conn.objectStoreNames];
      const read = req => new Promise(resolve => { req.onsuccess = () => resolve(req.result); });
      const tx = conn.transaction(stores);
      const [legacyCount, currentCount, membership, metadata, rounds] = await Promise.all([
        read(tx.objectStore('results').index('completedAt-id').count()), read(tx.objectStore('currentResults').index('completedAt-id').count()),
        read(tx.objectStore('coachMembership').count()), read(tx.objectStore('coachMetadata').get('marker')),
        read(tx.objectStore('experiments').count()) ]);
      conn.close();
      return { version: conn.version, stores, legacyCount, currentCount, membership, metadata, rounds, valid: (await db.listSavedSources()).length };
    }, version);
    assert.deepEqual(inspected, { version: 4, stores: ['coachMembership', 'coachMetadata', 'currentResults', 'experiments', 'results'],
      legacyCount: 1, currentCount: Number(version === 3), membership: Number(version === 3), metadata: version === 3 ? 'kept' : undefined,
      rounds: 0, valid: version === 3 ? 2 : 1 });
  } finally { await ctx.close(); }
});

test('seeded opt-in through export, exact replay and deletion across reloads and concurrent tabs', async () => {
  const ctx = await context();
  try {
    const a = await ctx.newPage(), b = await ctx.newPage(); await Promise.all([attach(a), attach(b)]);
    assert.equal(await a.evaluate(now => api.experimentState(coach, now).then(s => s.kind), entry), 'ready-to-start');
    await assert.rejects(a.evaluate(now => api.startRound(coach, { optIn: false, now }), entry), /Opt in/);
    await b.evaluate(() => { window.changes = 0; db.subscribeStorageInvalidation(() => window.changes++); });
    const race = await Promise.allSettled([start(a), start(b)]);
    assert.equal(race.filter(r => r.status === 'fulfilled').length, 1); assert.match(String(race.find(r => r.status === 'rejected').reason), /already open/);
    const { roundId: id } = race.find(r => r.status === 'fulfilled').value;
    await b.waitForFunction(() => window.changes > 0);
    await assert.rejects(b.evaluate(id => api.revealAllocation(id), id), /baseline/);
    assert.deepEqual(await b.evaluate(now => api.suggestedExclusions(now), entry), ['he', 'st']);
    const blind = await b.evaluate(now => api.exportExperiment(now), entry);
    assert.equal(blind.rounds[0].seed, null); assert.equal(blind.rounds[0].allocation, null);
    assert.ok(!JSON.stringify(blind).includes('0123456789abcdef'));
    // Both spellings of the fixture's first form are already in ordinary typing history.
    await a.evaluate(async () => {
      for (const form of fx.fixtureForms('st')) {
        const prompt = { id: crypto.randomUUID(), text: form[0].text.toUpperCase() + '!' };
        const seen = fx.timedResult(prompt, '2026-11-30T11:00:00.000Z');
        seen.settings.text = 'real'; await db.saveResult(seen);
      }
    });
    const plan = await a.evaluate(({id, entry}) => api.planCheck(id, 'baseline', entry), {id, entry});
    assert.equal(plan.kind, 'ready'); assert.equal(plan.plan.passages.length, 5);
    assert.ok(!plan.plan.passages.some(p => p.id.includes('-st-') && p.id.endsWith('-one')));
    const first = plan.progress.next;
    const saveFirst = page => page.evaluate(({id, first, entry}) => api.savePassage(id, 'baseline', fx.checkpoint(first), entry), { id, first, entry });
    const concurrent = await Promise.all([saveFirst(a), saveFirst(b)]);
    assert.deepEqual(concurrent.map(v => v.typed), [1, 1]);
    await assert.rejects(b.evaluate(({id, first, entry}) => api.savePassage(id, 'baseline', fx.checkpoint(first, 3), entry),
      { id, first, entry }), /different evidence/);
    await attach(a);
    const resumed = await a.evaluate(({id, entry}) => api.planCheck(id, 'baseline', entry), {id, entry});
    assert.deepEqual(resumed.plan, plan.plan); assert.equal(resumed.progress.next.id, plan.plan.passages[1].id);
    const baseline = await finishVisit(a, id, 'baseline', entry);
    assert.deepEqual(baseline.counts, { he: 20, st: 20 });
    assert.equal((await a.evaluate(now => api.exportExperiment(now), entry)).rounds[0].seed, null);
    const reveal = await a.evaluate(({id, entry}) => api.revealAllocation(id, entry), {id, entry});
    assert.deepEqual(reveal, await b.evaluate(id => api.revealAllocation(id), id));
    const { result, beforeOtherTyping } = await a.evaluate(async ({id, reveal}) => {
      let last;
      const passage = fx.fixtureBanks.drillPassages(reveal.practised).find(p => p.text.includes(reveal.heldBack));
      if (!passage) throw Error('The fixture needs a Pair passage containing the held-back pair.');
      for (const day of [1, 2, 4, 5, 7]) for (const minute of day === 1 ? [1, 2, 3] : [1, 2]) {
        const at = new Date(Date.UTC(2026, 11, day, 12, minute)).toISOString();
        const result = fx.pairBlock(reveal.practised, at, passage);
        await api.recordPractice(id, result); await api.recordPractice(id, result); last = at;
      }
      const beforeOtherTyping = await api.exportExperiment('2026-12-07T13:00:00.000Z');
      const manual = fx.pairBlock(reveal.heldBack, '2026-12-04T18:00:00.000Z');
      const ordinary = fx.timedResult({ id: 'ordinary', text: 'st he st' }, '2026-12-05T18:00:00.000Z');
      await db.saveResult(manual); await db.saveResult(ordinary);
      return { result: await api.experimentState(coach, last), beforeOtherTyping };
    }, {id, reveal});
    const practising = beforeOtherTyping.rounds[0];
    assert.deepEqual(practising.exposures.timings, { he: 0, st: 0 });
    assert.equal(practising.exposures.incidentalHeldBackTimings, 11);
    assert.deepEqual(practising.deviations, ['extra-practice']);
    assert.equal(practising.practice.filter(b => b.extra).length, 1);
    assert.ok(practising.practice.every(b => b.heldBackTimings === 1));
    assert.equal(result.kind, 'follow-up-pending'); assert.equal(result.daysDone, 5); assert.equal(result.todayBlocks, 2);
    assert.equal(result.opensAt, '2026-12-08T12:02:00.000Z'); assert.equal(result.closesAt, '2026-12-10T12:02:00.000Z');
    await assert.rejects(b.evaluate(id => api.planCheck(id, 'follow-up', '2026-12-08T12:01:59.999Z'), id), /not due/);
    const post = await finishVisit(b, id, 'follow-up', result.opensAt, reveal.practised);
    assert.deepEqual(post.counts, { he: 20, st: 20 });
    const state = await a.evaluate(t => api.experimentState(coach, t), result.opensAt);
    assert.equal(state.kind, 'result'); assert.equal(state.outcome.verdict, 'helped'); assert.equal(state.outcome.d, -0.5);
    assert.equal(state.next.reason, 'pairs-used'); assert.equal(state.pooled.moreRounds, 5);
    const file = await b.evaluate(t => api.exportExperiment(t), result.opensAt);
    const json = JSON.stringify(file);
    assert.doesNotMatch(json, /\d{4}-\d{2}-\d{2}|promptText|response|tatoeba-\d+.*T\d{2}:/);
    const round = file.rounds[0];
    assert.equal(round.protocol, 'experiment-v1'); assert.equal(round.algorithm, 'splitmix64-v1');
    assert.equal(round.modelSha256, 'a'.repeat(64)); assert.equal(round.bankVersion, 'fixture-v1');
    assert.equal(round.seed, '0123456789abcdef'); assert.deepEqual(round.exposures.timings, { he: 1, st: 2 });
    assert.equal(round.exposures.incidentalHeldBackTimings, 11);
    assert.equal(state.outcome.exposures.incidentalHeldBackTimings, 11);
    assert.deepEqual(state.outcome.exposures.timings, round.exposures.timings);
    assert.equal(round.exposures.drills[reveal.heldBack], 1); assert.ok(round.deviations.includes('held-back-drill'));
    assert.equal(round.practice.length, 11); assert.equal(round.baseline.sentences[0].passageId, first.id);
    assert.deepEqual(await a.evaluate(file => exp.replayExperiment(JSON.parse(JSON.stringify(file))), file), file.outcomes);
    assert.deepEqual(file.outcomes.rounds[0], state.outcome);
    assert.deepEqual(await a.evaluate(t => api.suggestedExclusions(t), result.opensAt), []);
    const before = await a.evaluate(() => db.listResults()); assert.equal(before.filter(r => r.experiment?.role === 'practice').length, 11);
    assert.equal(before.filter(r => ['baseline','follow-up'].includes(r.experiment?.role)).length, 2);
    await a.evaluate(() => api.deleteExperiment()); await attach(b);
    const after = await b.evaluate(async () => ({ rows: await db.listResults(), file: await api.exportExperiment() }));
    assert.deepEqual(after.file.rounds, []); assert.equal(after.rows.length, before.length - 2);
    assert.ok(after.rows.every(r => !r.experiment));
    assert.equal(after.rows.filter(r => r.manualDrill?.pair === reveal.practised).length, 11);
    await assert.rejects(a.evaluate(id => api.revealAllocation(id), id), /unavailable/);
  } finally { await ctx.close(); }
});

test('Progress lists both checks in Sessions and keeps them out of ordinary and real-text speed', async () => {
  const ctx = await context();
  try {
    const page = await ctx.newPage(); await attach(page);
    await page.evaluate(async at => {
      const roundId = crypto.randomUUID();
      for (const role of ['baseline','follow-up']) {
        const check = fx.timedResult({id: role, text:'st th'}, at);
        check.mode = 'assessment'; check.experiment = {roundId, role};
        await db.saveResult(check);
      }
      const real = fx.timedResult({id:'real',text:'a separate series'},at);
      real.settings.text = 'real'; await db.saveResult(real);
    }, entry);
    await page.goto(base + '/progress.html'); await page.locator('#history-rows tr').first().waitFor();
    assert.equal(await page.locator('#history-rows tr').count(), 3);
    assert.match(await page.locator('#trend-summary').innerText(), /Complete an uninterrupted assessment/);
    assert.match(await page.locator('#real-trend').innerText(), /1 real-text General practice block/);
    assert.match(await page.locator('#practice-trend').innerText(), /Complete an uninterrupted General practice block/);
  } finally { await ctx.close(); }
});

test('a saved practice count survives source deletion and older blocks recover only from available evidence', async () => {
  const ctx = await context();
  try {
    const page = await ctx.newPage(); await attach(page);
    const { roundId: id } = await start(page);
    await finishVisit(page, id, 'baseline', entry);
    const result = await page.evaluate(async ({ id, entry }) => {
      const allocation = await api.revealAllocation(id, entry);
      const passage = fx.fixtureBanks.drillPassages(allocation.practised).find(p => p.text.includes(allocation.heldBack));
      const first = fx.pairBlock(allocation.practised, '2026-12-01T12:00:00.000Z', passage);
      const second = fx.pairBlock(allocation.practised, '2026-12-01T12:01:00.000Z', passage);
      await api.recordPractice(id, first); await api.recordPractice(id, second);
      const at = '2026-12-01T13:00:00.000Z';
      await api.cancelRound(id, at);
      // Use the block shape saved before incidental exposure was recorded.
      const conn = await db.openDatabase();
      try {
        await new Promise((resolve, reject) => {
          const tx = conn.transaction('experiments', 'readwrite'), table = tx.objectStore('experiments');
          const request = table.get(id);
          request.onsuccess = () => {
            const row = request.result;
            delete row.blocks.find(b => b.id === first.id).heldBackTimings;
            table.put(row);
          };
          tx.oncomplete = resolve; tx.onabort = () => reject(tx.error);
        });
      } finally { conn.close(); }
      await db.deleteResult(second.id);
      const recovered = await api.experimentState(coach, at);
      await db.deleteResult(first.id);
      const unknown = await api.exportExperiment(at);
      return { recovered: recovered.outcome.exposures.incidentalHeldBackTimings,
        blocks: unknown.rounds[0].practice.map(b => b.heldBackTimings),
        total: unknown.rounds[0].exposures.incidentalHeldBackTimings,
        replay: exp.replayExperiment(unknown).rounds[0].exposures.incidentalHeldBackTimings };
    }, { id, entry });
    assert.deepEqual(result, { recovered: 2, blocks: [null, 1], total: null, replay: null });
  } finally { await ctx.close(); }
});

test('cancelled plans release untouched pairs, consumed passages stay used, flagged and non-QWERTY baselines close blind', async () => {
  for (const failure of ['cancel', 'flag', 'layout']) {
    const ctx = await context();
    try {
      const page = await ctx.newPage(); await attach(page);
      const first = await start(page);
      await page.evaluate(async ({id, at}) => { await api.planCheck(id, 'baseline', at); await api.cancelRound(id, at); },
        { id: first.roundId, at: entry });
      const { roundId: id } = await start(page);
      const state = await page.evaluate(async ({id, at, failure}) => {
        const p = await api.planCheck(id, 'baseline', at), e = fx.checkpoint(p.progress.next);
        if (failure === 'flag') e.qualityFlags = ['interrupted'];
        if (failure === 'layout') { e.qwerty = false; e.sentence.eligible = false; e.sentence.pairs = {}; e.sentence.qualityFlags = ['unsupported-layout']; }
        await api.savePassage(id, 'baseline', e, at);
        if (failure === 'cancel') await api.cancelRound(id, at); else await api.recordCheck(id, 'baseline', at);
        return api.exportExperiment(at);
      }, {id, at: entry, failure});
      const r = state.rounds.find(r => r.id === id);
      assert.equal(r.allocation, null); assert.equal(r.seed, null);
      assert.equal(state.outcomes.rounds[state.rounds.indexOf(r)].verdict, 'incomplete');
      assert.equal(failure === 'cancel' ? r.cancellation.stage : r.deviations.includes(failure === 'flag' ? 'baseline-flagged' : 'baseline-layout'),
        failure === 'cancel' ? 'baseline-due' : true);
      await assert.rejects(start(page), /pairs-used/);
      await assert.rejects(page.evaluate(id => api.revealAllocation(id), id), /baseline/);
    } finally { await ctx.close(); }
  }
});

test('missed days open day nine across a clock change, late follow-up counts and carries both deviations', async () => {
  const ctx = await context();
  try {
    const page = await ctx.newPage(); await attach(page);
    const baseAt = '2026-03-23T11:00:00.000Z';
    const { roundId: id } = await page.evaluate(now => api.startRound(coach, { optIn: true, now }), baseAt);
    await finishVisit(page, id, 'baseline', baseAt); await page.evaluate(({id, baseAt}) => api.revealAllocation(id, baseAt), {id, baseAt});
    const last = await page.evaluate(() => api.experimentState(coach, '2026-03-30T22:59:59.999Z'));
    assert.equal(last.kind, 'practice'); assert.equal(last.today, 8);
    const open = await page.evaluate(() => api.experimentState(coach, '2026-03-30T23:00:00.000Z'));
    assert.equal(open.kind, 'follow-up-open'); assert.equal(open.missedDays, 5);
    const lateAt = '2026-04-02T12:00:00.000Z';
    assert.equal((await page.evaluate(t => api.experimentState(coach, t), lateAt)).kind, 'follow-up-late');
    await finishVisit(page, id, 'follow-up', lateAt);
    const end = await page.evaluate(t => api.experimentState(coach, t), lateAt);
    assert.equal(end.outcome.verdict, 'unclear'); assert.equal(end.outcome.window.missedDays, 5);
    assert.equal(end.outcome.late, true); assert.deepEqual(end.outcome.deviations.sort(), ['late-follow-up', 'missed-practice']);
    const withdrawn = await page.evaluate(async ({ id, at }) => {
      const cancellation = await api.cancelRound(id, at);
      return { cancellation, state: await api.experimentState(coach, at) };
    }, { id, at: lateAt });
    assert.equal(withdrawn.cancellation.stage, 'result'); assert.equal(withdrawn.state.pooled.k, 0);
    assert.equal(withdrawn.state.next.reason, 'pairs-used');
  } finally { await ctx.close(); }
});

test('a first-key checkpoint survives closure, a stale writer cannot replace it, and a 15-minute unscored tail ends the same run', async () => {
  const ctx = await context();
  try {
    const a = await ctx.newPage(), b = await ctx.newPage(); await Promise.all([attach(a), attach(b)]);
    const { roundId: id } = await start(a);
    const saved = await a.evaluate(async ({id, at}) => {
      const { progress } = await api.planCheck(id, 'baseline', at);
      const partial = fx.checkpoint(progress.next, 5, 0);
      Object.assign(partial.sentence, { response: progress.next.text[0], submitted: false, eligible: false, qualityFlags: ['unfinished'], pairs: {} });
      partial.attempts = { attemptedCharacters: 1, correctAttempts: 1, deletedCharacters: 0 };
      await api.savePassage(id, 'baseline', partial, at);
      return { first: progress.next, partial };
    }, {id, at:entry});
    const next = await b.evaluate(async ({id, at}) => {
      const { progress } = await api.planCheck(id, 'baseline', at);
      if (progress.typed !== 1) throw Error('First input did not reserve its passage.');
      await api.savePassage(id, 'baseline', fx.checkpoint(progress.next, 5, 1500), at);
      return progress.next;
    }, {id, at:entry});
    assert.notEqual(next.id, saved.first.id);
    await assert.rejects(a.evaluate(({id, saved, at}) => api.savePassage(id, 'baseline', fx.checkpoint(saved.first), at, saved.partial),
      {id, saved, at:entry}), /different evidence/);
    const later = '2026-12-01T10:15:00.000Z';
    const status = await b.evaluate(async ({id, at}) => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function(...args) {
        if (this.name === 'experiments') throw new DOMException('Synthetic quota failure', 'QuotaExceededError');
        return put.apply(this, args);
      };
      let aborted = false;
      try { await api.recordCheck(id, 'baseline', at, { trailingActiveMs: 898500 }); }
      catch (e) { aborted = e.name === 'QuotaExceededError'; }
      finally { IDBObjectStore.prototype.put = put; }
      const prior = await db.listResults();
      await api.recordCheck(id, 'baseline', at, { trailingActiveMs: 898500 });
      return { aborted, before: prior.length, rows: await db.listResults(), file: await api.exportExperiment(at) };
    }, {id, at:later});
    assert.equal(status.aborted, true); assert.equal(status.before, 0); assert.equal(status.rows.length, 1);
    assert.equal(status.rows[0].metrics.elapsedMs, 900000); assert.equal(status.rows[0].sentences.length, 2);
    assert.equal(status.file.rounds[0].baseline.stopReason, 'time'); assert.equal(status.file.outcomes.rounds[0].verdict, 'incomplete');
    assert.equal(status.file.rounds[0].baseline.sentences[0].clean, false);
  } finally { await ctx.close(); }
});

test('an uninterrupted writer replaces its own first-key checkpoint exactly once', async () => {
  const ctx = await context();
  try {
    const a = await ctx.newPage(); await attach(a);
    const { roundId: id } = await start(a);
    const progress = await a.evaluate(async ({id, at}) => {
      const {progress} = await api.planCheck(id, 'baseline', at);
      let invalidations = 0;
      const stop = db.subscribeStorageInvalidation(() => invalidations++);
      await api.planCheck(id, 'baseline', at);
      stop();
      if (invalidations) throw Error('Reading an existing plan notified subscribers of a write.');
      const final = fx.checkpoint(progress.next), first = structuredClone(final);
      Object.assign(first.sentence, { response: first.sentence.promptText[0], eligible:false, submitted:false, qualityFlags:['unfinished'], pairs:{} });
      first.attempts = { attemptedCharacters:1, correctAttempts:1, deletedCharacters:0 }; first.activeMs = 0;
      await api.savePassage(id, 'baseline', first, at);
      await api.savePassage(id, 'baseline', final, at, first);
      return api.savePassage(id, 'baseline', final, at, first);
    }, {id, at:entry});
    assert.equal(progress.typed, 1); assert.equal(progress.activeMs, 1500); assert.equal(Object.values(progress.counts).reduce((a,b) => a+b), 10);
  } finally { await ctx.close(); }
});

test('an unreadable open round settles the optional Suggested lookup', async () => {
  const ctx = await context();
  try {
    const a = await ctx.newPage(); await attach(a);
    await a.evaluate(async at => {
      const conn = await db.openDatabase();
      await new Promise((resolve, reject) => {
        const tx = conn.transaction('experiments','readwrite');
        tx.objectStore('experiments').add({ id:crypto.randomUUID(), enteredAt:at, open:'current' });
        tx.oncomplete = resolve; tx.onabort = () => reject(tx.error);
      });
      conn.close();
    }, entry);
    await assert.rejects(a.evaluate(now => api.suggestedExclusions(now), entry), /unreadable/);
  } finally { await ctx.close(); }
});
