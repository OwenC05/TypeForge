import test from 'node:test';
import assert from 'node:assert/strict';
import { pairPracticeIntent, recentPatterns, RECENT_PATTERN_SESSIONS, summarizePatterns, wordPracticeIntent } from '../src/pattern-stats.ts';
import { passage, patternRuns, run, word } from './fixtures/patterns.ts';

test('word outcomes, repair episodes and timing each keep their own denominator', () => {
  const sources = patternRuns();
  const summary = summarizePatterns([...sources, sources[0]!]);
  assert.equal(summary.sessions, 2);
  assert.equal(summary.trackedPassages, 3);
  const because = summary.words.find(w => w.word === 'because')!;
  assert.equal(because.occurrences, 4);
  assert.deepEqual(because.firstPass, { correct: 2, missed: 2, unknown: 0 });
  assert.deepEqual(because.outcome, { correct: 3, incorrect: 1, unfinished: 0, unknown: 0 });
  assert.equal(because.edited, 2);
  assert.equal(because.repairedOccurrences, 2);
  assert.equal(because.repairs, 3);
  assert.equal(because.removed, 5);
  assert.equal(because.repairSessions.size, 2);
  assert.equal(because.recoveryMs / because.timedRepairs, 300);
  assert.equal(because.cleanMs / because.cleanCount, 650);
  assert.deepEqual(wordPracticeIntent(because), { kind: 'word', word: 'because' });
  const before = summary.words.find(w => w.word === 'before')!;
  assert.deepEqual(before.firstPass, { correct: 1, missed: 0, unknown: 1 });
  assert.deepEqual(before.outcome, { correct: 1, incorrect: 0, unfinished: 1, unknown: 0 });
});

test('context counts partition the pair denominator, and a reversal is one of the misses', () => {
  const summary = summarizePatterns(patternRuns());
  const be = summary.pairs.find(row => row.pair === 'be')!;
  assert.equal(be.attempts, 6);
  assert.equal(be.misses, 3);
  assert.equal(be.swaps, 1);
  assert.deepEqual(be.byWord.get('because'), { attempts: 4, misses: 2, swaps: 1 });
  assert.deepEqual(be.byWord.get('before'), { attempts: 2, misses: 1, swaps: 0 });
  assert.equal(be.sessions.size, 2);
  assert.equal(be.missSessions.size, 2);
  assert.equal(be.swapSessions.size, 1);
  assert.deepEqual(pairPracticeIntent(be), { kind: 'pair', pair: 'be' });
  assert.equal(summary.confusions[0]?.count, 3);
  assert.equal(summary.confusions[0]?.sessions.size, 2);
});

test('an erased single wrong key can support a confusion alone, and edits alone do not score a miss', () => {
  const summary = summarizePatterns([run('s', [
    passage('because be', [
      word(0, { firstPass: 'unknown', outcome: 'unfinished', edited: true, repairCount: 1, removedCharacters: 1 }),
    ], [{ expected: 'b', actual: 'e', count: 1 }]),
    passage('a', [word(0, { edited: true })], [{ expected: ' ', actual: 'a', count: 1 }]),
  ])]);
  assert.equal(summary.pairs.length, 0);
  assert.equal(summary.words.length, 2);
  assert.equal(summary.confusions.length, 2);
  const a = summary.words.find(w => w.word === 'a')!;
  assert.equal(a.firstPass.correct, 1);
  assert.equal(a.edited, 1);
  assert.equal(a.repairs, 0);
  assert.equal(a.cleanCount, 0);
});

test('separate within-word offsets and repeated words count individually, even in one session', () => {
  const letters = word(0, { firstPass: 'missed', pairAttempts: [0, 1, 2], pairMisses: [0, 1] });
  const summary = summarizePatterns([run('s', [
    passage('aaaa aaaa', [letters, { ...letters, index: 1 }]), passage('aaaa', [letters]),
  ])]);
  assert.equal(summary.words[0]?.occurrences, 3);
  assert.equal(summary.pairs.length, 1);
  const aa = summary.pairs[0]!;
  assert.equal(aa.attempts, 9);
  assert.equal(aa.misses, 6);
  assert.equal(aa.swaps, 0);
  assert.equal(aa.missSessions.size, 1);
  assert.equal(pairPracticeIntent(aa), undefined);
});

