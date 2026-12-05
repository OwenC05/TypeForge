import type { SentenceSummary } from './engine.ts';

export function hasCurrentPairs(sentence: unknown): sentence is { pairs: SentenceSummary['pairs'] } {
  if (!sentence || typeof sentence !== 'object' || !('pairs' in sentence)) return false;
  const { pairs } = sentence;
  return !!pairs && typeof pairs === 'object' && !Array.isArray(pairs) && Object.entries(pairs).every(([pair, stats]) =>
    /^[a-z]{2}$/.test(pair) && stats && typeof stats === 'object' && Object.keys(stats).length === 2 && Number.isSafeInteger(stats.count) && stats.count > 0 && Number.isFinite(stats.logSum));
}
