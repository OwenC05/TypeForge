import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CoachReadout } from '../src/coach.ts';
import { bindSeparators, generalReason, manualReason, suggestedReadiness } from '../src/practice-copy.ts';
import { targetHint, targetPositions } from '../src/passage-target.ts';

const ou = { pair: 'ou', gap: Math.log(2.2), count: 15 };
test('stage and result labels may wrap after each separator', () => {
  assert.equal(bindSeparators('Pair practice · ou · 30 s · complete'), 'Pair practice\u00a0· ou\u00a0· 30 s\u00a0· complete');
});
const readout = (changes: Partial<CoachReadout> = {}): CoachReadout => ({
  cleanPassages: 0, hasEvidence: false, hasSetAsidePairs: false, focus: null, gaps: [], observedPairs: [], speed: null, outside: false, pairTiming: () => null,
  fit: { inside: 0, checks: 0, sentences: 0, stopped: false, coverage: null }, ...changes,
});

test('Suggested distinguishes no evidence, an inconclusive gap and a long history with no clear pair', () => {
  assert.equal(suggestedReadiness(readout()).state, 'empty');
  assert.match(suggestedReadiness(readout(), true).why, /physical QWERTY keyboard/);
  const evidence = { hasEvidence: true, gaps: [{ ...ou, gap: Math.log(1.0999), count: 2 }] };
  assert.equal(suggestedReadiness(readout({ ...evidence, cleanPassages: 99 })).state, 'building');
  assert.equal(suggestedReadiness(readout({ ...evidence, cleanPassages: 100 })).state, 'settled');
  assert.match(suggestedReadiness(readout({ ...evidence, cleanPassages: 1 })).why, /1 clean passage and/);
  assert.match(suggestedReadiness(readout({ ...evidence, cleanPassages: 200 })).why, /200\+ clean passages/);
  assert.doesNotMatch(suggestedReadiness(readout(evidence), true).why, /keyboard/);
  const watch = suggestedReadiness(readout({ hasEvidence: true, cleanPassages: 6, gaps: [{ ...ou, gap: Math.log(1.1), count: 3 }] }));
  assert.equal(watch.state, 'watching');
  assert.equal(watch.why, "From 6 clean passages, ou may take you longer than expected (3 timings). Suggested only names a pair when it's confident, so keep typing General practice.");
  const waiting = suggestedReadiness(readout({ ...evidence, hasSetAsidePairs: true }));
  assert.equal(waiting.slot, 'Suggested is watching your other pairs. This block is General.');
});

test('the issued focus takes precedence over a watched gap and poor fit takes precedence over both', () => {
  const coach = readout({ hasEvidence: true, cleanPassages: 140, focus: ou, gaps: [{ ...ou, pair: 'th' }] });
  assert.equal(suggestedReadiness(coach).slot, 'Your ou takes about 2.2× as long as expected at your speed.');
  assert.equal(suggestedReadiness(coach).why, 'Your ou takes about 2.2× as long as expected at your speed (15 timings). These passages repeat it.');
  const paused = suggestedReadiness({ ...coach, fit: { inside: 77, checks: 120, sentences: 20, stopped: true, coverage: 77 / 120 } });
  assert.equal(paused.state, 'paused');
  assert.match(paused.why, /64% of 120 checks fell inside its ranges \(it needs 70%\)/);
  const near = { inside: 139, checks: 200, sentences: 20, stopped: true, coverage: 139 / 200 };
  assert.match(suggestedReadiness({ ...coach, fit: near }).why, /Just under 70% of 200 checks/);
});

test('General distinguishes loading from zero and labels the full evidence window', () => {
  assert.doesNotMatch(generalReason(null), /so far/);
  assert.match(generalReason(readout()), /\(0 so far\)/);
  assert.match(generalReason(readout({ cleanPassages: 24 })), /\(24 so far\)/);
  assert.match(generalReason(readout({ cleanPassages: 200 })), /\(200\+ so far\)/);
});

test('manual practice explains the chosen pair and only quotes its own measured timings', () => {
  const coach = readout({ observedPairs: [ou, { pair: 'th', gap: -0.2, count: 1 }] });
  assert.equal(manualReason('he', coach), 'You chose he. These passages repeat it, underlined.');
  assert.match(manualReason('th', coach), /Your th looks about as fast as expected \(1 timing\)\./);
  assert.match(manualReason('ou', coach), /Suggested estimates your ou takes about 2.2× as long as expected \(15 timings\)\./);
});

test('passage targets mark overlapping pairs, whole words at boundaries and nothing in untargeted blocks', () => {
  assert.deepEqual([...targetPositions('aaa aa', { kind: 'pair', text: 'aa' })], [0, 1, 2, 4, 5]);
  assert.deepEqual([...targetPositions('An and, an.', { kind: 'word', text: 'an' })], [0, 1, 8, 9]);
  assert.deepEqual([...targetPositions('ou out', null)], []);
  assert.equal(targetHint({ kind: 'pair', text: 'ou' }), "Underlined: ou, the pair you're practising.");
  assert.equal(targetHint({ kind: 'word', text: 'because' }), "Underlined: “because”, the word you're practising.");
});
