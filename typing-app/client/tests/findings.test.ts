import test from 'node:test';
import assert from 'node:assert/strict';
import type { SentenceSummary } from '../src/engine.ts';
import { runFindings } from '../src/findings.ts';
import { summarizePatterns, type PracticeIntent } from '../src/pattern-stats.ts';
import { summarizeResultKeys } from '../src/result-keys.ts';
import { passage, patternRuns, run, word } from './fixtures/patterns.ts';

const counts = (firstAttempts: number, firstErrors: number) => ({ firstAttempts, firstErrors, attempts: firstAttempts, correct: firstAttempts - firstErrors });
function keys(letters: Record<string, [number, number]>, diagnosticsAvailable = true) {
  const sentence = { diagnosticsAvailable, eligible: false, pairs: {},
    keys: Object.fromEntries(Object.entries(letters).map(([key, [n, missed]]) => [key, counts(n, missed)])) } as unknown as SentenceSummary;
  return summarizeResultKeys({ settings: { qwerty: true }, sentences: [sentence] });
}
const href = (intent: PracticeIntent) => intent.kind === 'word' ? `./index.html?practice=word&word=${intent.word}` : undefined;

test('one run lists the observed reversal, the most-missed key and the repaired word, in that order', () => {
  const [recent] = patternRuns();
  const findings = runFindings(keys({ e: [20, 2], b: [6, 0] }), summarizePatterns([recent!]), href);
  assert.deepEqual(findings, [
    { subject: 'be', detail: 'typed “eb” instead, in “because”' },
    { subject: 'E', detail: 'missed 2 of 20 first tries (10%)' },
    { subject: '1 word', count: true, detail: 'repaired after a slip: “because”' },
  ]);
});

test('a word that qualifies for practice leads, with its exercise link, and is not repeated as a repair', () => {
  const findings = runFindings(keys({ b: [10, 3], e: [40, 1] }), summarizePatterns(patternRuns()), href);
  assert.equal(findings.length, 3);
  assert.deepEqual(findings[0], { subject: 'because', detail: 'repaired on 2 of 4 tries',
    action: { label: 'practise', href: './index.html?practice=word&word=because', name: 'Practise “because”' } });
  assert.equal(findings[1]!.subject, 'be');
  // The aligned substitution for the key is quoted only when it repeats.
  assert.deepEqual(findings[2], { subject: 'B', detail: 'missed 3 of 10 first tries (30%), typed “e” each time' });
  assert.equal(runFindings(keys({ b: [10, 3] }), summarizePatterns(patternRuns()), undefined, 1)[0]!.action, undefined);
});

test('an unfinished repair is not reported as repaired, and a repaired word still left wrong is named as wrong', () => {
  const words = run('u', [passage('cat dog', [
    word(0, { firstPass: 'unknown', outcome: 'unfinished', edited: true, repairCount: 1, removedCharacters: 1 }),
    word(1, { firstPass: 'missed', outcome: 'incorrect', edited: true, repairCount: 1, removedCharacters: 1, pairAttempts: [0], pairMisses: [0] }),
  ])]);
  assert.deepEqual(runFindings(keys({}), summarizePatterns([words])), [{ subject: '1 word', count: true, detail: 'left with a mistake: “dog”' }]);
});

test('a key with few observations is marked and ranks after words left wrong, and a clean or untracked run has no findings', () => {
  const wrong = run('w', [passage('cat dog', [word(0, { firstPass: 'missed', outcome: 'incorrect', pairAttempts: [0], pairMisses: [0] }), word(1)])]);
  assert.deepEqual(runFindings(keys({ c: [2, 1] }), summarizePatterns([wrong])), [
    { subject: '1 word', count: true, detail: 'left with a mistake: “cat”' },
    { subject: 'C', detail: 'missed 1 of 2 first tries (50%) · few tries' },
  ]);
  const clean = run('c', [passage('cat', [word(0, { pairAttempts: [0, 1], cleanMs: 200 })])]);
  assert.deepEqual(runFindings(keys({ c: [1, 0], a: [1, 0], t: [1, 0] }), summarizePatterns([clean])), []);
  assert.deepEqual(runFindings(keys({ c: [4, 2] }, false), null), []);
  assert.deepEqual(runFindings(keys({ c: [4, 2] }), null).map(f => f.subject), ['C']);
});

test('long word lists are shortened with a remainder count', () => {
  const missed = (index: number) => word(index, { firstPass: 'missed', edited: true, repairCount: 1, pairAttempts: [0], pairMisses: [0] });
  const source = run('r', [passage('ab cd ef gh', [missed(0), missed(1), missed(2), missed(3)])]);
  const [only] = runFindings(keys({}), summarizePatterns([source]));
  assert.deepEqual(only, { subject: '4 words', count: true, detail: 'repaired after a slip: “ab”, “cd”, “ef” and 1 more' });
});
