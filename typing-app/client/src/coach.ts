import { hasCurrentPairs } from './coach-pair-format.ts';
import { isExperimentCheck } from './experiment-tag.ts';
import { foldCoachHistory, laterMeanRange, loadCoachModel, suggestion, update } from './coach-model.ts';
import type { SentenceSummary, SessionResult } from './engine.ts';
import { listResultsPage, suggestedExclusions } from './storage.ts';

export const HISTORY_LIMIT = 200;
export const FIT_WINDOW = 20;
export const FIT_MIN_SENTENCES = 8;
export const FIT_THRESHOLD = 0.70;

// Timed-out Suggested plans from typing-app/client/src/coach-catalogue.json at 9b2a660.
const LEGACY_SUGGESTED_PLANS = Object.freeze([
  '003 019 048 013 078 028 001 036 054 002 047 074',
  '007 012 058 079 042 022 045 032 037 039 054 047',
  '041 063 075 015 027 028 003 010 026 056 034 007',
  '002 072 053 003 036 054 034 047 074 077 058 062',
].map(plan => Object.freeze(plan.split(' ').map(number => `practice-${number}`))));

type Evidence = Pick<SentenceSummary, 'submitted' | 'eligible' | 'pairs'> & { mode?: SessionResult['mode'] };
type Model = Awaited<ReturnType<typeof loadCoachModel>>;
type ResultCursor = Pick<SessionResult, 'completedAt' | 'id'>;

export function legacySuggestedPair(sentences: readonly unknown[]): string | undefined {
  if (!sentences.length) return;
  const index = LEGACY_SUGGESTED_PLANS.findIndex(plan => {
    if (sentences.length > plan.length) return false;
    for (const [index, sentence] of sentences.entries()) {
      if (!sentence || typeof sentence !== 'object' || !('promptId' in sentence) || sentence.promptId !== plan[index]) return false;
    }
    return true;
  });
  return ['he', 'in', 'le', 'th'][index];
}

export function coachSentences(source: SessionResult, savedSentences: readonly unknown[] = source.sentences): Evidence[] {
  if (isExperimentCheck(source) || source.settings.text || !source.settings.qwerty || source.qualityFlags.length || source.practiceFocus || source.manualDrill || source.wordDrill) return [];
  if (source.mode === 'practice' && !('schemaId' in source) && legacySuggestedPair(savedSentences)) return [];
  return source.sentences.filter(s => s.eligible && s.submitted && hasCurrentPairs(s))
    .map(({ eligible, submitted, pairs }) => ({ eligible, submitted, pairs }));
}

export function evaluateCoach(model: Model, sentences: readonly Evidence[], exclude: readonly string[] = []) {
  const recent = sentences.slice(-HISTORY_LIMIT);
  const history = foldCoachHistory(recent);
  const state = update(model, history);
  let checks = 0, inside = 0, checkedSentences = 0;
  // Only the latest checked sentences affect coverage. Each prediction sees strictly earlier evidence.
  const checkIndices: number[] = [];
  for (let i = sentences.length - 1; i > 0 && checkIndices.length < FIT_WINDOW; i--) {
    if (Object.keys(sentences[i]!.pairs).length) checkIndices.push(i);
  }
  for (const i of checkIndices.reverse()) {
    const prior = update(model, foldCoachHistory(sentences.slice(Math.max(0, i - HISTORY_LIMIT), i)));
    for (const [pair, { count, logSum }] of Object.entries(sentences[i]!.pairs)) {
      const [low, high] = laterMeanRange(model, prior, pair, count);
      const mean = logSum / count;
      inside += Number(low <= mean && mean <= high);
      checks++;
    }
    checkedSentences++;
  }
  const coverage = checks ? inside / checks : null;
  const stopped = checkedSentences >= FIT_MIN_SENTENCES && coverage !== null && coverage < FIT_THRESHOLD;
  const pair = stopped ? null : suggestion(state, model, history.counts, exclude);
  const personalGap = (index: number) => ({
    pair: String.fromCharCode(97 + Math.floor(index / 26), 97 + index % 26),
    gap: state.gap[index]!, count: history.counts[index]!,
  });
  const observedPairs = Array.from(history.counts, (_, index) => personalGap(index)).filter(g => g.count > 0);
  const gaps = observedPairs
    .filter(g => g.count >= 2 && g.gap > 0 && !exclude.includes(g.pair)).sort((a, b) => b.gap - a.gap).slice(0, 3);
  const speed = history.counts.some(n => n > 0) ? state.speed : null;
  const outside = speed !== null && (speed < model.low || speed > model.high);
  return {
    hasEvidence: sentences.length > 0, hasSetAsidePairs: exclude.length > 0, speed, outside,
    pairTiming(pair: string) {
      if (speed === null || !/^[a-z]{2}$/.test(pair)) return null;
      const p = (pair.charCodeAt(0) - 97) * 26 + pair.charCodeAt(1) - 97;
      const count = history.counts[p]!;
      const modes = new Set(recent.filter(s => s.eligible && s.submitted && s.pairs[pair]).map(s => s.mode ?? 'practice'));
      const from = modes.size === 2 ? 'General practice and assessments' : modes.has('assessment') ? 'assessments' : 'General practice';
      return { usual: count ? { count, logSum: history.logSums[p]!, from } : null, typicalMs: Math.exp(state.expected[p]!), outside };
    },
    focus: pair ? personalGap((pair.charCodeAt(0) - 97) * 26 + pair.charCodeAt(1) - 97) : null,
    cleanPassages: Math.min(sentences.length, HISTORY_LIMIT), observedPairs,
    gaps, fit: { inside, checks, sentences: checkedSentences, coverage, stopped },
  };
}

export type CoachReadout = ReturnType<typeof evaluateCoach>;

export async function readCoach(signal?: AbortSignal, before: ResultCursor | null = null, readPage = listResultsPage, exclude: readonly string[] = []): Promise<CoachReadout> {
  const model = await loadCoachModel();
  const newestFirst: Evidence[] = [];
  const savedOrders = new WeakMap<object, readonly unknown[]>();
  // The history reader's Array predicate sees the saved order before it drops obsolete timing rows.
  const keepSentence = (sentence: unknown, _index?: number, saved?: unknown[]) => {
    if (!hasCurrentPairs(sentence)) return false;
    if (saved) savedOrders.set(sentence, saved);
    return true;
  };
  let checked = 0, prior = 0;
  let cursor = before;
  // Keep enough warm-up for even the oldest of the 20 fit checks. Empty pair maps
  // occupy an evidence sentence but supply no check.
  while (prior < HISTORY_LIMIT) {
    signal?.throwIfAborted();
    const page = await readPage(cursor, 100, keepSentence);
    for (const result of page) {
      const [first] = result.sentences;
      if (!first) continue;
      for (const sentence of coachSentences(result, savedOrders.get(first)).reverse()) {
        newestFirst.push({ ...sentence, mode: result.mode });
        if (checked < FIT_WINDOW) checked += Number(Object.keys(sentence.pairs).length > 0);
        else prior++;
        if (prior === HISTORY_LIMIT) break;
      }
      if (prior === HISTORY_LIMIT) break;
    }
    if (page.length < 100) break;
    const last = page.at(-1)!;
    cursor = { completedAt: last.completedAt, id: last.id };
  }
  signal?.throwIfAborted();
  return evaluateCoach(model, newestFirst.reverse(), exclude);
}

/** Read the current issuable focus. Fit and all other evidence still see the original history. */
export async function readSuggestedCoach(signal?: AbortSignal) {
  return readCoach(signal, null, listResultsPage, await suggestedExclusions());
}
