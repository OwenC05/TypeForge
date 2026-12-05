import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CUSTOM_TEXT_KEY, advanceCustomText, customPrompts, normaliseText, readCustomText, selectRealPrompts, splitPassages, writeCustomText } from '../src/real-text.ts';
import { normalisationSummary } from '../src/real-text-controls.ts';
import { parsePreferences, savePreferences, loadPreferences } from '../src/preferences.ts';
import { TypingEngine, type SessionResult } from '../src/engine.ts';
import { validateResult } from '../src/storage.ts';
import { coachSentences } from '../src/coach.ts';
import { exampleWords, ordinaryPairHistory } from '../src/pair-insights-data.ts';
import { compatibleSettings, resolveRetest, selectHistory } from '../src/profile.ts';
import { recentPatterns, summarizePatterns } from '../src/pattern-stats.ts';
import { mountResultKeys, summarizeResultKeys } from '../src/result-keys.ts';

function memory() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } };
}

test('custom text converts typography and Latin accents, collapses spacing and counts removed code points', () => {
  const change = normaliseText('  “Café”\u00a0\t—\ne\u0301…\u2003‘Łódź’–Øß\u0000🙂  ');
  assert.deepEqual(change, { text: '"Cafe" - e... \'Lodz\'-Oss', quotes: 4, dashes: 2, letters: 7, ellipses: 1, removed: 2, truncated: false });
  assert.match(normalisationSummary(change), /4 curly quotes, 2 dashes, 1 ellipsis and 7 accented letters/);
  assert.match(normalisationSummary(change), /Removed 2 characters/);
  assert.equal(normaliseText('abc 漢字\r\n  xyz').text, 'abc xyz');
  assert.equal(normaliseText('a\u2028b\u2029c').text, 'a b c');
  assert.equal(normaliseText('Æsir, Œuvre, Straße.').text, 'AEsir, OEuvre, Strasse.');
  assert.equal(normaliseText('Ǿ and ǽ').text, 'O and ae');
  assert.equal(normaliseText('🙂\u007f').text, '');
  assert.match(normalisationSummary(normaliseText('🙂')), /1 character that isn't/);
  assert.equal(normalisationSummary(normaliseText('Plain ASCII 42.')), '');
});

test('the 20,000-character cap applies to the printable result after NFC and expansion', () => {
  const full = normaliseText('a'.repeat(19_997) + '…');
  assert.equal(full.text.length, 20_000);
  assert.equal(full.truncated, false);
  const more = normaliseText('🙂'.repeat(100) + 'a'.repeat(19_998) + '…');
  assert.equal(more.text.length, 20_000);
  assert.equal(more.truncated, true);
  assert.match(normalisationSummary(more), /20,000/);
});

test('passages prefer sentence ends and quoted endings, preserve word boundaries and split only oversized words', () => {
  assert.deepEqual(splitPassages(''), []);
  assert.deepEqual(splitPassages('First. And second.'), ['First. And second.']);
  const tail = 'The second sentence needs another few words.';
  assert.deepEqual(splitPassages('"First!" ' + tail), ['"First!"', tail]);
  const words = Array.from({ length: 13 }, () => 'word').join(' ');
  assert.deepEqual(splitPassages(words).map(p => p.length), [49, 14]);
  const long = 'x'.repeat(103);
  const pieces = splitPassages('Start ' + long + ' end.');
  assert.deepEqual(pieces, ['Start', 'x'.repeat(49), 'x'.repeat(49), 'xxxxx end.']);
  assert.deepEqual(splitPassages('x'.repeat(49) + ' y'), ['x'.repeat(49), 'y']);
  assert.ok(splitPassages('3.30 ' + 'word '.repeat(40).trim()).every(p => p.length <= 49 && p.trim() === p));
});

test('versioned bookmarks resume in order, wrap, preserve partials and respect a later edit or removal', () => {
  const store = memory();
  const start = { text: 'The first letter has been delivered today. The second letter arrives on Friday.', position: 0 };
  assert.equal(writeCustomText(start, store), true);
  assert.deepEqual(readCustomText(store), start);
  const full = { ...store, setItem() { throw new Error('Storage is full'); } };
  assert.deepEqual(advanceCustomText(start, 1, full), start);
  const first = customPrompts(start);
  assert.equal(first.length, 2);
  assert.deepEqual(advanceCustomText(start, 0, store), start);
  const next = advanceCustomText(start, 1, store)!;
  assert.deepEqual(customPrompts(next), [first[1], first[0]]);
  assert.equal(advanceCustomText(start, 1, store)!.position, 1);
  assert.deepEqual(customPrompts(advanceCustomText(next, 1, store)!), first);
  const edited = { text: 'A different page.', position: 0 };
  writeCustomText(edited, store);
  assert.deepEqual(advanceCustomText(start, 3, store), edited);
  writeCustomText(null, store);
  assert.equal(advanceCustomText(start, 1, store), null);
  assert.equal(store.getItem(CUSTOM_TEXT_KEY), null);
  for (const fields of [{version: 2}, {text: ' '}, {text: 'ñ'}, {text: 'two  spaces'}, {position: -1}, {position: 0.5}, {text: 'a'.repeat(20_001)}]) {
    store.setItem(CUSTOM_TEXT_KEY, JSON.stringify({version: 1, ...start, ...fields}));
    assert.equal(readCustomText(store), null);
  }
  assert.equal(writeCustomText(start, null), false);
});

test('format and chosen text source are validated fieldwise and remembered separately for each page', () => {
  const store = memory();
  const practice = { realText: true, customText: true, durationSeconds: 30 };
  const assessment = { realText: false, durationSeconds: 60 };
  savePreferences('practice', practice, store);
  savePreferences('assessment', assessment, store);
  assert.deepEqual(loadPreferences(store), {stored: true, practice, assessment});
  assert.deepEqual(parsePreferences('{"version":1,"practice":{"realText":"true","customText":true,"text":"other"},"assessment":{"kind":"manual","realText":7}}'),
    {stored: true, practice: {customText: true}, assessment: {}});
  assert.deepEqual(parsePreferences(null).practice, {});
});

function run(text: 'real' | 'custom', correct = true) {
  const prompt = 'Nine notes: $5.50 & 2 < 3?';
  const engine = new TypingEngine({ text, inputMode: 'flow-v1', durationMs: 15000, mode: 'assessment', corpusVersion: '1',
    id: crypto.randomUUID(), prompts: [{id: 'example', text: prompt}] });
  let time = 100;
  for (const ch of (correct ? prompt : prompt.replace('N', 'n').replace('?', '!')) + ' ') {
    const event = {key: ch, code: /[a-z]/i.test(ch) ? 'Key' + ch.toUpperCase() : ch, shiftKey: /[A-Z]/.test(ch)};
    engine.keydown(event, time);
    engine.edit({ start: engine.value.length, end: engine.value.length, text: ch, pressTime: time, tracked: true }, time);
    time += 20;
  }
  engine.tick(15_100);
  const result = engine.result('2026-12-05T09:00:00.000Z')!;
  validateResult(result);
  return result;
}

test('Shift-letter codes confirm QWERTY, scoring counts case and punctuation, and the inspector groups the physical letter', () => {
  const result = run('real', false);
  const sentence = result.sentences[0]!;
  assert.equal(result.settings.qwerty, true);
  assert.equal(result.metrics.correctCharacters, sentence.promptText.length - 2);
  assert.equal(result.metrics.accuracy, (sentence.promptText.length - 2) / sentence.promptText.length * 100);
  assert.equal(result.metrics.wpm, (sentence.promptText.length - 2) * 12000 / 15000);
  const keys = summarizeResultKeys(result);
  assert.equal(keys.letters.get('n')!.attempts, 3);
  assert.equal(keys.letters.get('n')!.misses, 1);
  assert.equal(keys.letters.get('?')!.misses, 1);
  assert.equal(keys.letters.has('N'), false);
  const host = { innerHTML: '' };
  mountResultKeys(host as HTMLElement, result);
  for (const label of ['&amp;', '&lt;', '?', '$', '5']) assert.ok(host.innerHTML.includes(`<th scope="row">${label}</th>`), label);
  assert.ok(summarizePatterns([result]).words.some(word => word.word === 'Nine' && word.firstPass.missed));
});

test('saved formats round-trip and strict validation rejects an invalid setting, alphabet, prediction or drill', () => {
  for (const kind of ['real', 'custom'] as const) {
    const r = run(kind);
    assert.equal(JSON.parse(JSON.stringify(r)).settings.text, kind);
    for (const text of [null, false, 'standard', 'other']) {
      assert.throws(() => validateResult({...r, settings: {...r.settings, text}}), /settings.text/);
    }
    const unmarked = structuredClone(r);
    delete unmarked.settings.text;
    assert.throws(() => validateResult(unmarked), /promptText/);
    assert.throws(() => validateResult({...r, mode:'practice', manualDrill:{pair:'no',source:'manual'}}), /settings.text/);
    for (const invalid of ['two\nlines', 'é', 'x'.repeat(50)]) {
      const copy = structuredClone(r);
      copy.sentences[0]!.promptText = invalid;
      assert.throws(() => validateResult(copy), /promptText/);
    }
    const copy = structuredClone(r);
    copy.sentences[0]!.prediction = {featureVersion:1, baseline:{kind:'population',version:'v1'}, pairs:{}};
    assert.throws(() => validateResult(copy), /prediction eligibility/);
  }
});

test('clean real and custom inputs stay out of Suggested, Ridge history, Mistakes and pair follow-up', () => {
  for (const kind of ['real', 'custom'] as const) {
    const r = run(kind);
    assert.ok(r.sentences[0]!.eligible && Object.keys(r.sentences[0]!.pairs).length > 0);
    assert.equal(r.sentences[0]!.pairs.ni?.count, 1);
    assert.deepEqual(exampleWords([r.sentences[0]!.promptText], 'ni'), ['Nine']);
    assert.deepEqual(coachSentences(r), []);
    assert.deepEqual(ordinaryPairHistory([r]), []);
    assert.deepEqual(selectHistory([r], r.settings), []);
    assert.equal(recentPatterns([r]).checked, 0);
    assert.equal(compatibleSettings(r.settings, {...r.settings, text: undefined}), false);
  }
});

test('the real assessment bank is disjoint and fresh retests exclude submitted and final partial prompts', () => {
  const practice = new Set(selectRealPrompts('practice').map(p => p.id));
  const assessment = selectRealPrompts('assessment');
  assert.equal(assessment.length, 300);
  assert.ok(assessment.every(p => !practice.has(p.id)));
  const origin = run('real');
  origin.sentences = assessment.slice(0, 2).map((p, i) => ({...origin.sentences[0]!, promptId: p.id, submitted: i === 0}));
  const retest = resolveRetest(origin, origin.settings, assessment);
  assert.equal(retest.kind, 'retest');
  const remaining = selectRealPrompts('assessment', retest.excludedPromptIds);
  assert.equal(remaining.length, 298);
  assert.ok(remaining.every(p => !origin.sentences.some(s => s.promptId === p.id)));
  const custom: SessionResult = run('custom');
  assert.equal(resolveRetest(custom, custom.settings, assessment).kind, 'new-assessment');
});
