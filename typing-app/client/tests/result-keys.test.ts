import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { SentenceSummary, SessionResult } from '../src/engine.ts';
import { keyObservation, mountResultKeys, summarizeResultKeys } from '../src/result-keys.ts';

const key = (firstAttempts: number, firstErrors: number, corrected = 0) => ({
  firstAttempts, firstErrors, attempts: firstAttempts + corrected, correct: firstAttempts - firstErrors + corrected,
});
const passage = (fields: Partial<SentenceSummary> = {}): SentenceSummary => ({
  promptId: 'fixture', promptText: 'the hen', response: 'the hen', submitted: true, eligible: true,
  qualityFlags: [], diagnosticsAvailable: true, keys: {}, pairs: {}, ...fields,
});
const result = (sentences: SentenceSummary[], qwerty = true) => ({ sentences, settings: { qwerty } });

// The component publishes static, text-equivalent rows before any interaction.
function render(source: Parameters<typeof mountResultKeys>[1]) {
  const host = { innerHTML: '', textContent: '' };
  const observation = { textContent: '' };
  mountResultKeys(host as HTMLElement, source, observation as HTMLElement);
  return { html: host.innerHTML, empty: host.textContent, observation: observation.textContent };
}

test('inspect a repeated miss by rate with its denominator and retain sparse misses, clean keys and Space', () => {
  const source = result([passage({ keys: { h: key(16, 2, 12), e: key(240, 8), j: key(1, 1), a: key(4, 0) } }),
    passage({ keys: { h: key(24, 4, 6), ' ': key(5, 1) }, eligible: false })]);
  const summary = summarizeResultKeys(source);
  assert.equal(summary.attempts, 290);
  // Space has a higher rate than H when it has five attempts.
  assert.equal(keyObservation(summary), 'Space was missed on 1 of 5 first attempts (20%).');
  assert.deepEqual(summary.ranked.slice(0, 4).map(row => row.key), [' ', 'h', 'e', 'j']);
  source.sentences[1].keys[' '] = key(4, 1);
  const { observation, html } = render(source);
  assert.equal(observation, 'H was missed on 6 of 40 first attempts (15%).');
  assert.match(html, /<th scope="row">H<\/th><td>6 \/ 40 \(15%\)<\/td><td>85%/);
  assert.match(html, /<th scope="row">E<\/th><td>8 \/ 240 \(3\.3%\)/);
  assert.match(html, /<th scope="row">J<\/th><td>1 \/ 1 \(100%\) · sparse/);
  assert.match(html, /<th scope="row">A<\/th><td>0 \/ 4 \(0%\) · sparse/);
  assert.match(html, /<th scope="row">Z<\/th><td>No recorded attempts/);
  assert.match(html, /<th scope="row">Space<\/th><td>1 \/ 4 \(25%\) · sparse<\/td><td>75%<\/td><td>Space is excluded/);
});

test('rounding a rare miss preserves the distinction from zero misses and perfect accuracy', () => {
  const { observation, html } = render(result([passage({ keys: { e: key(4096, 1) } })]));
  assert.match(observation, /1 of 4096 first attempts \(<0\.1%\)/);
  assert.match(html, /<th scope="row">E<\/th><td>1 \/ 4096 \(<0\.1%\)<\/td><td>>99\.9%/);
});

test('incoming interval is the count-weighted geometric mean ending at each letter across eligible sentences', () => {
  const source = result([
    passage({ keys: { h: key(6, 0) }, pairs: {
      th: { count: 2, logSum: 2 * Math.log(100) }, ha: { count: 1, logSum: Math.log(0.012) },
    } }),
    passage({ pairs: { sh: { count: 1, logSum: Math.log(800) }, hi: { count: 2, logSum: -4000 } } }),
    passage({ eligible: false, pairs: { th: { count: 10, logSum: 0 } } }),
  ]);
  const { observation, html } = render(source);
  assert.equal(observation, 'No misses across 6 recorded first attempts.');
  assert.match(html, /200 ms · 3 intervals · sparse/);
  assert.match(html, /1\.2e-2 ms · 1 interval · sparse/);
  assert.match(html, /Unavailable · 2 intervals · sparse/);
  assert.match(html, /<th scope="row">T<\/th><td>No recorded attempts<\/td><td>—<\/td><td>No intervals/);
});

test('limited diagnostics count only tracked passages and keep letter accuracy on an unsupported layout', () => {
  const bad = passage({ diagnosticsAvailable: false, eligible: false, keys: { e: key(100, 20) } });
  const source = result([passage({ keys: { e: key(1, 0) }, pairs: { he: { count: 1, logSum: Math.log(50) } } }), bad], false);
  const { observation, html } = render(source);
  assert.equal(observation, 'No misses across 1 recorded first attempt.');
  assert.match(html, /Letter counts cover 1 of 2 passages/);
  assert.match(html, /<select>/);
  assert.doesNotMatch(html, /type="radio"|50 ms/);
  assert.match(html, /<th scope="row">E<\/th><td>0 \/ 1 \(0%\) · sparse<\/td><td>100%<\/td><td>Layout unsupported/);
  assert.match(render(result([bad])).observation, /counts are unavailable/);
  assert.match(render(result([bad])).empty, /0 of 1 passage/);
  for (const rows of [[], [passage()]]) {
    const view = render(result(rows));
    assert.match(view.observation, /No first attempts were recorded/);
    assert.match(view.empty, /No eligible incoming intervals/);
    assert.equal(view.html, '');
  }
});

test('legacy saved key counts and raw pair intervals need no new diagnostics or predictions', () => {
  const source: SessionResult = JSON.parse(readFileSync(new URL('./fixtures/legacy-v1.json', import.meta.url), 'utf8'));
  const view = render(source);
  assert.equal(view.observation, 'No misses across 3 recorded first attempts.');
  assert.match(view.html, /<th scope="row">A<\/th><td>0 \/ 1 \(0%\) · sparse<\/td><td>100%<\/td><td>100 ms · 1 interval · sparse/);
});