test('missing, unavailable and empty V1 evidence never reconstruct the final response', () => {
  const old = { promptText: 'because', response: 'ebcause', diagnosticsAvailable: true };
  const disabled = { ...passage('before', [word(0)]), diagnosticsAvailable: false };
  const summary = summarizePatterns([run('s', [old, disabled, passage('here', [])])]);
  assert.equal(summary.trackedPassages, 1);
  assert.equal(summary.passages, 3);
  assert.deepEqual(summary.words, []);
  assert.deepEqual(summary.pairs, []);
  assert.deepEqual(summary.confusions, []);
  const clean = summarizePatterns([run('s', [passage('be', [word(0, { pairAttempts: [0], cleanMs: 100 })])])]);
  assert.equal(clean.pairs[0]!.attempts, 1);
  assert.equal(clean.pairs[0]!.misses, 0);
  assert.equal(clean.words[0]!.repairs, 0);
  assert.equal(wordPracticeIntent(clean.words[0]!), undefined);
});

test('a cluster of repairs on one occurrence or a singly exposed second word does not produce a drill', () => {
  const repair = word(0, { firstPass: 'missed', edited: true, pairAttempts: [0], pairMisses: [0], repairCount: 3, removedCharacters: 5 });
  const summary = summarizePatterns([run('s', [passage('because before', [repair, { ...repair, index: 1 }])])]);
  assert.equal(pairPracticeIntent(summary.pairs[0]!), undefined);
  assert.equal(wordPracticeIntent(summary.words[0]!), undefined);
  assert.equal(summary.words[0]!.timedRepairs, 0);
  assert.equal(summary.pairs[0]!.missSessions.size, 1);
});

test('recent ordinary and selected sessions stay separate across drill types and source deletion', () => {
  const [ordinary, assessment] = patternRuns();
  const manual = { ...ordinary!, id: 'manual', manualDrill: { source: 'manual', pair: 'be' } } as const;
  const suggested = { ...ordinary!, id: 'suggested', practiceFocus: { source: 'model', pair: 'be' } } as const;
  const focusedWord = { ...assessment!, id: 'word', mode: 'practice', wordDrill: { word: 'because' } } as const;
  const old = run('legacy', [{ promptText: 'because', diagnosticsAvailable: true }]);
  const flagged = { ...assessment!, id: 'flagged', qualityFlags: ['interrupted' as const] };
  const unsupported = { ...ordinary!, id: 'layout', settings: { ...ordinary!.settings, qwerty: false } };
  const sources = [ordinary!, assessment!, manual, manual, suggested, focusedWord, old, flagged, unsupported];
  const additional = (row: object) => 'wordDrill' in row;
  const history = recentPatterns(sources, additional);
  assert.equal(history.checked, 8);
  assert.equal(history.ordinary.sessions, 2);
  assert.equal(history.drills.sessions, 3);
  assert.equal(history.unavailable, 1);
  assert.equal(history.excluded, 2);
  const after = recentPatterns(sources.filter(row => row.id !== 'recent'), additional);
  assert.equal(after.ordinary.sessions, 1);
  assert.equal(after.ordinary.pairs.find(p => p.pair === 'be')!.swaps, 0);
  assert.equal(after.drills.pairs.find(p => p.pair === 'be')!.swaps, 2);
});

test('the recent window counts distinct newest sessions, including unavailable sessions', () => {
  const records = Array.from({ length: RECENT_PATTERN_SESSIONS }, (_, i) => run(String(i), []));
  const history = recentPatterns([records[0]!, ...records, ...patternRuns()]);
  assert.equal(history.checked, RECENT_PATTERN_SESSIONS);
  assert.equal(history.hasOlder, true);
  assert.equal(history.unavailable, RECENT_PATTERN_SESSIONS);
  assert.equal(history.ordinary.words.length, 0);
  assert.equal(recentPatterns([...records, records[0]!]).hasOlder, false);
});
