import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { TypingEngine, MAX_RESULT_BYTES, type Edit, type SessionResult } from '../src/engine.ts';
import { historyJsonBytes, validateResult } from '../src/storage.ts';
import type { TypingEvidenceV1 } from '../src/typing-evidence.ts';
import { qwertyKeydown } from './physical-key.ts';

const id = '00000000-0000-4000-8000-000000000051';
const date = '2026-11-30T12:00:00.000Z';
function replay(prompt: string, flow = false) {
  const engine = new TypingEngine({ id, prompts: [{ id: 'prompt', text: prompt }], ...(flow ? { inputMode: 'flow-v1' } : {}) });
  let now = 0;
  function edit(text: string, changes: Partial<Edit> = {}, step = 10) {
    now += step;
    qwertyKeydown(engine, text, now);
    assert.ok(engine.edit({ start: engine.value.length, end: engine.value.length, text, pressTime: now, ...changes }, now));
  }
  function type(text: string) { for (const char of text) edit(char); }
  function erase() { edit('', { start: engine.value.length - 1 }); }
  function finish() {
    engine.tick(now + 60_000);
    const result = engine.result(date)!;
    validateResult(result);
    return result;
  }
  return { engine, edit, type, erase, finish, submit: () => engine.submit(now), interrupt: () => engine.interrupt(now) };
}

test('first presses overlap within each repeated word, with independent clean durations and the flow boundary excluded', () => {
  const run = replay('level level', true);
  run.type('level level ');
  const summary = run.finish().sentences[0];
  const evidence = summary.typingEvidence!;
  assert.equal(summary.eligible, true);
  assert.equal(evidence.version, 1);
  assert.deepEqual(evidence.confusions, []);
  assert.deepEqual(evidence.words.map(w => w.index), [0, 1]);
  for (const word of evidence.words) {
    assert.deepEqual(word, {
      index: word.index, firstPass: 'correct', outcome: 'correct', edited: false, cleanMs: 40,
      pairAttempts: [0, 1, 2, 3], pairMisses: [], swaps: [], repairCount: 0,
      removedCharacters: 0, timedRepairs: 0, recoveryMs: 0,
    });
  }
});

function correctedSwap() {
  const run = replay('because');
  run.type('eb'); run.erase(); run.erase(); run.type('because');
  return run;
}

test('two contiguous wrong first presses establish a swap; multiple backspaces share one recovery frontier', () => {
  const summary = correctedSwap().finish().sentences[0];
  assert.equal(summary.submitted, false);
  assert.deepEqual(summary.pairs, {});
  const evidence = summary.typingEvidence!;
  assert.deepEqual(evidence.confusions, [{ expected: 'b', actual: 'e', count: 1 }, { expected: 'e', actual: 'b', count: 1 }]);
  assert.deepEqual(evidence.words, [{
    index: 0, firstPass: 'missed', outcome: 'correct', edited: true,
    pairAttempts: [0, 2, 3, 4, 5], pairMisses: [0], swaps: [0],
    repairCount: 1, removedCharacters: 2, timedRepairs: 1, recoveryMs: 30,
  }]);
});

test('a lone wrong letter remains a first-key confusion when erased; an unresolved repair has no duration', () => {
  const run = replay('because later');
  run.type('e'); run.erase();
  const evidence = run.finish().sentences[0].typingEvidence!;
  assert.deepEqual(evidence.confusions, [{ expected: 'b', actual: 'e', count: 1 }]);
  assert.deepEqual(evidence.words, [{
    index: 0, firstPass: 'unknown', outcome: 'unfinished', edited: true,
    pairAttempts: [], pairMisses: [], swaps: [], repairCount: 1,
    removedCharacters: 1, timedRepairs: 0, recoveryMs: 0,
  }]);
});

