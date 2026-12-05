import { coachSentences, HISTORY_LIMIT } from './coach.ts';
import { hasCurrentPairs } from './coach-pair-format.ts';
import { foldCoachHistory, update } from './coach-model.ts';
import { isFiniteSource, type SavedSource } from './finite-practice-result.ts';

type Model = Parameters<typeof update>[0];
export type Cursor = Pick<SavedSource, 'completedAt' | 'id'>;
type Sentence = ReturnType<typeof coachSentences>[number];
type Sample = Sentence & { block: number; date: string };
export type JourneyBlock = Cursor & { suggested?: string; manual?: string; sentences: Sentence[] };
export type JourneyState = 'practising' | 'improving' | 'caught up';
export interface Reading { count: number; gap: number | null; variance: number | null; outside?: boolean }
interface FollowUp extends Reading { flagged: boolean }
export interface Journey {
  pair: string;
  start: Cursor;
  end?: Cursor;
  before: Reading;
  after: Reading;
  state: JourneyState;
  suggested: number;
  manual: number;
  days: { date: string; count: number; gap: number }[];
  windowFull: boolean;
}

/** IndexedDB orders the two string keys by code unit, including UUIDs tied on time. */
export function compareCursor(a: Cursor, b: Cursor) {
  if (a.completedAt !== b.completedAt) return a.completedAt < b.completedAt ? -1 : 1;
  return a.id === b.id ? 0 : a.id < b.id ? -1 : 1;
}

export function journeyBlock(source: SavedSource, savedOrder?: readonly unknown[]): JourneyBlock {
  const { completedAt, id } = source;
  if (isFiniteSource(source)) return { completedAt, id, suggested: source.plan.pair, sentences: [] };
  return { completedAt, id, suggested: source.practiceFocus?.pair, manual: source.manualDrill?.pair,
    sentences: coachSentences(source, savedOrder) };
}

/** The storage projection can remove obsolete rows; keep their prompt order for legacy drill recognition. */
export function keepJourneySentence(originals: WeakMap<object, readonly unknown[]>) {
  return (sentence: unknown, _index?: number, saved?: unknown[]) => {
    if (!hasCurrentPairs(sentence)) return false;
    if (saved) originals.set(sentence, saved);
    return true;
  };
}

const indexOfPair = (pair: string) => (pair.charCodeAt(0) - 97) * 26 + pair.charCodeAt(1) - 97;
function windowStats(model: Model, sentences: readonly Sentence[]) {
  const history = foldCoachHistory(sentences);
  const { expected, gap, variance, speed } = update(model, history);
  const outside = speed < model.low || speed > model.high;
  return {
    baseline(p: number): Reading {
      const count = history.counts[p];
      return { count, gap: count >= model.MIN_COUNT ? gap[p] : null, variance: variance[p], outside };
    },
    raw(p: number): Reading {
      const count = history.counts[p];
      return { count, gap: count ? history.logSums[p] / count - expected[p] : null,
        variance: count ? model.sigma2[p] / count : null, outside };
    },
    flagged: (p: number) => history.counts[p] >= model.MIN_COUNT && gap[p] - model.COACH_Z * Math.sqrt(variance[p]) > model.GAP,
  };
}

function atExpected(reading: Reading) {
  return reading.count >= 40 && reading.gap !== null && reading.gap <= Math.log(1.10);
}

/** A positive difference means less time relative to expected at the typist's speed. */
export function journeyDifference(before: Reading, after: Reading) {
  if (before.gap === null || before.variance === null || after.gap === null || after.variance === null) return null;
  return { drop: before.gap - after.gap, se: Math.sqrt(before.variance + after.variance) };
}

function supportsImprovement(before: Reading, after: Reading, z: number) {
  if (after.count < 20) return false;
  const difference = journeyDifference(before, after);
  return difference !== null && difference.drop >= Math.log(1.10) && difference.drop > z * difference.se;
}

