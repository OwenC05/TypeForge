import { coachSentences } from './coach.ts';
import { selectPairPrompts, wordPassages } from './corpus-v2.ts';
import type { PracticeIntent } from './pattern-stats.ts';
import type { PairCounts, SentenceSummary, SessionResult } from './engine.ts';
import type { SavedSource } from './finite-practice-result.ts';
import { compatibleSettings } from './profile.ts';

type PassageTiming = Pick<SentenceSummary, 'eligible' | 'submitted' | 'pairs'>;

/** Counts and log intervals come from the engine's clean-passage measurements. */
export function observedPairTimes(sentences: readonly PassageTiming[]) {
  const pairs = new Map<string, PairCounts>();
  for (const sentence of sentences) {
    if (!sentence.eligible || !sentence.submitted) continue;
    for (const [pair, stats] of Object.entries(sentence.pairs)) {
      const total = pairs.get(pair) ?? { count: 0, logSum: 0 };
      total.count += stats.count;
      total.logSum += stats.logSum;
      pairs.set(pair, total);
    }
  }
  return pairs;
}

export function intervalLabel(stats: PairCounts) {
  const ms = Math.exp(stats.logSum / stats.count);
  return ms < 1 ? '<1 ms' : `${Math.round(ms)} ms`;
}

export function exampleWords(prompts: readonly string[], pair: string): string[] {
  const words = new Set<string>();
  for (const text of prompts) {
    for (const word of text.split(' ')) {
      if (word.toLowerCase().includes(pair)) words.add(word);
      if (words.size === 3) return [...words];
    }
  }
  return [...words];
}

/** Use the same filtered bank that the actual manual and Suggested blocks load. */
export function exerciseWords(pair: string) {
  return exampleWords(selectPairPrompts(pair, () => 0).map(prompt => prompt.text), pair);
}

export function practiceHref(intent: PracticeIntent): string | undefined {
  if (intent.kind === 'pair') {
    if (exerciseWords(intent.pair).length) return `./index.html?mode=practice&practice=manual&pair=${intent.pair}`;
  } else if (wordPassages(intent.word).length) {
    return `./practice.html?mode=practice&practice=word&word=${intent.word}`;
  }
}

export function ordinaryPairHistory(sources: readonly SessionResult[]) {
  return sources.flatMap(source => {
    // Preserve original prompt order: coachSentences also recognises unmarked legacy timed drills.
    const evidence = coachSentences(source);
    if (!evidence.length) return [];
    return [{ id: source.id, completedAt: source.completedAt, mode: source.mode,
      settings: source.settings, pairs: observedPairTimes(evidence) }];
  }).sort((a, b) => b.completedAt.localeCompare(a.completedAt) || b.id.localeCompare(a.id));
}

export function pairTrend(history: ReturnType<typeof ordinaryPairHistory>, pair: string, after?: SavedSource, bucket?: SessionResult['settings']) {
  const settings = after?.settings ?? bucket ?? history.find(run => run.pairs.has(pair))?.settings ?? history[0]?.settings;
  const sessions = history.filter(run => settings && compatibleSettings(run.settings, settings) &&
    (!after || run.completedAt > after.completedAt));
  return { settings, sessions: sessions.map(run => ({
    id: run.id, completedAt: run.completedAt, mode: run.mode, timing: run.pairs.get(pair),
  })) };
}
