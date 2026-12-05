import assert from 'node:assert/strict';
import test from 'node:test';
import { manualPairs, measurementCoverage, measurementPassages, pairPassages, selectAssessmentPrompts, selectPairPrompts } from '../src/corpus-v2.ts';
import { measurementBankVersion, measurementForms } from '../src/pair-corpus.ts';
import measurements from '../src/generated/measurement-bank-v4.json' with { type: 'json' };
import realText from '../src/generated/real-text-v1.json' with { type: 'json' };
import coach from '../src/generated/coach-model.json' with { type: 'json' };
import drills from '../src/generated/pair-bank-v3.json' with { type: 'json' };
import assessmentV2 from '../src/generated/assessment-bank-v2.json' with { type: 'json' };
import practiceV2 from '../src/generated/practice-bank-v2.json' with { type: 'json' };
import { resolveRetest } from '../src/profile.ts';
import { TypingEngine } from '../src/engine.ts';
import {
  CORPUS_VERSION,
  assessmentPrompts,
  practicePrompts,
  selectPrompts,
} from '../src/corpus.ts';

test('versioned banks contain unique original sentence text and stable IDs', () => {
  assert.equal(CORPUS_VERSION, '1');
  assert.equal(practicePrompts.length, 80);
  assert.equal(assessmentPrompts.length, 40);
  const prompts = [...practicePrompts, ...assessmentPrompts];
  assert.equal(new Set(prompts.map((prompt) => prompt.id)).size, 120);
  assert.equal(new Set(prompts.map((prompt) => prompt.text)).size, 120);
  for (const [mode, bank] of [
    ['practice', practicePrompts],
    ['assessment', assessmentPrompts],
  ] as const) {
    bank.forEach((prompt, index) => {
      assert.equal(prompt.id, `${mode}-${String(index + 1).padStart(3, '0')}`);
      assert.match(prompt.text, /^[a-z]+(?: [a-z]+)+$/);
      assert.ok(prompt.text.length <= 80, prompt.id);
    });
  }
});

test('selection shuffles deterministically without replacement or bank mutation', () => {
  for (const mode of ['practice', 'assessment'] as const) {
    const bank = mode === 'practice' ? practicePrompts : assessmentPrompts;
    const originalIds = bank.map((prompt) => prompt.id);
    const selected = selectPrompts(mode, [], () => 0);
    assert.deepEqual(selected, selectPrompts(mode, [], () => 0));
    assert.notDeepEqual(selected.map((prompt) => prompt.id), originalIds);
    assert.deepEqual(selected.map((prompt) => prompt.id).sort(), [...originalIds].sort());
    assert.deepEqual(bank.map((prompt) => prompt.id), originalIds);
    assert.equal(new Set(selected.map((prompt) => prompt.id)).size, bank.length);
    assert.deepEqual(selectPrompts(mode, [], () => 0.999), bank);
  }
});

test('fresh retests exclude prior passages and report an exhausted bank honestly', () => {
  const firstRun = selectPrompts('assessment', [], () => 0).slice(0, 10);
  const usedIds = firstRun.map((prompt) => prompt.id);
  const retest = selectPrompts('assessment', usedIds, () => 0);
  assert.equal(retest.length, 30);
  assert.ok(retest.every((prompt) => !usedIds.includes(prompt.id)));
  assert.deepEqual(selectPrompts('assessment', assessmentPrompts.map((prompt) => prompt.id)), []);
  const lastPromptId = practicePrompts.at(-1)!.id;
  const nextCycle = selectPrompts('practice', [lastPromptId, 'unknown-id'], () => 0);
  assert.equal(nextCycle.length, 79);
  assert.ok(nextCycle.every((prompt) => prompt.id !== lastPromptId));
});

test('shared shuffle defensively copies custom practice banks', async () => {
  const { shufflePrompts } = await import('../src/corpus.ts');
  const bank = [{id:'a',text:'aa'},{id:'b',text:'bb'}];
  const shuffled = shufflePrompts(bank, () => 0);
  assert.deepEqual(shuffled.map(p=>p.id), ['b','a']);
  shuffled[0].text='changed';assert.equal(bank[1].text,'bb');
});

test('v1 and v2 passage IDs stay unique across both modes', () => {
  const bank = [...assessmentPrompts, ...practicePrompts, ...assessmentV2.sentences, ...practiceV2.sentences];
  assert.equal(new Set(bank.map(p => p.id)).size, bank.length);
});

test('retests keep a v1 or v2 origin, exclude its partial passage and use fresh v2 IDs', () => {
  for (const prompt of [assessmentPrompts[0]!, assessmentV2.sentences[0]!]) {
    const engine = new TypingEngine({ id: 'origin', prompts: [prompt], mode: 'assessment',
      durationMs: 30000, inputMode: 'flow-v1', corpusVersion: CORPUS_VERSION });
    engine.keydown({key: prompt.text[0]!, code: 'Key' + prompt.text[0]!.toUpperCase()}, 0);
    engine.edit({ start: 0, end: 0, text: prompt.text[0]!, tracked: true, pressTime: 0 }, 0);
    engine.tick(30000);
    const origin = engine.result('2026-11-24T12:00:00.000Z')!;
    assert.equal(origin.sentences[0].submitted, false);
    const retest = resolveRetest(origin, origin.settings, assessmentV2.sentences);
    assert.ok(retest.kind === 'retest');
    assert.equal(retest.sourceAssessmentId, origin.id);
    assert.deepEqual(retest.excludedPromptIds, [prompt.id]);
    const next = selectAssessmentPrompts(retest.excludedPromptIds, () => 0);
    assert.deepEqual(new Set(next.map(p => p.id)), new Set(assessmentV2.sentences.filter(p => p.id !== prompt.id).map(p => p.id)));
  }
  const allIds = assessmentV2.sentences.map(p => p.id);
  assert.deepEqual(selectAssessmentPrompts([...allIds, assessmentPrompts[0]!.id]), []);
  assert.deepEqual(selectAssessmentPrompts(allIds.slice(1)), [assessmentV2.sentences[0]]);
});

