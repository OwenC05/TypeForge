import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateCoach } from '../src/coach.ts';
import { loadCoachModel } from '../src/coach-model.ts';
import { drillJourneyLine, graduationLine, journeyChange, journeyMeta, journeySummary, journeyWhy } from '../src/journey-copy.ts';
import { compareCursor, journeyBlock, journeyDifference, keepJourneySentence, pairJourneys, type JourneyBlock } from '../src/journey.ts';
import { suggestedReadiness } from '../src/practice-copy.ts';
import { timedPractice } from './fixtures/timed-practice.ts';
import finite from './fixtures/legacy-finite.json' with { type: 'json' };
import { validateFinitePracticeResult } from '../src/finite-practice-result.ts';

// An in-range typist has exactly 5 expected log-ms on every pair in this fixture.
const vector = (n: number) => Array<number>(676).fill(n);
const model = { ...await loadCoachModel(), center: 5, low: 2, high: 9, a: vector(5), b: vector(0),
  tau2: vector(0.2), sigma2: vector(0.25), frequency: vector(1) };
const cursor = (day: number, id = 'a') => ({ completedAt: new Date(Date.UTC(2026, 11, day, 12)).toISOString(), id: day + id });
const sentence = (count: number, ratio = 1, pair = 'ou') => ({ eligible: true, submitted: true,
  pairs: { [pair]: { count, logSum: count * (5 + Math.log(ratio)) } } });
const block = (day: number, count: number, ratio = 1, id = 'a'): JourneyBlock =>
  ({ ...cursor(day, id), sentences: count ? [sentence(count, ratio)] : [] });
const pick = (day: number, pair = 'ou'): JourneyBlock => ({ ...cursor(day), suggested: pair, sentences: [] });
const base = block(1, 24, 2.2), start = pick(2);
const run = (...rest: JourneyBlock[]) => pairJourneys(model, [base, start, ...rest])[0];

test('a compact ratio change shares a unit only when both readings use it', () => {
  assert.equal(journeyChange(Math.log(2.2), Math.log(1.6)), 'about 2.2× → 1.6× as long');
  assert.equal(journeyChange(Math.log(1.4), Math.log(1.2)), 'about 40% → 20% longer');
  assert.equal(journeyChange(Math.log(2.2), Math.log(1.2)), 'about 2.2× → 1.2× as long');
  assert.equal(journeyChange(null, 0), 'no longer');
});

test('only completed Suggested starts a journey; later matching Pair blocks count separately', () => {
  const manual = { ...block(1, 0), manual: 'ou' };
  assert.deepEqual(pairJourneys(model, [manual]), []);
  const j = run({ ...manual, ...cursor(3) }, pick(4), { ...manual, ...cursor(5), manual: 'th' });
  assert.equal(j.suggested, 2); assert.equal(j.manual, 1);
  assert.equal(journeyMeta(j), 'Since 2 Dec: 2 Suggested blocks · 1 Pair block · 0 timings in General practice and assessments.');
});

test('selection saves the posterior and later readings stay raw at their own speed', () => {
  const twoSpeeds = [base, start, block(3, 24, 1.4)];
  const tinyPrior = { ...model, tau2: vector(0.00001) };
  const j = pairJourneys(tinyPrior, twoSpeeds)[0];
  const weight = 24 * 0.00001 / (0.25 + 24 * 0.00001);
  assert.equal(j.before.count, 24);
  assert.ok(Math.abs(j.before.gap! - weight * Math.log(2.2)) < 1e-12);
  assert.ok(Math.abs(j.before.variance! - (1 - weight) * 0.00001) < 1e-12);
  assert.ok(Math.abs(j.after.gap! - Math.log(1.4)) < 1e-12);
  assert.equal(j.after.variance, 0.25 / 24);
  assert.equal(journeyDifference(j.before, j.after)!.se, Math.sqrt(j.before.variance! + 0.25 / 24));
  assert.equal(j.state, 'practising');
  const scaled = pairJourneys({ ...tinyPrior, b: vector(1) }, twoSpeeds)[0];
  assert.ok(Math.abs(scaled.before.gap!) < 1e-12 && Math.abs(scaled.after.gap!) < 1e-12);
  assert.equal(scaled.state, 'practising');
});