test('erased first attempts cannot be combined with a later reversed spelling or a new repair', () => {
  const run = replay('because');
  run.type('e'); run.erase(); run.type('eb'); run.erase(); run.erase(); run.type('be');
  run.erase(); run.type('x'); run.erase(); run.type('e');
  const evidence = run.finish().sentences[0].typingEvidence!;
  const word = evidence.words[0];
  assert.deepEqual(evidence.confusions, [{ expected: 'b', actual: 'e', count: 1 }]);
  assert.deepEqual(word.swaps, []);
  assert.deepEqual(word.pairAttempts, []);
  assert.equal(word.repairCount, 2);
  assert.equal(word.timedRepairs, 2);
  assert.equal(word.removedCharacters, 5);
  assert.equal(word.recoveryMs, 60); // 20..70 restores 'b'; 110..120 restores 'be'.
});

test('a correct word can be edited to a different final answer without inventing a mistake on its first pass', () => {
  const run = replay('cat');
  run.type('cat'); run.erase(); run.type('x'); run.submit();
  const [word] = run.finish().sentences[0].typingEvidence!.words;
  assert.equal(word.firstPass, 'correct');
  assert.equal(word.outcome, 'incorrect');
  assert.equal(word.edited, true);
  assert.equal(word.removedCharacters, 1);
  assert.equal(word.repairCount, 0);
  assert.equal(word.cleanMs, undefined);
  assert.deepEqual(word.pairMisses, []);
});

test('an uncorrected substitution contributes both overlapping misses; subsequent word occurrences stay aligned', () => {
  const run = replay('cat cat cat');
  run.type('cxt cat cxt'); run.submit();
  const evidence = run.finish().sentences[0].typingEvidence!;
  assert.deepEqual(evidence.confusions, [{ expected: 'a', actual: 'x', count: 2 }]);
  for (const index of [0, 2]) {
    const word = evidence.words[index];
    assert.deepEqual(word.pairAttempts, [0, 1]);
    assert.deepEqual(word.pairMisses, [0, 1]);
    assert.equal(word.firstPass, 'missed');
    assert.equal(word.outcome, 'incorrect');
    assert.equal(word.edited, false);
  }
  assert.equal(evidence.words[1].cleanMs, 20);
});

test('a displaced space or an overrun stops positional scoring and does not borrow evidence from later words', () => {
  for (const typed of ['ca t dog', 'catx dog']) {
    const run = replay('cat dog');
    run.type(typed); run.submit();
    const evidence = run.finish().sentences[0].typingEvidence!;
    assert.deepEqual(evidence.words.map(w => w.index), [0]);
    assert.equal(evidence.words[0].firstPass, 'unknown');
    assert.equal(evidence.words[0].outcome, 'unknown');
    assert.equal(evidence.words[0].cleanMs, undefined);
    assert.deepEqual(evidence.confusions, typed.startsWith('ca ') ?
      [{ expected: 't', actual: ' ', count: 1 }] : [{ expected: ' ', actual: 'x', count: 1 }]);
  }
});

test('a timeout retains only observed letters and pairs; missing, repeated or interrupted presses cannot produce clean timing', () => {
  const run = replay('cat dog sky');
  run.type('cat do');
  const [cat, dog, sky] = run.finish().sentences[0].typingEvidence!.words;
  assert.equal(cat.cleanMs, 20);
  assert.equal(dog.firstPass, 'unknown');
  assert.equal(dog.outcome, 'unfinished');
  assert.deepEqual(dog.pairAttempts, [0]);
  assert.equal(sky, undefined);
  for (const issue of ['missing', 'gap', 'nonpositive', 'future', 'interrupt', 'repeat'] as const) {
    const run = replay('cat');
    run.type('c');
    if (issue === 'interrupt') run.interrupt();
    run.edit('a', issue === 'missing' ? { pressTime: undefined } : issue === 'nonpositive' ? { pressTime: 10 } :
      issue === 'future' ? { pressTime: 500 } : { repeat: issue === 'repeat' }, issue === 'gap' ? 5001 : 10);
    run.type('t');
    const word = run.finish().sentences[0].typingEvidence!.words[0];
    assert.equal(word.cleanMs, undefined, issue);
    assert.equal(word.outcome, issue === 'repeat' ? 'unknown' : 'correct', issue);
  }
});

