import type { SentenceSummary, SessionResult } from './engine.ts';
import type { TypingEvidenceV1 } from './typing-evidence.ts';
import { isExperimentCheck } from './experiment-tag.ts';

type PatternSentence = Pick<SentenceSummary, 'promptText' | 'diagnosticsAvailable'> & {
  typingEvidence?: TypingEvidenceV1;
};

/** Projection shared by live results, validated timed history and retired finite practice. */
export type PatternSource = Pick<SessionResult, 'id' | 'mode' | 'qualityFlags' | 'settings' | 'manualDrill' | 'practiceFocus' | 'wordDrill' | 'experiment'> & {
  schemaId?: string;
  sentences: readonly PatternSentence[];
};

export type PracticeIntent = { kind: 'pair'; pair: string } | { kind: 'word'; word: string };

function wordStats(word: string) {
  return {
    word, occurrences: 0, firstPass: { correct: 0, missed: 0, unknown: 0 },
    outcome: { correct: 0, incorrect: 0, unfinished: 0, unknown: 0 },
    edited: 0, repairs: 0, repairedOccurrences: 0, removed: 0, timedRepairs: 0, recoveryMs: 0,
    cleanCount: 0, cleanMs: 0, sessions: new Set<string>(), repairSessions: new Set<string>(),
    /** Sessions where this word was missed on the first pass, repaired or left incorrect. */
    slipSessions: new Set<string>(),
  };
}

function pairCounts() { return { attempts: 0, misses: 0, swaps: 0 }; }
type PairCounts = ReturnType<typeof pairCounts>;

function pairStats(pair: string) {
  return {
    pair, ...pairCounts(), byWord: new Map<string, PairCounts>(), sessions: new Set<string>(),
    missSessions: new Set<string>(), swapSessions: new Set<string>(),
  };
}

export type WordStats = ReturnType<typeof wordStats>;
export type PairStats = ReturnType<typeof pairStats>;
export type ConfusionStats = { expected: string; actual: string; count: number; sessions: Set<string> };
type WordTrace = TypingEvidenceV1['words'][number];

function addWord(stats: WordStats, trace: WordTrace, session: string) {
  stats.occurrences++;
  stats.sessions.add(session);
  stats.firstPass[trace.firstPass]++;
  stats.outcome[trace.outcome]++;
  if (trace.edited) stats.edited++;
  if (trace.cleanMs !== undefined) {
    stats.cleanCount++;
    stats.cleanMs += trace.cleanMs;
  }
  if (trace.repairCount > 0) {
    stats.repairedOccurrences++;
    stats.repairSessions.add(session);
  }
  if (trace.firstPass === 'missed' || trace.repairCount > 0 || trace.outcome === 'incorrect') stats.slipSessions.add(session);
  stats.repairs += trace.repairCount;
  stats.removed += trace.removedCharacters;
  stats.timedRepairs += trace.timedRepairs;
  stats.recoveryMs += trace.recoveryMs;
}

function addPairs(pairs: Map<string, PairStats>, word: string, trace: WordTrace, session: string) {
  const misses = new Set(trace.pairMisses), swaps = new Set(trace.swaps);
  for (const offset of new Set(trace.pairAttempts)) {
    const pair = word.slice(offset, offset + 2).toLowerCase();
    if (offset < 0 || !/^[a-z]{2}$/.test(pair)) continue;
    const stats = pairs.get(pair) ?? pairStats(pair);
    const context = stats.byWord.get(word) ?? pairCounts();
    stats.attempts++;
    context.attempts++;
    stats.sessions.add(session);
    if (misses.has(offset)) {
      stats.misses++;
      context.misses++;
      stats.missSessions.add(session);
      if (swaps.has(offset)) {
        stats.swaps++;
        context.swaps++;
        stats.swapSessions.add(session);
      }
    }
    stats.byWord.set(word, context);
    pairs.set(pair, stats);
  }
}

function tracked(sentence: PatternSentence) {
  return sentence.diagnosticsAvailable && sentence.typingEvidence?.version === 1 ? sentence.typingEvidence : undefined;
}

