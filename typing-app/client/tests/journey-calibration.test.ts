import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadCoachModel, suggestion, update } from '../src/coach-model.ts';
import { nextJourneyState, type JourneyState } from '../src/journey.ts';

const model = await loadCoachModel();
const common = model.frequency.map((frequency, p) => ({ p, frequency }))
  .sort((a, b) => b.frequency - a.frequency).slice(0, 25);
const totalFrequency = common.reduce((sum, pair) => sum + pair.frequency, 0);

function seeded(seed: number) {
  const uniform = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed + 0.5) / 2 ** 32;
  };
  return {
    integer: (min: number, max: number) => min + Math.floor(uniform() * (max - min + 1)),
    normal: () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform()),
  };
}

type Random = ReturnType<typeof seeded>;

function selectForTypist(random: Random) {
  const counts = new Float64Array(676), logSums = new Float64Array(676), truth = new Float64Array(676);
  const volume = random.integer(120, 550);
  for (const { p, frequency } of common) {
    const n = Math.round(volume * frequency / totalFrequency);
    counts[p] = n;
    truth[p] = Math.sqrt(model.tau2[p]) * random.normal();
    // A Gaussian sum has exactly the distribution of n individual earlier timings.
    logSums[p] = n * (model.a[p] + truth[p]) + Math.sqrt(n * model.sigma2[p]) * random.normal();
  }
  const personal = update(model, { counts, logSums });
  const pair = suggestion(personal, model, counts);
  if (!pair) return null;
  const p = (pair.charCodeAt(0) - 97) * 26 + pair.charCodeAt(1) - 97;
  return {
    before: { count: counts[p], gap: personal.gap[p], variance: personal.variance[p] },
    raw: logSums[p] / counts[p] - personal.expected[p],
    // Compare all later gaps at the same overall typing speed as at selection.
    truth: model.a[p] + truth[p] - personal.expected[p], sigma2: model.sigma2[p], tau2: model.tau2[p],
  };
}

function followUpBlocks(random: Random, sigma2: number) {
  const passages = [{ count: 0, noise: 0 }];
  const checks: { end: number; earlier: number }[] = [];
  let count = 0, noise = 0, earlier = 0;
  while (count < 150) {
    const left = 150 - count;
    const size = left <= 6 ? left : random.integer(2, Math.min(6, left - 2));
    for (let remaining = size; remaining > 0;) {
      const inPassage = random.integer(1, Math.min(3, remaining));
      for (let i = 0; i < inPassage; i++) noise += Math.sqrt(sigma2) * random.normal();
      count += inPassage;
      remaining -= inPassage;
      passages.push({ count, noise });
    }
    // Like replay, truncate at a passage boundary and classify only at a block end.
    while (earlier + 1 < passages.length && passages[earlier + 1].count <= count - 10) earlier++;
    checks.push({ end: passages.length - 1, earlier });
  }
  return { passages, checks };
}

const scenarios = [
  { label: 'No change', gapShrink: 0, timeCut: 0 },
  { label: '15% smaller true log gap', gapShrink: 0.15, timeCut: 0 },
  { label: '25% smaller true log gap', gapShrink: 0.25, timeCut: 0 },
  { label: '15% shorter pair time', gapShrink: 0, timeCut: 0.15 },
  { label: '25% shorter pair time', gapShrink: 0, timeCut: 0.25 },
];

function replay(pick: NonNullable<ReturnType<typeof selectForTypist>>, blocks: ReturnType<typeof followUpBlocks>,
  scenario: typeof scenarios[number]) {
  const { before, raw, sigma2, tau2 } = pick;
  const truth = pick.truth * (1 - scenario.gapShrink) + Math.log1p(-scenario.timeCut);
  const readings = blocks.passages.map(({ count, noise }) => {
    const sum = count * truth + noise;
    // The coach graduation flag uses all ordinary evidence, including the selection history.
    const denominator = sigma2 + (before.count + count) * tau2;
    const posterior = tau2 * (before.count * raw + sum) / denominator;
    return { count, gap: count ? sum / count : null, variance: count ? sigma2 / count : null,
      flagged: posterior - model.COACH_Z * Math.sqrt(tau2 * sigma2 / denominator) > model.GAP };
  });
  let state: JourneyState = 'practising';
  let ever = false, oldEver = false, withdrew = false, immediateWithdrawal = false;
  for (const check of blocks.checks) {
    const now = readings[check.end];
    const earlier = () => readings[check.earlier];
    state = nextJourneyState(state, before, now, earlier);
    if (state === 'caught up') break; // Graduation also took precedence under the original rule.
    if (ever && state === 'practising') withdrew = true;
    if (ever && nextJourneyState('practising', before, now, earlier) === 'practising') immediateWithdrawal = true;
    ever ||= state === 'improving';
    if (now.count >= 20) {
      const drop = raw - now.gap!;
      oldEver ||= drop >= Math.log(1.10) && drop > 1.645 * Math.sqrt(sigma2 / before.count + sigma2 / now.count);
    }
  }
  return { ever, oldEver, withdrew, immediateWithdrawal };
}

test('at most 5% of unchanged journeys ever enter improving across repeated looks through 150 timings', t => {
  const random = seeded(20261205);
  const totals = scenarios.map(() => ({ ever: 0, oldEver: 0, withdrew: 0, immediateWithdrawal: 0 }));
  let selected = 0;
  for (let typist = 0; typist < 12000; typist++) {
    const pick = selectForTypist(random);
    if (!pick) continue;
    selected++;
    const blocks = followUpBlocks(random, pick.sigma2);
    scenarios.forEach((scenario, i) => {
      const outcome = replay(pick, blocks, scenario);
      for (const key of Object.keys(outcome) as (keyof typeof outcome)[]) totals[i][key] += Number(outcome[key]);
    });
  }
  const rate = (n: number, denominator = selected) => (100 * n / denominator).toFixed(2) + '%';
  t.diagnostic(`Seed 20261205; ${selected}/12000 simulated typists selected. Same blocks for every comparison.`);
  t.diagnostic('True change | old ever improving | new ever improving | entrants ever withdrawn (immediate / chosen exit)');
  scenarios.forEach(({ label }, i) => {
    const { oldEver, ever, immediateWithdrawal, withdrew } = totals[i];
    t.diagnostic(`${label} | ${rate(oldEver)} | ${rate(ever)} (${ever}/${selected}) | ${rate(immediateWithdrawal, ever)} / ${rate(withdrew, ever)}`);
  });
  assert.ok(selected > 5000, 'enough flagged journeys to measure a 5% rate');
  assert.ok(totals[0].ever / selected <= 0.05, 'unchanged journeys ever labelled improving');
});