test('the journey quotes the exact Suggested why figure from the same 200 pre-selection passages', () => {
  const prior = block(1, 200, 4);
  const recent = { ...block(2, 0), sentences: [...Array.from({ length: 199 }, () => sentence(1, 1, 'er')), sentence(10, 1.7)] };
  const sameTime = { ...pick(2), id: '2b' }; // Immediately after the last General block in cursor order.
  const atPick = evaluateCoach(model, prior.sentences.concat(recent.sentences));
  assert.equal(atPick.focus?.pair, 'ou');
  const j = pairJourneys(model, [sameTime, block(3, 50, 1.1), recent, prior], sameTime)[0];
  assert.equal(j.before.gap, atPick.focus.gap);
  assert.equal(j.before.count, atPick.focus.count);
  const why = suggestedReadiness(atPick).why;
  assert.match(why, /Your ou takes about 1\.6× as long as expected at your speed \(10 timings\)/);
  assert.ok(journeySummary(j).includes(why.split(' (')[0].replace('Your ou takes', 'ou took')));
});

test('measuring changes to no clear change at 20, and improvement requires both a 10% drop and the one-sided bound', () => {
  const thin = run(block(3, 19, 1.1));
  assert.equal(thin.state, 'practising'); assert.match(journeySummary(thin), /Measuring: 19 of 20/);
  assert.match(drillJourneyLine('ou', thin), /measuring, 19 of 20 timings/);
  assert.equal(journeyWhy(thin), '');
  const unchanged = run(block(3, 20, 2.16));
  assert.equal(unchanged.state, 'practising'); assert.match(journeySummary(unchanged), /No clear change yet/);
  const uncertain = run(block(3, 24, 1.85), block(4, 10, 1.85));
  assert.equal(uncertain.state, 'practising'); // enough relative change, too much uncertainty
  const small = pairJourneys(model, [block(1, 5000, 1.55), start, block(3, 5000, 1.45), block(4, 10, 1.45)])[0];
  assert.equal(small.state, 'practising'); // significant but less than 10%
  const improving = run(block(3, 24, 1.40), block(4, 10, 1.40));
  assert.equal(improving.state, 'improving');
  assert.match(journeySummary(improving), /takes about 1\.4× as long as expected.*2\.1× as long as expected/);
  assert.match(journeySummary(improving), /Allowing for your speed, that’s about 34% less time than on 2 Dec \(likely 1[45]–49% less\)/);
  assert.match(drillJourneyLine('ou', improving), /improving, about 2\.1× → 1\.4× as long since 2 Dec/);
  assert.equal(journeyWhy(improving), 'Since Suggested picked it on 2 Dec: improving in your ordinary typing (34 timings).');
  assert.equal(journeyWhy(unchanged), 'Since Suggested picked it on 2 Dec: no clear change yet in your ordinary typing (20 timings).');
});

test('improving needs twenty timings on both windows, and the latest ten cannot supply the whole change', () => {
  assert.equal(run(block(3, 19, 1.2), block(4, 10, 1.2)).state, 'practising');
  assert.equal(run(block(3, 20, 1.2), block(4, 10, 1.2)).state, 'improving');
  assert.equal(run(block(2, 20, 1.2, 'b'), block(2, 10, 1.2, 'c')).state, 'improving');
  assert.equal(run(block(3, 22, 2.1), block(4, 10, 0.7)).state, 'practising');
});

test('one noisy block cannot erase improving, even across many passages; sustained weaker evidence can', () => {
  const good = [block(3, 24, 1.4), block(4, 10, 1.4)];
  const noisy = { ...block(5, 0), sentences: Array.from({ length: 8 }, () => sentence(4, 3.5)) };
  const unrelated = { ...block(6, 0), sentences: [sentence(3, 1, 'er')] };
  assert.equal(run(...good).state, 'improving');
  const held = run(...good, noisy, unrelated);
  assert.equal(held.state, 'improving');
  assert.match(journeySummary(held), /likely \d+% more to \d+% less/);
  assert.equal(run(...good, noisy, unrelated, block(7, 12, 3.5)).state, 'practising');
  assert.equal(run(...good, noisy, unrelated, block(7, 12, 3.5), block(8, 100, 1.2), block(9, 12, 1.2)).state, 'improving');
});