/** One cohort. Only traced first attempts supply pair denominators, including in unfinished words. */
export function summarizePatterns(sources: readonly PatternSource[]) {
  const words = new Map<string, WordStats>(), pairs = new Map<string, PairStats>();
  const confusions = new Map<string, ConfusionStats>();
  const seen = new Set<string>();
  let passages = 0, trackedPassages = 0;
  for (const source of sources) {
    if (seen.has(source.id)) continue;
    seen.add(source.id);
    for (const sentence of source.sentences) {
      passages++;
      const evidence = tracked(sentence);
      if (!evidence) continue;
      trackedPassages++;
      for (const confusion of evidence.confusions) {
        const key = confusion.expected + confusion.actual;
        const stats = confusions.get(key) ?? { ...confusion, count: 0, sessions: new Set<string>() };
        stats.count += confusion.count;
        stats.sessions.add(source.id);
        confusions.set(key, stats);
      }
      const prompted = sentence.promptText.match(source.settings.text ? /\S+/g : /[a-z]+/g) ?? [];
      for (const trace of evidence.words) {
        const word = prompted[trace.index];
        if (!word) continue;
        const stats = words.get(word) ?? wordStats(word);
        addWord(stats, trace, source.id);
        addPairs(pairs, word, trace, source.id);
        words.set(word, stats);
      }
    }
  }
  return {
    sessions: seen.size, passages, trackedPassages,
    words: [...words.values()].sort((a, b) => b.repairedOccurrences - a.repairedOccurrences ||
      b.firstPass.missed - a.firstPass.missed || b.occurrences - a.occurrences || a.word.localeCompare(b.word)),
    pairs: [...pairs.values()].sort((a, b) => b.misses - a.misses || b.swaps - a.swaps ||
      b.attempts - a.attempts || a.pair.localeCompare(b.pair)),
    confusions: [...confusions.values()].sort((a, b) => b.count - a.count ||
      a.expected.localeCompare(b.expected) || a.actual.localeCompare(b.actual)),
  };
}

export type PatternSummary = ReturnType<typeof summarizePatterns>;

/** Display policy: repeated word occurrences or a missed pair with repeated exposure in two words. */
export function wordPracticeIntent(stats: WordStats): PracticeIntent | undefined {
  if (stats.repairedOccurrences >= 2 || stats.firstPass.missed >= 2) return { kind: 'word', word: stats.word };
}

export function pairPracticeIntent(stats: PairStats): PracticeIntent | undefined {
  const supportedWords = [...stats.byWord.values()].filter(row => row.attempts >= 2 && row.misses > 0);
  if (supportedWords.length >= 2) return { kind: 'pair', pair: stats.pair };
}

export function isPatternDrill(source: PatternSource, additionalDrill?: (source: PatternSource) => boolean) {
  return !!(source.schemaId || source.manualDrill || source.practiceFocus || source.wordDrill || additionalDrill?.(source));
}

export const RECENT_PATTERN_SESSIONS = 20;

/** Pass the same newest-first validated rows that Progress reads. A missing trace never adds zeroes. */
export function recentPatterns(rows: readonly PatternSource[], additionalDrill?: (source: PatternSource) => boolean) {
  const ordinary: PatternSource[] = [], drills: PatternSource[] = [];
  const seen = new Set<string>();
  let unavailable = 0, excluded = 0, hasOlder = false;
  for (const source of rows) {
    if (source.settings.text || isExperimentCheck(source) || seen.has(source.id)) continue;
    if (seen.size === RECENT_PATTERN_SESSIONS) { hasOlder = true; break; }
    seen.add(source.id);
    if (!source.sentences.some(tracked)) { unavailable++; continue; }
    if (source.qualityFlags.length || !source.settings.qwerty) { excluded++; continue; }
    (isPatternDrill(source, additionalDrill) ? drills : ordinary).push(source);
  }
  return {
    checked: seen.size, hasOlder, unavailable, excluded,
    ordinary: summarizePatterns(ordinary), drills: summarizePatterns(drills),
  };
}
