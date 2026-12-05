import assert from 'node:assert/strict';
import test from 'node:test';
import { assessmentPrompts as oldAssessments, practicePrompts } from '../src/corpus.ts';
import { assessmentPrompts, manualPairs, selectPairPrompts, selectWordPrompts, wordPassages } from '../src/corpus-v2.ts';
import practiceBank from '../src/generated/practice-bank-v2.json' with { type: 'json' };
import { TypingEngine, type EngineOptions } from '../src/engine.ts';
import { coachSentences } from '../src/coach.ts';
import { ordinaryPairHistory, practiceHref } from '../src/pair-insights-data.ts';
import { selectHistory } from '../src/profile.ts';
import { validateResult } from '../src/storage.ts';
import { MAX_WORD_PASSAGES } from '../src/word-drill.ts';
import { timedPractice } from './fixtures/timed-practice.ts';
import { qwertyKeydown } from './physical-key.ts';

test('word targets use whole words from both practice banks and reserve assessment and pair-only text', () => {
  const reserved = new Set([...oldAssessments, ...assessmentPrompts].map(p => p.text));
  const bank = [...practicePrompts, ...practiceBank.sentences.filter(p => !Object.hasOwn(practiceBank.pairOnly, p.id))];
  const words = new Set(bank.flatMap(p => p.text.split(' ')));
  for (const word of words) {
    const expected = bank.filter(p => p.text.split(' ').includes(word));
    assert.deepEqual(wordPassages(word), expected, word);
    const selection = selectWordPrompts(word, () => 0.5);
    assert.ok(selection.every(p => !p.id.startsWith('warmup-')));
    assert.equal(new Set(selection.map(p => p.text)).size, Math.min(MAX_WORD_PASSAGES, expected.length), word);
    assert.ok(selection.every(p => expected.some(x => x.id === p.id && x.text === p.text) && !reserved.has(p.text)));
    assert.equal(new URL(practiceHref({kind: 'word', word})!, 'http://localhost').searchParams.get('word'), word);
  }
  assert.equal(wordPassages('morning').length, 1);
  assert.ok(wordPassages('the').length > MAX_WORD_PASSAGES);
  for (const word of ['because', 'mornin', 'The', 'the\n', 'the day', 'a'.repeat(33), '__proto__', '']) {
    assert.deepEqual(selectWordPrompts(word), []);
    assert.equal(practiceHref({kind: 'word', word}), undefined);
  }
});

test('every pair action resolves to its real, supported manual workout', () => {
  for (const pair of manualPairs) {
    assert.equal(practiceHref({kind: 'pair', pair}), `./index.html?mode=practice&practice=manual&pair=${pair}`);
    assert.ok(selectPairPrompts(pair).every(p => p.text.split(' ').some(w => w.includes(pair))));
  }
  assert.equal(practiceHref({kind: 'pair', pair: 'zz'}), undefined);
});

test('manual and Suggested save the v3 opening text, score it normally and exclude it from coach evidence', () => {
  const prompts = selectPairPrompts('ou', () => 0.25);
  for (const target of [{manualDrill: {source: 'manual', pair: 'ou'}}, {practiceFocus: {source: 'model', pair: 'ou'}}] as const) {
    for (const partial of [false, true]) {
      const run = new TypingEngine({id: '00000000-0000-4000-8000-000000000045', prompts, mode: 'practice',
        inputMode: 'flow-v1', durationMs: 15000, corpusVersion: '1', ...target});
      const opening = prompts[0]!;
      let time = 0;
      for (const character of partial ? opening.text[0]! : opening.text + ' ') {
        time += 50;
        qwertyKeydown(run, character, time);
        assert.ok(run.edit({start: run.value.length, end: run.value.length, text: character, pressTime: time}, time));
      }
      if (!partial) assert.deepEqual(run.prompt, prompts[1]);
      run.tick(15100);
      const saved = JSON.parse(JSON.stringify(run.result('2026-12-05T12:00:00.000Z')!));
      validateResult(saved);
      assert.equal(saved.sentences[0]!.promptId, opening.id);
      assert.equal(saved.sentences[0]!.promptText, opening.text);
      assert.equal(saved.sentences[0]!.submitted, !partial);
      assert.equal(saved.metrics.correctCharacters, partial ? 1 : opening.text.length);
      if (!partial) assert.ok(saved.sentences[0]!.pairs.ou.count >= 5);
      assert.deepEqual(coachSentences(saved), []);
    }
  }
});

test('validated word provenance survives JSON and excludes otherwise eligible clean evidence', () => {
  const clean = timedPractice(['001', '002']);
  const wordDrill = {word: 'the', passageCount: 2};
  const drill = JSON.parse(JSON.stringify({...clean, wordDrill}));
  validateResult(drill);
  assert.ok(coachSentences(clean).length && ordinaryPairHistory([clean]).length);
  assert.deepEqual(coachSentences(drill), []);
  assert.deepEqual(ordinaryPairHistory([drill]), []);
  assert.deepEqual(selectHistory([drill], drill.settings), []);
  assert.ok(drill.sentences.every(p => p.eligible && p.submitted));
  for (const bad of [
    {wordDrill: null}, {wordDrill: {...wordDrill, extra: true}},
    {wordDrill: {...wordDrill, word: 'th'}}, {wordDrill: {...wordDrill, word: 'a'.repeat(33)}},
    ...[0, 1, 1.5, MAX_WORD_PASSAGES + 1].map(passageCount => ({wordDrill: {...wordDrill, passageCount}})),
    {mode: 'assessment'}, {manualDrill: {source: 'manual', pair: 'th'}}, {practiceFocus: {source: 'model', pair: 'th'}},
  ]) assert.throws(() => validateResult({...drill, ...bad}), /wordDrill/);
});

test('engine rejects a word drill with mismatched text, count or mode before starting', () => {
  const prompts = selectWordPrompts('morning');
  const options: EngineOptions = {id: 'run', mode: 'practice', prompts, wordDrill: {word: 'morning', passageCount: 1}};
  assert.equal(new TypingEngine(options).snapshot(0).prompt.text, prompts[0]!.text);
  for (const override of [
    {mode: 'assessment' as const}, {prompts: [{id: 'other', text: 'tomorrow mornings'}]},
    {wordDrill: {word: 'morning', passageCount: 2}}, {manualDrill: {pair: 'th', source: 'manual' as const}},
  ]) assert.throws(() => new TypingEngine({...options, ...override}), /word drill/);
});