test('a block that fills the rolling window cannot reverse an improvement on its own', () => {
  const startImproving = [block(3, 24, 1.4), block(4, 10, 1.4)];
  const longBlock = { ...block(5, 0), sentences: Array.from({ length: 200 }, () => sentence(1, 2.5)) };
  assert.equal(run(...startImproving, longBlock).state, 'improving');
  assert.equal(run(...startImproving, longBlock, block(6, 10, 2.5)).state, 'practising');
});

test('caught up precedes improving and freezes at the first qualifying completion', () => {
  const rows = [block(1, 6, 2.2), start, block(3, 39, 1), block(4, 10, 1), block(5, 10, 1)];
  assert.notEqual(pairJourneys(model, rows.slice(0, 3))[0].state, 'caught up');
  assert.notEqual(pairJourneys(model, rows.slice(0, 4))[0].state, 'caught up');
  const j = pairJourneys(model, rows.concat(block(6, 60, 3)))[0];
  assert.equal(j.state, 'caught up'); assert.equal(j.end?.id, cursor(5).id);
  assert.equal(j.after.count, 59); assert.equal(j.days.at(-1)?.date, cursor(5).completedAt);
  assert.match(graduationLine(j), /ou has caught up.*no longer than expected.*59 timings since 2 Dec/);
  assert.equal(journeyWhy(j), '');
});

test('withdraw whole recent sentences until at least ten pair timings are gone, including intervening other pairs', () => {
  const bulk = { ...block(4, 0), sentences: [sentence(16, 0.65), sentence(12, 1, 'er'), sentence(3, 0.9)] };
  const beforeBlip = block(3, 42, 1.20);
  const almost = pairJourneys(model, [start, beforeBlip, bulk])[0];
  assert.ok(almost.after.gap! < Math.log(1.10));
  assert.notEqual(almost.state, 'caught up');
  const next = pairJourneys(model, [start, beforeBlip, bulk, block(5, 10, 1)])[0];
  assert.equal(next.state, 'caught up'); assert.equal(next.end?.id, cursor(5).id);
});

test('the same coach flag is tested on both windows, even when the post-start ratio is already level', () => {
  const common = [block(1, 12, 3.5), start, block(3, 40, 1)];
  const j = pairJourneys(model, [...common, block(4, 15, 0.75)])[0];
  assert.ok(j.after.gap! < Math.log(1.1));
  assert.equal(evaluateCoach(model, [sentence(12, 3.5), sentence(40, 1)]).focus?.pair, 'ou');
  assert.equal(evaluateCoach(model, [sentence(12, 3.5), sentence(40, 1), sentence(15, 0.75)]).focus, null);
  assert.notEqual(j.state, 'caught up'); // the shorter coach window still flags it
  const flaggedNow = pairJourneys(model, [block(1, 300, 2), start, block(3, 55, 1), block(4, 10, 1)])[0];
  assert.notEqual(flaggedNow.state, 'caught up');
});

test('zero or one baseline timing hides its ratio, precludes improving and still allows graduation', () => {
  for (const n of [0, 1]) {
    const history = [block(1, n, 4), start, block(3, 40, 1)];
    const j = pairJourneys(model, history)[0];
    assert.equal(j.before.gap, null); assert.equal(j.state, 'practising');
    assert.match(journeySummary(j), /Suggested picked ou on 2 Dec/);
    assert.doesNotMatch(journeySummary(j) + journeyWhy(j), /4×|→/);
    assert.equal(pairJourneys(model, [...history, block(4, 10, 1)])[0].state, 'caught up');
  }
});

