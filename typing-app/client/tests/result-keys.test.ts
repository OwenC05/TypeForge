import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { SentenceSummary, SessionResult } from '../src/engine.ts';
import { findingKey, keyObservation, mountResultKeys, summarizeResultKeys, typedInstead } from '../src/result-keys.ts';

const key = (firstAttempts: number, firstErrors: number, corrected = 0) => ({
  firstAttempts, firstErrors, attempts: firstAttempts + corrected, correct: firstAttempts - firstErrors + corrected,
});
const passage = (fields: Partial<SentenceSummary> = {}): SentenceSummary => ({
  promptId: 'fixture', promptText: 'the hen', response: 'the hen', submitted: true, eligible: true,
  qualityFlags: [], diagnosticsAvailable: true, keys: {}, pairs: {}, ...fields,
});
const result = (sentences: SentenceSummary[], qwerty = true) => ({ sentences, settings: { qwerty } });

// The component publishes static, text-equivalent rows before any interaction.
function render(source: Parameters<typeof mountResultKeys>[1], confusions: Parameters<typeof typedInstead>[0] = []) {
  const host = { innerHTML: '', textContent: '' };
  mountResultKeys(host as HTMLElement, source, { confusions });
  return { html: host.innerHTML, empty: host.textContent };
}
const row = (html: string, label: string) => html.match(new RegExp(`<tr><th scope="row">${label}</th>(.*?)</tr>`))?.[1];

test('inspect a repeated miss by rate with its denominator and retain sparse misses, clean keys and Space', () => {
  const source = result([passage({ keys: { h: key(16, 2, 12), e: key(240, 8), j: key(1, 1), a: key(4, 0) } }),
    passage({ keys: { h: key(24, 4, 6), ' ': key(5, 1) }, eligible: false })]);
  const summary = summarizeResultKeys(source);
  assert.equal(summary.attempts, 290);
  // Space has a higher rate than H when it has five attempts.
  assert.equal(findingKey(summary)?.key, 'h');
  assert.deepEqual(summary.ranked.slice(0, 4).map(row => row.key), [' ', 'h', 'e', 'j']);
  source.sentences[1].keys[' '] = key(4, 1);
  assert.equal(findingKey(summarizeResultKeys(source))?.misses, 6);
  const { html } = render(source);
  // The reading opens on the most-missed key; no timing column without an eligible interval.
  assert.match(html, /<h4>H<\/h4>.*Missed<\/dt><dd>6 of 40 first tries<\/dd>.*First-try accuracy<\/dt><dd>85%<\/dd>/s);
  assert.doesNotMatch(html, /Incoming time<\/th>|Incoming time<\/dt>/);
  assert.equal(row(html, 'H'), '<td class="slip">6</td><td>40</td><td>85%</td>');
  assert.equal(row(html, 'E'), '<td class="slip">8</td><td>240</td><td>96.7%</td>');
  assert.equal(row(html, 'J'), '<td class="slip">1</td><td>1</td><td>0% <small>sparse</small></td>');
  assert.equal(row(html, 'A'), '<td class="zero">0</td><td>4</td><td>100% <small>sparse</small></td>');
  assert.equal(row(html, 'Space'), '<td class="slip">1</td><td>4</td><td>75% <small>sparse</small></td>');
  // Untyped keys are named once instead of filling the table with empty rows.
  assert.equal(row(html, 'Z'), undefined);
  assert.match(html, /Not typed this run: B, C, D, F, G, I, K, L, M, N, O, P, Q, R, S, T, U, V, W, X, Y, Z\./);
  assert.match(html, /No incoming times: a passage is timed only when it is submitted with no mistakes or edits\./);
});

test('rounding a rare miss preserves the distinction from zero misses and perfect accuracy', () => {
  const source = result([passage({ keys: { e: key(4096, 1) } })]);
  assert.equal(keyObservation(summarizeResultKeys(source)), '');
  assert.equal(row(render(source).html, 'E'), '<td class="slip">1</td><td>4096</td><td>>99.9%</td>');
});