test('deadline ignores the late second key of a possible swap; explicit short submission closes a word', () => {
  const run = replay('because');
  run.type('e');
  assert.equal(run.engine.edit({ start: 1, end: 1, text: 'b', tracked: true }, 60_010), false);
  const timed = run.engine.result(date)!;
  validateResult(timed);
  const word = timed.sentences[0].typingEvidence!.words[0];
  assert.deepEqual(word.swaps, []);
  assert.equal(word.firstPass, 'unknown');
  assert.equal(word.outcome, 'unfinished');
  const short = replay('because', true);
  short.type('bec ');
  const committed = short.finish().sentences[0].typingEvidence!.words[0];
  assert.equal(committed.firstPass, 'missed');
  assert.equal(committed.outcome, 'incorrect');
  assert.deepEqual(committed.pairAttempts, [0, 1]);
});

test('ambiguous selection protects earlier evidence and records only attributable single-word removals', () => {
  for (const crossWord of [false, true]) {
    const run = replay('cat dog');
    run.type('cat do');
    run.edit('x', { start: crossWord ? 2 : 4, end: 5 });
    const [cat, dog] = run.finish().sentences[0].typingEvidence!.words;
    assert.equal(cat.outcome, crossWord ? 'unknown' : 'correct');
    assert.equal(cat.cleanMs, crossWord ? undefined : 20);
    assert.equal(dog.outcome, 'unknown');
    assert.equal(dog.edited, !crossWord);
    assert.equal(dog.removedCharacters, crossWord ? 0 : 1);
    assert.equal(dog.timedRepairs, 0);
  }
});

test('bulk, unmatched, repeat and composing input cannot create evidence from arbitrary response text', () => {
  for (const changes of [{ tracked: false }, { composing: true }, { repeat: true },
    { inputData: 'something else' }, { text: 'multiple' }, { text: '!' }]) {
    const run = replay('because');
    run.edit('e', changes); run.type('b');
    assert.equal(run.finish().sentences[0].typingEvidence, undefined);
  }
});

test('interrupting an unresolved repair leaves the count and removes the timing opportunity', () => {
  const run = replay('cat cat');
  run.type('x'); run.erase(); run.interrupt(); run.type('cat cat');
  const [first, second] = run.finish().sentences[0].typingEvidence!.words;
  assert.equal(first.repairCount, 1);
  assert.equal(first.timedRepairs, 0);
  assert.equal(first.cleanMs, undefined);
  assert.equal(second.cleanMs, 20);
  const interrupted = replay('because');
  interrupted.type('eb'); interrupted.erase(); interrupted.interrupt(); interrupted.erase(); interrupted.type('because');
  const word = interrupted.finish().sentences[0].typingEvidence!.words[0];
  assert.deepEqual([word.repairCount, word.timedRepairs, word.removedCharacters], [1, 0, 2]);
});

test('submission and restart each reset capture, and returned summaries cannot mutate the source', () => {
  const run = correctedSwap();
  run.submit();
  run.engine.submittedSummaries[0].typingEvidence!.words[0].swaps.length = 0;
  run.type('because'); run.submit();
  const rows = run.engine.submittedSummaries;
  assert.deepEqual(rows[0].typingEvidence!.words[0].swaps, [0]);
  assert.deepEqual(rows[1].typingEvidence!.confusions, []);
  run.engine.restart('00000000-0000-4000-8000-000000000052');
  run.type('b');
  const result = run.finish();
  assert.equal(result.sentences.length, 1);
  assert.deepEqual(result.sentences[0].typingEvidence!.confusions, []);
  assert.equal(result.sentences[0].typingEvidence!.words[0].outcome, 'unfinished');
});

test('optional evidence survives the export round trip and earlier rows keep the field absent', () => {
  const source = correctedSwap().finish();
  const old = JSON.parse(readFileSync(new URL('./fixtures/legacy-v1.json', import.meta.url), 'utf8')) as SessionResult;
  for (const result of [source, old]) {
    const exported = JSON.stringify(result);
    const reloaded = JSON.parse(exported);
    validateResult(reloaded);
    assert.deepEqual(reloaded, result);
    assert.deepEqual(historyJsonBytes(result), { bytes: Buffer.byteLength(exported), oversized: false, error: null });
  }
  assert.equal(Object.hasOwn(old.sentences[0], 'typingEvidence'), false);
});