test('reissue starts a fresh journey and a saved result uses an exclusive completion time and ID cursor', () => {
  const finish = block(4, 10);
  const rows = [start, block(3, 40), finish, { ...pick(4), ...cursor(4, 'b') }, block(5, 7, 2)];
  const [fresh, old] = pairJourneys(model, rows.toReversed());
  assert.equal(fresh.state, 'practising'); assert.equal(fresh.after.count, 7);
  assert.equal(old.state, 'caught up'); assert.equal(old.after.count, 50);
  const atFinish = pairJourneys(model, rows, finish);
  assert.equal(atFinish.length, 1); assert.equal(atFinish[0].end?.id, finish.id);
  assert.equal(compareCursor({ ...finish, id: 'Z' }, { ...finish, id: 'a' }), -1);
});

test('both sides keep their latest 200 eligible sentences; daily points honour local dates and need two pair timings', () => {
  const earlier = { ...block(1, 0), sentences: [sentence(50, 8), ...Array.from({ length: 200 }, () => sentence(1, 2))] };
  const later = { ...block(3, 0), sentences: [sentence(50, 8), ...Array.from({ length: 198 }, () => sentence(1, 2))] };
  const j = pairJourneys(model, [earlier, start, later, block(4, 1, 2), block(5, 1, 2)])[0];
  assert.equal(j.before.count, 200); assert.equal(j.after.count, 200);
  assert.equal(j.days.length, 1); assert.equal(j.days[0].count, 198);
  assert.ok(Math.abs(j.days[0].gap - Math.log(2)) < 1e-12); assert.ok(j.windowFull);
});

test('coach eligibility excludes Suggested and manual drills with warm-ups, word, real, custom, flagged, unsupported and unsubmitted typing', () => {
  const row = timedPractice(['001']);
  assert.equal(journeyBlock(row).sentences.length, 1);
  const warmup = { ...row.sentences[0], promptId: 'warmup-v3-ou-out-house' };
  for (const drill of [{ manualDrill: { pair: 'ou', source: 'manual' as const } }, { practiceFocus: { pair: 'ou', source: 'model' as const } }]) {
    assert.equal(journeyBlock({ ...row, ...drill, sentences: [warmup, ...row.sentences] }).sentences.length, 0);
  }
  assert.equal(journeyBlock({ ...row, wordDrill: { word: 'the', passageCount: 1 } }).sentences.length, 0);
  for (const text of ['real', 'custom'] as const) assert.equal(journeyBlock({ ...row, settings: { ...row.settings, text } }).sentences.length, 0);
  for (const patch of [{ qualityFlags: ['interrupted'] as ['interrupted'] }, { settings: { ...row.settings, qwerty: false } },
    { sentences: [{ ...row.sentences[0], submitted: false }] }, { sentences: [{ ...row.sentences[0], eligible: false }] }]) {
    assert.equal(journeyBlock({ ...row, ...patch }).sentences.length, 0);
  }
  assert.equal(journeyBlock({ ...row, mode: 'assessment' }).sentences.length, 1);
  const mixed = [{ promptId: 'practice-003', pairs: { ou: 2 } }, { ...row.sentences[0], promptId: 'practice-019' }];
  const originals = new WeakMap<object, readonly unknown[]>();
  const usable = mixed.filter(keepJourneySentence(originals));
  assert.equal(usable.length, 1);
  assert.equal(journeyBlock({ ...row, sentences: [row.sentences[0]] }, originals.get(usable[0])).sentences.length, 0);
});

test('a completed historical fixed-length Suggested block records its pair without contributing any drill timing', () => {
  const source = validateFinitePracticeResult(finite);
  const block = journeyBlock(source);
  const [j] = pairJourneys(model, [block]);
  assert.equal(j.pair, source.plan.pair); assert.equal(j.start.id, source.id);
  assert.equal(j.suggested, 1); assert.equal(j.after.count, 0);
  assert.deepEqual(block.sentences, []);
});

test('same-day completions share one plotted point; a single timing on a different day stays out of the plot', () => {
  const later = { ...block(3, 1, 1.6, 'b'), completedAt: new Date(Date.parse(cursor(3).completedAt) + 60000).toISOString() };
  const j = run(block(3, 1, 1.4), later, block(4, 1, 2));
  assert.equal(j.after.count, 3); assert.equal(j.days.length, 1);
  assert.equal(j.days[0].count, 2);
  assert.ok(Math.abs(j.days[0].gap - (Math.log(1.4) + Math.log(1.6)) / 2) < 1e-12);
});
