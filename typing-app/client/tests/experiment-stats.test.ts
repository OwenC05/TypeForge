import assert from 'node:assert/strict';
import test from 'node:test';
import { replayExperiment } from '../src/experiment.ts';
import { cell, pooledOutcome, roundOutcome, signFlipP, type RoundEvidence, type VisitEvidence } from '../src/experiment-stats.ts';

function visit(p: number[], h: number[]): VisitEvidence {
  return { qwerty: true, qualityFlags: [], activeMs: 30_000, correctCharacters: 200,
    sentences: p.map((mean, i) => ({ passageId: String(i), clean: true,
      pairs: { st: { count: i ? 12 : 9, logSum: mean * (i ? 12 : 9) }, th: { count: 10, logSum: h[i] * 10 } } })) };
}
const trial = (): RoundEvidence => ({ pairs: ['st', 'th'], seed: 'feedface11223344', allocation: { practised: 'st', heldBack: 'th' },
  baseline: visit([4, 6], [5, 4]), followUp: visit([3, 4], [5, 4]), window: { opensMs: 200, closesMs: 500, missedDays: 0 },
  extrapolated: true, deviations: ['extra-practice'], late: true, cancelled: false });
test('cells include the whole crossing sentence, weight log sums by counts, omit dirty and subsequent sentences', () => {
  const v = visit([4, 6, 120], [5, 4, 16]);
  v.sentences.unshift({ passageId: 'dirty', clean: false, pairs: { st: { count: 1000, logSum: 90000 } } });
  const c = cell(v.sentences, 'st'); assert.equal(c.count, 21); assert.equal(c.mean, (4 * 9 + 6 * 12) / 21); assert.equal(c.rows.length, 2);
});
test('fixed-seed four-cell whole-sentence bootstrap, interval inclusive of zero, shortening and exact WPM inputs', () => {
  const r = trial(); r.followUp!.correctCharacters = 250;
  const out = roundOutcome(r);
  const d = (3 * 9 + 4 * 12) / 21 - (4 * 9 + 6 * 12) / 21;
  assert.equal(out.d, d); assert.ok(Math.abs(out.shortening! - 100 * (1 - Math.exp(d))) < 1e-10);
  assert.equal(out.wpmChange, 20); assert.equal(out.verdict, 'unclear');
  assert.deepEqual(out.counts, { baseline: { st: 21, th: 20 }, followUp: { st: 21, th: 20 } });
  assert.deepEqual(out.window, r.window); assert.equal(out.extrapolated && out.late && out.deviated, true);
  assert.deepEqual(out.interval, [-24 / 7, 0.5]); assert.deepEqual(out, roundOutcome(JSON.parse(JSON.stringify(r))));
});
test('10,000 draws match an independent SplitMix64 percentile calculation on ten distinct sentences per cell', () => {
  const r = trial();
  for (const [v, post] of [[r.baseline!, false], [r.followUp!, true]] as const) {
    v.sentences = Array.from({ length: 10 }, (_, i) => ({ passageId: String(i), clean: true, pairs: {
      st: { count: 2, logSum: 2 * (post ? 3 + i / 7 : 4 + i / 11) },
      th: { count: 2, logSum: 2 * (post ? 4 + i / 17 : 5 - i / 13) },
    } }));
  }
  const [lo, hi] = roundOutcome(r).interval!;
  assert.ok(Math.abs(lo - -0.7301589586883729) < 1e-12 && Math.abs(hi - -0.023843950167479977) < 1e-12);
});
test('round outcomes and JSON replay keep ordinary and incidental practice exposure separate from the contrast', () => {
  const r = trial(), original = roundOutcome(r);
  const exposures = { timings: { st: 13, th: 7 }, drills: { st: 10, th: 0 }, incidentalHeldBackTimings: 3 };
  const file = { version: 'typeforge-experiment-export-v1', rounds: [{ ...r, exposures, protocol: 'experiment-v1', algorithm: 'splitmix64-v1' }] };
  const measured = roundOutcome(file.rounds[0]);
  assert.deepEqual(measured, { ...original, exposures });
  assert.deepEqual(replayExperiment(JSON.parse(JSON.stringify(file))).rounds[0], measured);
  assert.equal(roundOutcome({ ...r, exposures: { ...exposures, incidentalHeldBackTimings: 0 } }).exposures?.incidentalHeldBackTimings, 0);
  assert.equal(roundOutcome({ ...r, exposures: { ...exposures, incidentalHeldBackTimings: null } }).exposures?.incidentalHeldBackTimings, null);
  const old = { ...file.rounds[0], exposures: { timings: exposures.timings, drills: exposures.drills } };
  assert.deepEqual(replayExperiment({ ...file, rounds: [old] }).rounds[0], original);
});
test('helped, slower, zero and incomplete stay distinct; invalid visits never contribute cells', () => {
  const r = trial(); r.baseline = visit([5, 5], [4, 4]); r.followUp = visit([4, 4], [4, 4]);
  assert.equal(roundOutcome(r).verdict, 'helped');
  r.followUp = visit([6, 6], [4, 4]); assert.equal(roundOutcome(r).verdict, 'slower');
  r.followUp = r.baseline; assert.deepEqual(roundOutcome(r).interval, [0, 0]); assert.equal(roundOutcome(r).verdict, 'unclear');
  r.followUp = visit([5], [4]); assert.equal(roundOutcome(r).verdict, 'incomplete');
  r.followUp.qwerty = false; assert.deepEqual(roundOutcome(r).counts.followUp, { st: 0, th: 0 }); assert.equal(roundOutcome(r).interval, null);
  r.followUp.qwerty = true; r.followUp.qualityFlags.push('interrupted'); assert.equal(roundOutcome(r).d, null);
  r.followUp = null; assert.equal(roundOutcome(r).shortening, null);
  r.followUp = r.baseline; r.cancelled = true; assert.equal(roundOutcome(r).verdict, 'incomplete');
});
test('exact two-sided randomisation enumerates tied assignments at k=2, 6 and 10, ignoring zeros only in computation', () => {
  const brute = (ds: number[]) => {
    let n = 0;
    for (let i = 0; i < 2 ** ds.length; i++) {
      const sum = ds.reduce((a, d, j) => a + (i & 2 ** j ? -d : d), 0);
      if (Math.abs(sum) >= Math.abs(ds.reduce((a, b) => a + b))) n++;
    }
    return n / 2 ** ds.length;
  };
  for (const ds of [[-1, -1], [1, 2, -1, 0, 0, 6], [-1, 2, -3, 4, 5, 0, -7, 8, -1, 2]]) assert.equal(signFlipP(ds), brute(ds));
  assert.equal(signFlipP([1, -1]), 1); assert.equal(signFlipP([0, 0]), 1);
  assert.equal(signFlipP([...Array(25).fill(1), ...Array(24).fill(-1)]), 1);
  for (const k of [2, 6, 10]) assert.equal(signFlipP(Array(k).fill(-0.17)), 2 / 2 ** k);
});
test('pool unweighted completed round contrasts, two-sided threshold and the six-round resolution floor', () => {
  const completed = (d: number) => ({ d, verdict: 'unclear' as const });
  const two = pooledOutcome([completed(-1), completed(-0.25), { d: 2, verdict: 'incomplete' }]);
  assert.equal(two.d, -0.625); assert.equal(two.minimumP, 0.5); assert.equal(two.p, 0.5); assert.equal(two.moreRounds, 4);
  assert.equal(two.verdict, 'too-few-rounds'); assert.equal(pooledOutcome([completed(-1)]).d, null);
  const six = Array(6).fill(completed(-1)); assert.equal(pooledOutcome(six).verdict, 'helped');
  assert.equal(pooledOutcome(six).minimumP, 0.03125); assert.equal(pooledOutcome(six).moreRounds, 0);
  assert.equal(pooledOutcome(Array(10).fill(completed(1))).verdict, 'slower');
  assert.equal(pooledOutcome(six.concat(Array(6).fill(completed(1)))).verdict, 'unclear');
});
test('JSON-only replay reproduces multiple round intervals and pooled statistics, including an exact zero', () => {
  const rounds = Array.from({length: 6}, (_, i) => {
    const r = trial(); r.baseline = visit([5, 5], [4, 4]); r.followUp = visit([i ? 4 : 5, i ? 4 : 5], [4, 4]);
    return { ...r, protocol: 'experiment-v1', algorithm: 'splitmix64-v1' };
  });
  const file = { version: 'typeforge-experiment-export-v1', rounds };
  const outcomes = replayExperiment(file);
  const decoded = JSON.parse(JSON.stringify({ ...file, outcomes }));
  assert.deepEqual(replayExperiment(decoded), decoded.outcomes);
  decoded.outcomes.pooled.d = 500;
  assert.deepEqual(replayExperiment(decoded), outcomes);
  assert.throws(() => replayExperiment({ ...file, version: 'future' }));
});
