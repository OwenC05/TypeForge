import type { PairCounts, RunFlag, SentenceFlag } from './engine.ts';
import { stream } from './experiment-random.ts';

export const TARGET = 20;
export type PairNames = readonly [string, string];
export type Allocation = { practised: string; heldBack: string };
export interface Observation {
  passageId: string;
  clean: boolean;
  eligible?: boolean;
  submitted?: boolean;
  currentFormat?: boolean;
  qualityFlags?: SentenceFlag[];
  pairs: Record<string, PairCounts>;
}
export interface VisitEvidence {
  qwerty: boolean;
  qualityFlags: RunFlag[];
  sentences: Observation[];
  correctCharacters: number;
  activeMs: number;
}
export interface RoundEvidence {
  pairs: PairNames;
  seed: string | null;
  allocation: Allocation | null;
  baseline: VisitEvidence | null;
  followUp: VisitEvidence | null;
  extrapolated: boolean;
  window: { opensMs: number; closesMs: number; missedDays: number } | null;
  late: boolean;
  deviations: readonly string[];
  cancelled: boolean;
  exposures?: {
    timings: Record<string, number>;
    drills: Record<string, number>;
    incidentalHeldBackTimings?: number | null;
  } | null;
}

/** Each cell includes the complete sentence crossing 20, then stops independently. */
export function cell(sentences: readonly Observation[], pair: string) {
  const rows: PairCounts[] = [];
  let count = 0, logSum = 0;
  for (const sentence of sentences) {
    const row = sentence.pairs[pair];
    if (!sentence.clean || !row?.count) continue;
    rows.push(row);
    count += row.count;
    logSum += row.logSum;
    if (count >= TARGET) break;
  }
  return { rows, count, mean: count ? logSum / count : null };
}

const shortening = (d: number) => d === 0 ? 0 : -100 * Math.expm1(d);
export type RoundVerdict = 'incomplete' | 'helped' | 'slower' | 'unclear';
export const counted = (visit: VisitEvidence | null): visit is VisitEvidence =>
  !!visit && visit.qwerty && !visit.qualityFlags.length;

function resample(rows: readonly PairCounts[], random: () => number) {
  let sum = 0, count = 0;
  for (let draw = 0; draw < rows.length; draw++) {
    const row = rows[Math.floor(random() * rows.length)];
    sum += row.logSum;
    count += row.count;
  }
  return sum / count;
}

/** Linear interpolation at (n-1)p, after 10,000 independent within-cell sentence bootstraps. */
function bootstrapDraws(cells: ReturnType<typeof cell>[], seed: string) {
  const random = stream(seed, 'bootstrap');
  const values = new Float64Array(10_000);
  for (let i = 0; i < values.length; i++) {
    const [preP, postP, preH, postH] = cells.map(c => resample(c.rows, random));
    values[i] = (postP - preP) - (postH - preH);
  }
  return values;
}

function intervalOf(values: Float64Array): [number, number] {
  values.sort();
  const percentile = (p: number) => {
    const at = (values.length - 1) * p, lo = Math.floor(at);
    return values[lo] + (at - lo) * (values[Math.ceil(at)] - values[lo]);
  };
  return [percentile(0.025), percentile(0.975)];
}

export function roundOutcome(round: RoundEvidence) {
  const { baseline, followUp, allocation, window, extrapolated, late, deviations } = round;
  const [p, h] = allocation ? [allocation.practised, allocation.heldBack] : round.pairs;
  const at = (visit: VisitEvidence | null, pair: string) => cell(counted(visit) ? visit.sentences : [], pair);
  const cells = [at(baseline, p), at(followUp, p), at(baseline, h), at(followUp, h)];
  const [preP, postP, preH, postH] = cells;
  const estimable = allocation && !round.cancelled && cells.every(c => c.count > 0);
  const d = estimable ? (postP.mean! - preP.mean!) - (postH.mean! - preH.mean!) : null;
  const interval = d !== null && round.seed ? intervalOf(bootstrapDraws(cells, round.seed)) : null;
  const verdict: RoundVerdict = !interval || cells.some(c => c.count < TARGET) ? 'incomplete'
    : interval[1] < 0 ? 'helped' : interval[0] > 0 ? 'slower' : 'unclear';
  const wpm = (visit: VisitEvidence) => visit.correctCharacters * 12_000 / visit.activeMs;
  const exposures = round.exposures;
  return { verdict, d, shortening: d === null ? null : shortening(d), interval,
    counts: { baseline: { [p]: preP.count, [h]: preH.count }, followUp: { [p]: postP.count, [h]: postH.count } },
    wpmChange: counted(baseline) && counted(followUp) && baseline.activeMs > 0 && followUp.activeMs > 0
      ? wpm(followUp) - wpm(baseline) : null,
    window, late, extrapolated, deviations, deviated: deviations.length > 0,
    // Earlier v1 exports replay with their original outcome fields.
    ...(exposures?.incidentalHeldBackTimings !== undefined && { exposures: { timings: exposures.timings,
      drills: exposures.drills, incidentalHeldBackTimings: exposures.incidentalHeldBackTimings } }) };
}