const suggested = coach.frequency.flatMap((frequency, index) => frequency > 0
  ? [String.fromCharCode(97 + Math.floor(index / 26), 97 + index % 26)] : []);
const targets = new Set([...suggested, ...manualPairs]);

test('each supported pair opens with one varied warm-up then shuffled whole sentences without replacement each cycle', () => {
  assert.equal(new Set(manualPairs).size, 100);
  assert.deepEqual(manualPairs, manualPairs.toSorted());
  assert.deepEqual(new Set(Object.keys(drills.pairs)), targets);
  for (const pair of targets) {
    const expected = pairPassages(pair);
    const plan = selectPairPrompts(pair, () => 0);
    assert.deepEqual(plan, selectPairPrompts(pair, () => 0), pair);
    const other = selectPairPrompts(pair, () => 0.999);
    assert.notEqual(plan[0]!.text, other[0]!.text, pair);
    for (const block of [plan, other]) {
      const first = block[0]!;
      assert.equal(first.id, `warmup-v3-${pair}-${first.text.replaceAll(' ', '-')}`);
      const words = first.text.split(' ');
      assert.ok(first.text.length <= 49 && words.length >= 5 && words.length <= 7);
      assert.equal(new Set(words).size, words.length);
      assert.ok(words.every(w => /^[a-z]+$/.test(w) && w.includes(pair)));
      assert.deepEqual(new Set(block.slice(1, 1 + expected.length).map(p => p.id)), new Set(expected.map(p => p.id)));
      assert.ok(block.slice(1).every(p => /^tatoeba-\d+$/.test(p.id) && p.text.includes(pair) && p.text.length <= 49));
    }
    assert.notDeepEqual(plan.slice(1), other.slice(1));
  }
  for (const pair of ['zz', 'TH', '', '__proto__', 'constructor']) assert.deepEqual(selectPairPrompts(pair), []);
});

test('measurement texts are unique across targets, stable, and fresh relative to all practice and assessment banks', () => {
  assert.equal(measurementBankVersion, '4');
  const measured = 'th he in ou re er an to at on ng ar or ha ed yo st es te is ve en ea nd ne'.split(' ');
  assert.deepEqual(Object.keys(measurements.pairs), measured);
  const ordinary = [...practicePrompts, ...assessmentPrompts, ...practiceV2.sentences, ...assessmentV2.sentences];
  const usedIds = new Set(ordinary.map(p => p.id)), usedTexts = new Set(ordinary.map(p => p.text));
  for (const p of drills.sentences) {
    assert.ok(!usedIds.has(p.id) && !usedTexts.has(p.text));
    usedIds.add(p.id); usedTexts.add(p.text);
  }
  for (const p of [...realText.practice, ...realText.assessment]) {
    usedIds.add(p.id);
    usedTexts.add(p.text.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim().replace(/ +/g, ' '));
  }
  for (const pair of measured) {
    const forms = measurementForms(pair)!;
    const stored = measurements.pairs[pair as keyof typeof measurements.pairs].forms;
    assert.deepEqual(forms, [stored.A, stored.B]);
    const bank = measurementPassages(pair);
    assert.deepEqual(bank, forms.flat());
    const counts = forms.map(form => form.reduce((sum, p) => sum + p.text.split(' ').reduce(
      (n, word) => n + [...word.matchAll(new RegExp(`(?=${pair})`, 'g'))].length, 0), 0));
    assert.ok(counts.every(n => n >= 30), pair);
    for (const p of bank) {
      assert.ok(!usedIds.has(p.id) && !usedTexts.has(p.text), p.id);
      usedIds.add(p.id); usedTexts.add(p.text);
      assert.ok(p.text.includes(pair) && p.text.length <= 49);
    }
    assert.deepEqual(measurementCoverage(pair), { available: true, occurrences: counts[0]! + counts[1]!, forms: counts });
    forms[0].reverse();
    forms[1][0]!.text = 'altered';
    bank[0]!.text = 'altered';
    measurementCoverage(pair).forms[0] = 0;
    assert.deepEqual(measurementForms(pair), [stored.A, stored.B]);
    assert.deepEqual(measurementPassages(pair), [...stored.A, ...stored.B]);
    assert.notEqual(stored.B[0]!.text, 'altered');
    assert.notEqual(measurementPassages(pair)[0]!.text, 'altered');
    assert.deepEqual(measurementCoverage(pair).forms, counts);
  }
  for (const invalid of [...suggested.filter(p => !measured.includes(p)), 'zz', 'toString', '__proto__', 'TH', '']) {
    assert.deepEqual(measurementPassages(invalid), []);
    assert.equal(measurementForms(invalid), null);
    assert.deepEqual(measurementCoverage(invalid), {available: false, occurrences: 0, forms: [0, 0]});
  }
  // All permutations of each warm-up vocabulary are covered by this structural check.
  for (const words of Object.values(drills.warmupWords)) {
    const allowed = new Set(words);
    for (const text of usedTexts) {
      const tokens = text.split(' ');
      assert.ok(tokens.length < 5 || tokens.length > 7 || new Set(tokens).size < tokens.length
        || tokens.some(token => !allowed.has(token)), text);
    }
  }
});