test('strict validation bounds all word indices, offsets, outcomes, timing, counters and confusion keys', () => {
  const source = correctedSwap().finish();
  const changes: ((e: TypingEvidenceV1) => void)[] = [
    e => Object.assign(e, { version: 2 }), e => Object.assign(e, { text: 'private' }),
    e => { e.words.push(e.words[0]); }, e => { e.words[0].index = 2; },
    e => Object.assign(e.words[0], { outcome: 'new' }), e => Object.assign(e.words[0], { firstPass: 'new' }),
    e => { e.words[0].outcome = 'incorrect'; },
    e => { e.words[0].pairAttempts.push(0); }, e => { e.words[0].pairAttempts.push(6); },
    e => { e.words[0].pairMisses.push(1); }, e => { e.words[0].swaps.push(2); },
    e => { e.words[0].repairCount = 10; }, e => { e.words[0].removedCharacters = 20; },
    e => { e.words[0].timedRepairs = 2; }, e => { e.words[0].recoveryMs = -1; },
    e => { e.words[0].timedRepairs = 0; }, e => { e.words[0].cleanMs = 100; },
    e => { e.confusions[0].count = 3; }, e => { e.confusions.push(e.confusions[0]); },
    e => { e.confusions[0].actual = 'hello'; }, e => { e.confusions[0].expected = 'z'; },
    e => Object.assign(e.confusions[0], { typed: 'unexpected' }),
    e => Object.assign(e.words[0].swaps, { pasted: 'unexpected' }),
  ];
  for (const change of changes) {
    const bad = structuredClone(source);
    change(bad.sentences[0].typingEvidence!);
    assert.throws(() => validateResult(bad), /typingEvidence/, String(change));
  }
});

function nearCapacity() {
  const prompt = Array(40).fill('a').join(' ');
  const engine = new TypingEngine({ id, prompts: [{ id: 'many-words', text: prompt }], inputMode: 'flow-v1' });
  let now = 0;
  for (let i = 0; i < 150; i++) {
    for (const key of prompt + ' ') {
      qwertyKeydown(engine, key, ++now);
      assert.ok(engine.edit({ start: engine.value.length, end: engine.value.length, text: key, pressTime: now }, now));
    }
  }
  return { engine, now, prompt };
}

test('the engine sheds optional evidence before a valid core result crosses the byte limit', () => {
  const { engine, prompt } = nearCapacity();
  engine.tick(60_001);
  const result = engine.result(date)!;
  validateResult(result);
  assert.equal(result.sentences.length, 150);
  assert.equal(result.metrics.correctCharacters, 150 * prompt.length);
  assert.ok(result.sentences.some(row => !Object.hasOwn(row, 'typingEvidence')));
  assert.equal(result.sentences.at(-1)!.typingEvidence!.words.length, 40);
  assert.ok(Buffer.byteLength(JSON.stringify(result)) <= MAX_RESULT_BYTES);
});

test('an active word-rich passage cannot inflate a safety-stop export beyond the byte limit', () => {
  const run = nearCapacity();
  const { engine, prompt } = run;
  for (const key of prompt) {
    qwertyKeydown(engine, key, ++run.now);
    assert.ok(engine.edit({ start: engine.value.length, end: engine.value.length, text: key, pressTime: run.now }, run.now));
  }
  assert.equal(engine.edit({ start: prompt.length, end: prompt.length, text: 'x'.repeat(601) }, ++run.now), false);
  const stopped = engine.stoppedSnapshot()!;
  assert.equal(stopped.stopReason, 'response-limit');
  assert.equal(stopped.value, prompt);
  assert.equal(stopped.sentences.length, 151);
  assert.equal(stopped.sentences.at(-1)!.typingEvidence!.words.length, 40);
  assert.ok(Buffer.byteLength(JSON.stringify(stopped)) <= MAX_RESULT_BYTES);
});