/** The same whole-sentence resampling for the equally weighted mean of these
 * completed rounds. Each round keeps its own assignment, seed and four samples. */
export function pooledSentenceRange(rounds: readonly RoundEvidence[]): [number, number] | null {
  const sums = new Float64Array(10_000);
  let count = 0;
  for (const r of rounds) {
    if (!r.seed || !r.allocation || r.cancelled || !counted(r.baseline) || !counted(r.followUp)) continue;
    const { practised, heldBack } = r.allocation;
    const cells = [cell(r.baseline.sentences, practised), cell(r.followUp.sentences, practised),
      cell(r.baseline.sentences, heldBack), cell(r.followUp.sentences, heldBack)];
    if (cells.some(c => c.count < TARGET)) continue;
    const draws = bootstrapDraws(cells, r.seed);
    for (let i = 0; i < sums.length; i++) sums[i] += draws[i];
    count++;
  }
  if (count < 2) return null;
  const [low, high] = intervalOf(sums);
  return [shortening(high / count), shortening(low / count)];
}

/** Count both tails exactly. Scale the input doubles to a common binary unit so tied
 * assignments compare equal regardless of addition order. Whole subtrees whose
 * sums are all inside or outside the observed tail can be counted in one step. */
export function signFlipP(ds: readonly number[]) {
  if (!ds.length || !ds.every(Number.isFinite)) throw new RangeError('Expected finite round contrasts.');
  const bits = new DataView(new ArrayBuffer(8));
  const parts = ds.filter(d => d !== 0).map(d => {
    bits.setFloat64(0, Math.abs(d));
    const word = bits.getBigUint64(0);
    const exponent = word >> 52n;
    const fraction = word & ((1n << 52n) - 1n);
    return { negative: d < 0, mantissa: exponent ? fraction + (1n << 52n) : fraction, shift: exponent || 1n };
  });
  if (!parts.length) return 1;
  const unit = parts.reduce((low, p) => p.shift < low ? p.shift : low, parts[0].shift);
  let positive = 0n, negative = 0n;
  const weights = parts.map(p => {
    const w = p.mantissa << (p.shift - unit);
    if (p.negative) negative += w; else positive += w;
    return w;
  }).sort((a, b) => a < b ? 1 : a > b ? -1 : 0);
  if (positive === negative) return 1;
  // Equal magnitudes give identical subset sums. Count their distinct label
  // assignments with binomial multiplicities (including ties at the threshold).
  const groups: { weight: bigint; n: number; offset: number }[] = [];
  for (const [offset, weight] of weights.entries()) {
    const prior = groups.at(-1);
    if (prior?.weight === weight) prior.n++;
    else groups.push({ weight, n: 1, offset });
  }
  const suffix = Array<bigint>(weights.length + 1).fill(0n);
  for (let i = weights.length - 1; i >= 0; i--) suffix[i] = suffix[i + 1] + weights[i];
  function tail(i: number, room: bigint): bigint {
    if (room < 0n) return 0n;
    if (i === groups.length) return 1n;
    const { weight, n, offset } = groups[i];
    if (suffix[offset] <= room) return 1n << BigInt(weights.length - offset);
    if (n === 1) return tail(i + 1, room) + tail(i + 1, room - weight);
    let assignments = 0n, combinations = 1n;
    for (let take = 0; take <= n && room >= 0n; take++, room -= weight) {
      assignments += combinations * tail(i + 1, room);
      combinations = combinations * BigInt(n - take) / BigInt(take + 1);
    }
    return assignments;
  }
  return 2 * Number(tail(0, positive < negative ? positive : negative)) / 2 ** weights.length;
}

export function pooledOutcome(outcomes: readonly Pick<ReturnType<typeof roundOutcome>, 'd' | 'verdict'>[]) {
  const ds = outcomes.flatMap(r => r.verdict !== 'incomplete' && r.d !== null ? [r.d] : []);
  const k = ds.length, moreRounds = Math.max(0, 6 - k);
  const d = k >= 2 ? ds.reduce((a, b) => a + b, 0) / k : null;
  const p = k >= 2 ? signFlipP(ds) : null;
  const verdict: Exclude<RoundVerdict, 'incomplete'> | 'too-few-rounds' =
    moreRounds ? 'too-few-rounds' : p! > 0.05 ? 'unclear' : d! < 0 ? 'helped' : 'slower';
  return { k, d, shortening: d === null ? null : shortening(d), p,
    minimumP: k ? 2 / 2 ** k : null, moreRounds, verdict };
}