/** The calibration test replays this same decision after every ordinary block. */
export function nextJourneyState(state: JourneyState, before: Reading, now: FollowUp,
  withoutNewest: (wholeLastBlock?: boolean) => FollowUp): JourneyState {
  if (state === 'caught up') return state;
  const canGraduate = atExpected(now) && !now.flagged;
  // Calibrated through 150 later timings, with a look after every block.
  const canEnter = state === 'practising' && supportsImprovement(before, now, 2);
  if (canGraduate || canEnter) {
    const earlier = withoutNewest();
    if (canGraduate && atExpected(earlier) && !earlier.flagged) return 'caught up';
    if (canEnter && supportsImprovement(before, earlier, 2)) return 'improving';
  }
  // Withdraw only when both windows miss the weaker 95% test or the minimum change.
  // Even an unusually long, noisy block cannot overturn the verdict by itself.
  if (state === 'improving' && now.count >= 20) {
    if (supportsImprovement(before, now, 1.645)) return 'improving';
    const earlier = withoutNewest(true);
    if (earlier.count < 20 || supportsImprovement(before, earlier, 1.645)) return 'improving';
  }
  return 'practising';
}

function classify(model: Model, journey: Journey, after: Sample[], coach: Sample[], coachStats: ReturnType<typeof windowStats>) {
  const p = indexOfPair(journey.pair);
  const now = (after === coach ? coachStats : windowStats(model, after)).raw(p);
  const state = nextJourneyState(journey.state, journey.before, { ...now, flagged: coachStats.flagged(p) }, wholeLastBlock => {
    let keep = after.length, removed = 0;
    let newestPairBlock: number | undefined;
    while (keep > 0 && removed < 10) {
      const sentence = after[--keep];
      const count = sentence.pairs[journey.pair]?.count ?? 0;
      if (count) newestPairBlock ??= sentence.block;
      removed += count;
    }
    if (wholeLastBlock) while (keep > 0 && after[keep - 1].block === newestPairBlock) keep--;
    const earlier = windowStats(model, after.slice(0, keep));
    const earlierCoach = after === coach ? earlier : windowStats(model, coach.slice(0, coach.length - after.length + keep));
    return { ...earlier.raw(p), flagged: earlierCoach.flagged(p) };
  });
  journey.after = now;
  return state;
}

function dayReadings(model: Model, pair: string, samples: Sample[]) {
  const groups = new Map<string, Sample[]>();
  for (const sample of samples) {
    const key = new Date(sample.date).toDateString();
    const group = groups.get(key);
    if (group) group.push(sample); else groups.set(key, [sample]);
  }
  return [...groups.values()].flatMap(group => {
    const { count, gap } = windowStats(model, group).raw(indexOfPair(pair));
    return count >= 2 && gap !== null ? [{ date: group[0].date, count, gap }] : [];
  });
}

/** Replay completions in cursor order. The optional result is included exactly once, even before it saves. */
export function pairJourneys(model: Model, history: readonly JourneyBlock[], result?: JourneyBlock): Journey[] {
  const blocks = (result ? history.filter(block => compareCursor(block, result) < 0).concat(result) : [...history]).sort(compareCursor);
  const journeys: Journey[] = [];
  const active = new Map<string, { journey: Journey; startBlock: number }>();
  let recent: Sample[] = [];
  const afterStart = (start: number) => recent[0]?.block > start ? recent : recent.filter(s => s.block > start);
  for (const [index, block] of blocks.entries()) {
    const cursor = { completedAt: block.completedAt, id: block.id };
    const pair = block.suggested;
    if (pair && !active.has(pair)) {
      // Same eligible passages, HISTORY_LIMIT, fold and posterior as Suggested at selection.
      const before = windowStats(model, recent).baseline(indexOfPair(pair));
      const journey: Journey = { pair, start: cursor, before, after: { count: 0, gap: null, variance: null },
        suggested: 0, manual: 0, state: 'practising', days: [], windowFull: false };
      journeys.push(journey);
      active.set(pair, { journey, startBlock: index });
    }
    if (pair) active.get(pair)!.journey.suggested++;
    if (block.manual && active.has(block.manual)) active.get(block.manual)!.journey.manual++;
    if (!block.sentences.length) continue;
    recent = recent.concat(block.sentences.map(s => ({ ...s, date: block.completedAt, block: index }))).slice(-HISTORY_LIMIT);
    if (!active.size) continue;
    const current = windowStats(model, recent);
    for (const [name, { journey, startBlock }] of active) {
      const after = afterStart(startBlock);
      journey.state = classify(model, journey, after, recent, current);
      journey.windowFull = after.length === HISTORY_LIMIT;
      if (journey.state === 'caught up') {
        journey.end = cursor;
        journey.days = dayReadings(model, name, after);
        active.delete(name);
      }
    }
  }
  for (const { journey, startBlock } of active.values()) journey.days = dayReadings(model, journey.pair, afterStart(startBlock));
  return journeys.reverse();
}
