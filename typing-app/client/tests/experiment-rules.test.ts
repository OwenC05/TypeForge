import assert from 'node:assert/strict';
import test from 'node:test';
import { suggestion, update } from '../src/coach-model.ts';
import { coachSentences, evaluateCoach } from '../src/coach.ts';
import { checkProgress, dayNumber, exposure, freshPlan, heldBackTimings, localDay, matchPairs, normalText, practiceDeadline,
  practiceTag, schedule, type Block, type CheckPlan } from '../src/experiment-rules.ts';
import { randomSeed, stream } from '../src/experiment-random.ts';
import { isExperimentCheck } from '../src/experiment-tag.ts';
import { journeyBlock } from '../src/journey.ts';
import { ordinaryPairHistory } from '../src/pair-insights-data.ts';
import { recentPatterns } from '../src/pattern-stats.ts';
import { compatible, selectHistory } from '../src/profile.ts';
import { validateResult } from '../src/storage.ts';
import { checkpoint, fixtureBanks, fixtureCoach, fixtureForms, pairBlock, timedResult } from './fixtures/experiment.ts';

const seed = '0123456789abcdef', names = ['st', 'th'] as const, at = '2026-12-01T12:00:00.000Z';
const asFlag = (pair: string, gap: number) => ({ pair, gap, count: 16 });
const supported = { ...fixtureBanks, drillPassages: () => [{ id: 'x', text: 'example' }] };
test('match the closest flagged gaps, then alphabetical tuple, including equal gaps', () => {
  const coach = fixtureCoach();
  coach.readout.outside = true;
  coach.readout.observedPairs = [asFlag('th', 1), asFlag('an', 0.75), asFlag('he', 0.5)];
  const answer = matchPairs(coach, supported, new Set());
  assert.equal(answer.kind, 'ready-to-start');
  assert.deepEqual(answer.pairs!.map(c => c.pair), ['an', 'he']);
  assert.equal(answer.extrapolated, true);
  coach.readout.observedPairs = ['th', 'st', 'an', 'he'].map(p => asFlag(p, 0.5));
  const matched = () => matchPairs(coach, supported, new Set()).pairs!.map(c => c.pair);
  assert.deepEqual(matched(), ['an', 'he']);
  coach.readout.observedPairs.reverse();
  assert.deepEqual(matched(), ['an', 'he']);
  assert.deepEqual(matchPairs(coach, supported, new Set(['an'])).pairs!.map(c => c.pair), ['he', 'st']);
});
test('skip closer pairs that share either letter and report when all qualifying combinations overlap', () => {
  const c = fixtureCoach(), match = () => matchPairs(c, supported, new Set());
  c.readout.observedPairs = [asFlag('th', 1), asFlag('he', 1), asFlag('st', 0.75)];
  assert.deepEqual(match().pairs!.map(row => row.pair), ['he', 'st']);
  for (const third of ['et', 'ht', 'hh']) {
    c.readout.observedPairs = ['th', 'he', third].map(p => asFlag(p, 1));
    assert.equal(match().kind, 'unavailable'); assert.equal(match().reason, 'no-disjoint-pairs');
    assert.deepEqual(match().counts, { flagged: 3, withMeasurement: 3, withDrill: 3, alreadyUsed: 0, qualifying: 3 });
  }
  c.readout.observedPairs = ['aa', 'ab', 'bb'].map(p => asFlag(p, 1));
  assert.deepEqual(match().pairs!.map(row => row.pair), ['aa', 'bb']);
});
test('eligibility uses current count, positive frequency, strict posterior lower bound, fit, layout, banks and prior pairs', () => {
  const c = fixtureCoach(), [a, b] = c.readout.observedPairs, index = (a.pair.charCodeAt(0) - 97) * 26 + a.pair.charCodeAt(1) - 97;
  const match = () => matchPairs(c, supported, new Set());
  c.qwerty = false; assert.equal(match().reason, 'coach-not-ready'); c.qwerty = true;
  c.readout.fit.stopped = true; assert.equal(match().fitPaused, true); c.readout.fit.stopped = false;
  a.count = 3; assert.equal(match().counts.flagged, 1); a.count = c.model.MIN_COUNT;
  c.model.frequency[index] = 0; assert.equal(match().reason, 'too-few-flagged'); c.model.frequency[index] = 1;
  const variance = c.model.tau2[index] * c.model.sigma2[index] / (c.model.sigma2[index] + a.count * c.model.tau2[index]);
  a.gap = c.model.GAP + c.model.COACH_Z * Math.sqrt(variance) - 1e-12;
  assert.equal(match().counts.flagged, 1); a.gap += 2e-12; assert.equal(match().counts.flagged, 2);
  c.model.GAP = 0; a.gap = c.model.COACH_Z * Math.sqrt(variance); assert.equal(match().counts.flagged, 1);
  a.gap = 0.55;
  const noText = matchPairs(c, { ...supported, measurementForms: p => p === a.pair ? null : fixtureForms(p) }, new Set());
  assert.equal(noText.reason, 'measurement-unavailable'); assert.equal(noText.counts.withMeasurement, 1);
  const noDrill = matchPairs(c, { ...supported, drillPassages: p => p === b.pair ? [] : supported.drillPassages() }, new Set());
  assert.equal(noDrill.reason, 'drill-unavailable'); assert.equal(noDrill.counts.withDrill, 1);
  const used = matchPairs(c, supported, new Set([a.pair]));
  assert.equal(used.reason, 'pairs-used'); assert.deepEqual(used.counts, { flagged: 2, withMeasurement: 2, withDrill: 2, alreadyUsed: 1, qualifying: 1 });
});
test('suggestion skips only listed targets and keeps ordinary thresholds and issuance order', () => {
  const { model } = fixtureCoach(), values = new Float64Array(676), counts = new Float64Array(676);
  const personal = update(model, { counts, logSums: values });
  for (let i = 0; i < 3; i++) { personal.gap[i] = 2 - i / 3; counts[i] = 20; }
  assert.equal(suggestion(personal, model, counts), 'aa');
  assert.equal(suggestion(personal, model, counts, ['aa', 'ac']), 'ab');
  assert.equal(suggestion(personal, model, counts, ['aa', 'ab', 'ac']), null);
  model.frequency[1] = 0; assert.equal(suggestion(personal, model, counts, ['aa']), 'ac');
  const s = checkpoint({ id: 's', text: 'aa ab ac' }).sentence;
  s.pairs = { aa: { count: 20, logSum: 140 }, ab: { count: 20, logSum: 120 }, zz: { count: 100, logSum: 400 } };
  assert.equal(evaluateCoach(model, [s]).focus?.pair, 'aa');
  assert.notEqual(evaluateCoach(model, [s], ['aa']).focus?.pair, 'aa');
});
test('64-bit crypto seeds and deterministic independent named streams', () => {
  assert.match(randomSeed(), /^[a-f0-9]{16}$/);
  const draws = (name: Parameters<typeof stream>[1]) => { const r = stream(seed, name); return [r(), r(), r()]; };
  assert.deepEqual(draws('allocation'), draws('allocation'));
  assert.equal(new Set(['forms', 'order', 'allocation', 'bootstrap'].map(k => draws(k as 'forms').join(','))).size, 4);
  const baseline = freshPlan(names, names.map(fixtureForms) as [ReturnType<typeof fixtureForms>, ReturnType<typeof fixtureForms>], seed, 'baseline', new Set());
  assert.equal(baseline.kind, 'ready');
  const forms = [fixtureForms('st'), fixtureForms('th')] as const;
  const post = freshPlan(names, forms, seed, 'follow-up', new Set());
  assert.deepEqual(baseline, freshPlan(names, forms, seed, 'baseline', new Set()));
  assert.ok(!baseline.plan!.passages.some(p => post.plan!.passages.some(q => p.id === q.id)));
  assert.equal(new Set(baseline.plan!.passages.slice(0, 2).map(p => p.id.split('-')[1])).size, 2);
});
test('freshness compares normalised text independent of ID, reports the deficient side and exhausts alternating text in form order', () => {
  const forms = [fixtureForms('st'), fixtureForms('th')] as const;
  const plan = freshPlan(names, forms, seed, 'baseline', new Set()).plan!;
  const first = plan.passages[0], sameSide = plan.passages[2];
  const seen = new Set([normalText('  ' + first.text.toUpperCase().replaceAll(' ', '  ') + '!')]);
  const shorter = freshPlan(names, forms, seed, 'baseline', seen);
  assert.equal(shorter.plan!.passages.length, 5);
  assert.equal(shorter.plan!.passages[0].id, sameSide.id);
  seen.add(normalText(sameSide.text));
  const insufficient = freshPlan(names, forms, seed, 'baseline', seen);
  assert.equal(insufficient.kind, 'coverage'); assert.equal(Math.min(...Object.values(insufficient.coverage)), 10);
  const overlapping = [{ id: 'aaa', text: 'aaa '.repeat(10).trim() }];
  const repeated = [overlapping, overlapping] as const;
  const overlap = freshPlan(['aa', 'th'], [repeated, forms[1]], seed, 'baseline', new Set());
  assert.equal(overlap.coverage.aa, 20);
});
test('progress resumes exact prefix once, counts both pairs in clean current-format sentences and stops each cell at its crossing sentence', () => {
  const passages = Array.from({ length: 7 }, (_, i) => ({ id: String(i), text: 'st th' }));
  const plan: CheckPlan = { pairs: names, role: 'baseline', passages };
  const rows = passages.map(p => checkpoint(p));
  for (const row of rows) row.sentence.pairs = { st: { count: 12, logSum: 60 }, th: { count: 7, logSum: 28 } };
  rows[0].sentence.eligible = false; rows[1].sentence.submitted = false;
  Object.assign(rows[2].sentence, { pairs: { st: { count: 40, sum: 200 } } });
  const partial = checkProgress(plan, [...rows.slice(0, 4), rows[3]]);
  assert.deepEqual(partial.counts, { st: 12, th: 7 }); assert.equal(partial.next!.id, '4'); assert.equal(partial.activeMs, 6000);
  const done = checkProgress(plan, rows.slice(0, 6));
  assert.equal(done.reason, 'coverage'); assert.deepEqual(done.counts, { st: 24, th: 21 });
  assert.throws(() => checkProgress(plan, [rows[3]]), /order/);
  assert.equal(checkProgress(plan, rows.slice(0, 1), 898_500).reason, 'time');
  assert.equal(checkProgress({ ...plan, passages: passages.slice(0, 1) }, [rows[0]]).reason, 'passages');
});
test('local days are inclusive, two blocks earn a day, extras and gaps are retained, fifth-day last block anchors 24–72 hours', () => {
  const baseline = new Date(2026, 11, 1, 12).toISOString(), day = localDay(baseline), end = practiceDeadline(baseline);
  assert.equal(dayNumber(day, localDay(end)), 9);
  const blocks: Block[] = [];
  for (const d of [1, 2, 4, 6, 8]) for (const minute of [0, 1]) blocks.push({ id: crypto.randomUUID(),
    day: d, at: new Date(2026, 11, d, 13, minute).toISOString() });
  const fifth = blocks.at(-1)!; blocks.push({ ...fifth, id: 'extra', at: new Date(2026, 11, 8, 14).toISOString() });
  const timing = (now: string) => schedule(blocks, day, end, now);
  const s = timing(blocks.at(-1)!.at);
  assert.equal(s.daysDone, 5); assert.equal(s.todayBlocks, 3); assert.equal(s.extraBlocks, 1); assert.equal(s.missedDays, 0);
  const added = (ms: number) => new Date(Date.parse(blocks.at(-1)!.at) + ms).toISOString();
  assert.equal(timing(added(86_399_999)).stage, 'follow-up-pending');
  assert.equal(timing(added(86_400_000)).stage, 'follow-up-open');
  assert.equal(timing(added(72 * 3600_000)).stage, 'follow-up-open'); assert.equal(timing(added(72 * 3600_000 + 1)).stage, 'follow-up-late');
  const missed = schedule(blocks.slice(0, 3), day, end, end);
  assert.equal(missed.missedDays, 4); assert.equal(missed.opensAt, end); assert.equal(missed.stage, 'follow-up-open');
  assert.equal(schedule([], day, end, new Date(Date.parse(end) - 1).toISOString()).stage, 'practice');
});
test('scheduled practice uses the assigned warm-up, real bank, completed duration, reveal time and available calendar days', () => {
  const id = crypto.randomUUID(), allocation = { practised: 'st', heldBack: 'th' };
  const tag = (run: SessionResultForTest) => practiceTag(id, allocation, run, fixtureBanks,
    schedule([], localDay(at), practiceDeadline(at), run.completedAt), at);
  const run = pairBlock('st', '2026-12-01T12:00:30.000Z');
  assert.deepEqual(tag(run), { roundId: id, role: 'practice', day: 1 });
  assert.throws(() => tag(pairBlock('th', at)));
  for (const change of [(r: SessionResultForTest) => { r.settings.durationMs = 60000; },
    (r: SessionResultForTest) => { r.metrics.elapsedMs = 23000; }, (r: SessionResultForTest) => { r.sentences.shift(); },
    (r: SessionResultForTest) => { r.completedAt = '2026-12-10T12:00:00.000Z'; },
    (r: SessionResultForTest) => { r.completedAt = '2026-12-01T11:59:59.000Z'; },
    (r: SessionResultForTest) => { r.sentences.push(checkpoint({ id: 'wrong', text: 'another bank' }).sentence); }]) {
    const bad = structuredClone(run); change(bad); assert.throws(() => tag(bad));
  }
});
type SessionResultForTest = ReturnType<typeof timedResult>;
test('ordinary evidence, history, Mistakes, prediction comparisons and journeys exclude checks but accept ordinary manual practice', () => {
  const run = timedResult({ id: 'one', text: 'st th' }, at); run.mode = 'assessment';
  assert.equal(coachSentences(run).length, 1);
  const check = { ...run, experiment: { roundId: crypto.randomUUID(), role: 'baseline' as const } };
  assert.equal(isExperimentCheck(check), true);
  assert.deepEqual(coachSentences(check), []); assert.deepEqual(ordinaryPairHistory([check]), []);
  assert.equal(recentPatterns([check]).checked, 0); assert.deepEqual(journeyBlock(check).sentences, []);
  assert.equal(compatible(check, check.settings), false); assert.deepEqual(selectHistory([check], check.settings), []);
  const block = pairBlock('st', at); block.experiment = { roundId: crypto.randomUUID(), role: 'practice', day: 1 };
  assert.equal(isExperimentCheck(block), false); assert.equal(journeyBlock(block).manual, 'st'); assert.equal(journeyBlock(block).suggested, undefined);
});
test('tag validation rejects invalid round IDs, mismatched roles, drill controls, invalid day and altered ordinary clocks', () => {
  const run = timedResult({ id: 'one', text: 'st th' }, at); run.mode = 'assessment';
  const check = { ...run, experiment: { roundId: crypto.randomUUID(), role: 'follow-up' as const } };
  validateResult(check);
  for (const changes of [{ experiment: { roundId: 'bad', role: 'baseline' } }, { mode: 'practice' },
    { experiment: { ...check.experiment, role: 'other' } }, { sourceAssessmentId: crypto.randomUUID() },
    { experiment: { ...check.experiment, day: 2 } }, { settings: { ...check.settings, text: 'real' } }]) {
    assert.throws(() => validateResult({ ...check, ...changes }));
  }
  const block = pairBlock('th', at); block.experiment = { roundId: check.experiment.roundId, role: 'practice', day: 8 };
  block.sourceAssessmentId = crypto.randomUUID();
  validateResult(block); assert.throws(() => validateResult({ ...block, experiment: { ...block.experiment, day: 9 } }));
  assert.throws(() => validateResult({ ...run, settings: { ...run.settings, durationMs: 900000 } }));
});
test('exposure counts only ordinary eligible timings strictly between visits, and counts manual, Suggested and word targets once per drill', () => {
  const r = timedResult({ id: 'ordinary', text: 'st th st' }, at), manual = pairBlock('th', at);
  const word = timedResult({ id: 'word', text: 'this' }, at);
  word.wordDrill = { word: 'this', passageCount: 1 };
  const suggested = { ...r, id: crypto.randomUUID(), practiceFocus: { pair: 'st', source: 'model' as const } };
  const bad = { ...r, id: crypto.randomUUID(), qualityFlags: ['interrupted' as const] };
  const check = { ...r, id: crypto.randomUUID(), experiment: { roundId: crypto.randomUUID(), role: 'baseline' as const } };
  const bound = '2026-12-03T00:00:00.000Z';
  const x = exposure([r, r, manual, word, suggested, bad, check, { ...r, id: crypto.randomUUID(), completedAt: bound }],
    names, '2026-11-30T00:00:00.000Z', bound);
  assert.deepEqual(x.timings, { st: 2, th: 1 }); assert.deepEqual(x.drills, { st: 1, th: 2 });
  const old = timedResult({ id: 'practice-002', text: 'old timed out suggested' }, at);
  assert.equal(exposure([old], names, '2026-11-30T00:00:00.000Z', bound).drills.th, 1);
});
test('incidental held-back exposure sums saved clean timings in the warm-up and passages, even below text opportunities', () => {
  const warmup = checkpoint({ id: 'warmup', text: 'he stood still' }).sentence;
  warmup.pairs.st = { count: 1, logSum: 5 };
  const passage = checkpoint({ id: 'passage', text: 'she stood still' }).sentence;
  const missing = { ...passage, pairs: {} };
  const obsolete = Object.assign({ ...passage }, { pairs: { st: { count: 2, sumMs: 300 } } });
  const sentences = [warmup, passage, missing, { ...passage, eligible: false }, { ...passage, submitted: false }, obsolete];
  assert.equal(heldBackTimings(sentences, 'st'), 3);
  assert.equal(heldBackTimings(sentences, 'zz'), 0);
  assert.equal(heldBackTimings([], 'st'), 0);
});