test('incoming interval is the count-weighted geometric mean ending at each letter across eligible sentences', () => {
  const source = result([
    passage({ keys: { h: key(6, 0) }, pairs: {
      th: { count: 2, logSum: 2 * Math.log(100) }, ha: { count: 1, logSum: Math.log(0.012) },
    } }),
    passage({ pairs: { sh: { count: 1, logSum: Math.log(800) }, hi: { count: 2, logSum: -4000 } } }),
    passage({ eligible: false, pairs: { th: { count: 10, logSum: 0 } } }),
  ]);
  assert.equal(keyObservation(summarizeResultKeys(source)), 'Clean run: no slips in 6 first tries.');
  assert.equal(keyObservation(summarizeResultKeys(result([passage({ keys: { h: key(1, 0) } })]))), 'Clean run: no slips in 1 first try.');
  const { html } = render(source);
  assert.match(html, /<th scope="col">Incoming time<\/th>/);
  assert.equal(row(html, 'H'), '<td class="zero">0</td><td>6</td><td>100%</td><td>200 ms · 3 intervals · sparse</td>');
  assert.match(html, /1\.2e-2 ms · 1 interval · sparse/);
  assert.match(html, /Unavailable · 2 intervals · sparse/);
  // A letter seen only as a timed destination keeps its timing; one with neither is listed as untyped.
  assert.equal(row(html, 'A'), '<td class="zero">0</td><td>0</td><td>—</td><td>1.2e-2 ms · 1 interval · sparse</td>');
  assert.equal(row(html, 'T'), undefined);
});

test('limited diagnostics count only tracked passages and keep letter accuracy on an unsupported layout', () => {
  const bad = passage({ diagnosticsAvailable: false, eligible: false, keys: { e: key(100, 20) } });
  const source = result([passage({ keys: { e: key(1, 0) }, pairs: { he: { count: 1, logSum: Math.log(50) } } }), bad], false);
  assert.equal(keyObservation(summarizeResultKeys(source)), 'No slips in 1 first try with recorded counts.');
  const { html } = render(source);
  assert.match(html, /Letter counts cover 1 of 2 passages/);
  assert.match(html, /<select>/);
  assert.doesNotMatch(html, /type="radio"|50 ms|Incoming time<\/th>/);
  assert.equal(row(html, 'E'), '<td class="zero">0</td><td>1</td><td>100% <small>sparse</small></td>');
  assert.match(html, /Incoming time needs a physical QWERTY keyboard\./);
  assert.match(keyObservation(summarizeResultKeys(result([bad]))), /counts are unavailable/);
  assert.match(render(result([bad])).empty, /0 of 1 passage/);
  for (const rows of [[], [passage()]]) {
    const view = render(result(rows));
    assert.match(keyObservation(summarizeResultKeys(result(rows))), /No first attempts were recorded/);
    assert.match(view.empty, /No first attempts or eligible intervals/);
    assert.equal(view.html, '');
  }
});

test('typed-instead lists observed substitutions, most frequent first, and stays empty without them', () => {
  assert.equal(typedInstead([]), '');
  const line = typedInstead([{ expected: 'e', actual: 'r', count: 2 }, { expected: ' ', actual: '<', count: 1 }]);
  assert.equal(line, '<p class="typed-instead"><span>Typed instead</span><span><kbd>r</kbd> for <kbd>e</kbd> ×2</span><span><kbd>&lt;</kbd> for <kbd>Space</kbd></span></p>');
  const many = Array.from({ length: 8 }, (_, i) => ({ expected: 'abcdefgh'[i]!, actual: 'z', count: 1 }));
  assert.match(typedInstead(many), /\+2 more/);
  assert.match(render(result([passage({ keys: { e: key(4, 2) } })]), [{ expected: 'e', actual: 'r', count: 2 }]).html, /<kbd>r<\/kbd> for <kbd>e<\/kbd> ×2/);
});

test('legacy saved key counts and raw pair intervals need no new diagnostics or predictions', () => {
  const source: SessionResult = JSON.parse(readFileSync(new URL('./fixtures/legacy-v1.json', import.meta.url), 'utf8'));
  assert.equal(keyObservation(summarizeResultKeys(source)), 'Clean run: no slips in 3 first tries.');
  assert.equal(row(render(source).html, 'A'), '<td class="zero">0</td><td>1</td><td>100% <small>sparse</small></td><td>100 ms · 1 interval · sparse</td>');
});
