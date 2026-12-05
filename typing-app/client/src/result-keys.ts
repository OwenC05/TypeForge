import type { SentenceSummary, SessionResult } from './engine.ts';

const characters = 'abcdefghijklmnopqrstuvwxyz ';
const keyboardRows = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', ' '];
const sparseBelow = 5;
const decimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

type KeySource = { settings: Pick<SessionResult['settings'], 'qwerty' | 'text'>; sentences: readonly SentenceSummary[] };

interface Letter {
  key: string;
  attempts: number;
  misses: number;
  intervals: number;
  logSum: number;
}

export function summarizeResultKeys(source: KeySource) {
  const letters = new Map<string, Letter>();
  for (const key of characters) letters.set(key, { key, attempts: 0, misses: 0, intervals: 0, logSum: 0 });
  let tracked = 0;
  let attempts = 0;
  for (const sentence of source.sentences) {
    if (sentence.diagnosticsAvailable) {
      tracked++;
      for (const [expected, counts] of Object.entries(sentence.keys)) {
        const key = expected.toLowerCase();
        let letter = letters.get(key);
        if (!letter) {
          if (!source.settings.text || !/^[!-~]$/.test(expected)) continue;
          letter = { key, attempts: 0, misses: 0, intervals: 0, logSum: 0 };
          letters.set(key, letter);
        }
        letter.attempts += counts.firstAttempts;
        letter.misses += counts.firstErrors;
        attempts += counts.firstAttempts;
      }
    }
    if (!source.settings.qwerty || !sentence.eligible) continue;
    for (const [pair, counts] of Object.entries(sentence.pairs)) {
      const letter = letters.get(pair[1]);
      if (!letter || !/^[a-z]{2}$/.test(pair)) continue;
      letter.intervals += counts.count;
      letter.logSum += counts.logSum;
    }
  }
  // Prefer a miss with repeated opportunities over a one-off, then compare miss rates.
  const tier = (row: Letter) => row.misses ? (row.attempts >= sparseBelow ? 2 : 1) : 0;
  const ranked = [...letters.values()].sort((a, b) => tier(b) - tier(a)
    || b.misses * a.attempts - a.misses * b.attempts || b.attempts - a.attempts || b.intervals - a.intervals);
  return { ranked, letters, attempts, tracked, passages: source.sentences.length, qwerty: source.settings.qwerty };
}
export type KeySummary = ReturnType<typeof summarizeResultKeys>;
type Summary = KeySummary;

export const keyLabel = (key: string) => key === ' ' ? 'Space' : key.toUpperCase();
const label = keyLabel;
export function percent(count: number, total: number) {
  const rate = 100 * count / total;
  if (count > 0 && rate < 0.1) return `<${decimal.format(0.1)}%`;
  if (count < total && rate > 99.9) return `>${decimal.format(99.9)}%`;
  return `${decimal.format(rate)}%`;
}
const quantity = (n: number, singular: string, plural = `${singular}s`) => `${n} ${n === 1 ? singular : plural}`;
const sparse = (n: number) => n > 0 && n < sparseBelow ? ' · sparse' : '';
const unavailable = (summary: Summary) => summary.tracked === 0 && summary.passages > 0;
export const isSparse = (attempts: number) => attempts < sparseBelow;

export function keyObservation(summary: Summary) {
  if (unavailable(summary)) return 'First-attempt letter counts are unavailable for this run.';
  if (!summary.attempts) return 'No first attempts were recorded for letters or Space.';
  const row = summary.ranked[0];
  if (!row.misses) return `No misses across ${quantity(summary.attempts, 'recorded first attempt')}.`;
  const sample = row.attempts < sparseBelow ? ' This key has few observations.' : '';
  return `${label(row.key)} was missed on ${row.misses} of ${quantity(row.attempts, 'first attempt')} (${percent(row.misses, row.attempts)}).${sample}`;
}

function timing(row: Letter) {
  if (row.key === ' ') return 'Not timed';
  if (!row.intervals) return '—';
  const ms = Math.exp(row.logSum / row.intervals);
  const time = ms > 0 && Number.isFinite(ms) ? `${ms < 0.1 ? ms.toExponential(1) : decimal.format(ms)} ms` : 'Unavailable';
  return `${time} · ${quantity(row.intervals, 'interval')}${sparse(row.intervals)}`;
}
/** Incoming time appears only when this run recorded at least one eligible interval. */
const timed = (summary: Summary) => summary.qwerty && summary.ranked.some(row => row.intervals > 0);

function selectedLetter(row: Letter, summary: Summary) {
  const missed = !row.attempts ? (unavailable(summary) ? 'Unavailable' : 'Not typed this run')
    : `${row.misses} of ${quantity(row.attempts, 'first try', 'first tries')}${sparse(row.attempts)}`;
  const accuracy = row.attempts ? percent(row.attempts - row.misses, row.attempts) : '—';
  return `<h4>${label(row.key)}</h4><dl>
    <div><dt>Missed</dt><dd>${missed}</dd></div>
    <div><dt>First-try accuracy</dt><dd>${accuracy}</dd></div>
    ${timed(summary) ? `<div><dt>Incoming time</dt><dd>${timing(row)}</dd></div>` : ''}
  </dl>`;
}

function picker(summary: Summary, first: string) {
  if (!summary.qwerty) {
    return `<label class="letter-select">Inspect a letter<select>${[...characters].map(key =>
      `<option value="${key}"${key === first ? ' selected' : ''}>${label(key)}</option>`).join('')}</select></label>`;
  }
  return `<fieldset class="letter-board"><legend>Select a key to inspect it</legend>${keyboardRows.map(line =>
    `<div class="letter-board-row">${[...line].map(key => {
      const row = summary.letters.get(key)!;
      const state = row.misses ? 'missed' : row.attempts ? 'clean' : 'unobserved';
      const count = row.attempts ? `${row.misses} ${row.misses === 1 ? 'miss' : 'misses'} in ${quantity(row.attempts, 'first attempt')}` :
        unavailable(summary) ? 'counts unavailable' : 'no recorded attempts';
      const rate = row.misses ? `<small>${percent(row.misses, row.attempts)}</small>` : '';
      return `<label class="letter-cap" data-state="${state}"><input type="radio" name="inspect-letter" value="${key}" aria-label="${label(key)}, ${count}"${key === first ? ' checked' : ''}><span>${label(key)}${rate}</span></label>`;
    }).join('')}</div>`).join('')}
    <p class="letter-legend">Underlined keys had a miss, with its rate. Dotted keys weren’t typed.</p></fieldset>`;
}

export type Confusion = { expected: string; actual: string; count: number };
const esc = (text: string) => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const glyph = (key: string) => key === ' ' ? 'Space' : esc(key);

/** Aligned first-attempt substitutions, most frequent first: "r for e ×2". */
export function typedInstead(confusions: readonly Confusion[], limit = 6) {
  if (!confusions.length) return '';
  const shown = confusions.slice(0, limit).map(row =>
    `<span><kbd>${glyph(row.actual)}</kbd> for <kbd>${glyph(row.expected)}</kbd>${row.count > 1 ? ` ×${row.count}` : ''}</span>`).join('');
  const more = confusions.length > limit ? `<span class="insight-note">+${confusions.length - limit} more</span>` : '';
  return `<p class="typed-instead"><span>Typed instead</span>${shown}${more}</p>`;
}

export const keysMethod = 'Each prompt position counts once, even after a correction. Incoming time is the geometric mean of intervals from the previous letter in the same word, using passages submitted with no mistakes or edits. Counts below 5 are marked sparse.';

/** Keyboard inspector, typed-instead line and the full counts. The caller writes the finding text. */
export function mountResultKeys(host: HTMLElement, source: KeySource, options: { confusions?: readonly Confusion[] } = {}) {
  const summary = summarizeResultKeys(source);
  const scope = summary.tracked < summary.passages
    ? `Letter counts cover ${summary.tracked} of ${quantity(summary.passages, 'passage')}.` : '';
  if (!summary.attempts && !summary.ranked.some(row => row.intervals)) {
    host.textContent = `${scope} ${summary.qwerty ? 'No first attempts or eligible intervals were recorded.' : 'Incoming timing requires a supported physical QWERTY layout.'}`.trim();
    return;
  }
  const withTiming = timed(summary);
  const typed = [...summary.letters.values()].filter(row => row.attempts || row.intervals);
  const untyped = [...summary.letters.values()].filter(row => !row.attempts && !row.intervals).map(row => label(row.key));
  const rows = typed.map(row => {
    const accuracy = row.attempts ? percent(row.attempts - row.misses, row.attempts) + (sparse(row.attempts) ? ' <small>sparse</small>' : '') : '—';
    return `<tr><th scope="row">${esc(label(row.key))}</th><td class="${row.misses ? 'slip' : 'zero'}">${row.misses}</td><td>${row.attempts}</td><td>${accuracy}</td>${withTiming ? `<td>${timing(row)}</td>` : ''}</tr>`;
  }).join('');
  const first = summary.ranked.find(row => characters.includes(row.key))!;
  host.innerHTML = `<div class="letter-explorer">${picker(summary, first.key)}<div class="letter-reading" aria-live="polite" aria-atomic="true">${selectedLetter(first, summary)}</div></div>
    ${typedInstead(options.confusions ?? [])}
    ${scope ? `<p class="insight-note">${scope}</p>` : ''}
    <details class="letter-list"><summary>All keys and counts</summary><div class="table-scroll"><table class="insight-table"><caption class="sr-only">First attempts${withTiming ? ' and incoming letter timing' : ''} for this run</caption>
      <thead><tr><th scope="col">Key</th><th scope="col">Missed</th><th scope="col">First tries</th><th scope="col">Accuracy</th>${withTiming ? '<th scope="col">Incoming time</th>' : ''}</tr></thead>
      <tbody>${rows}</tbody></table></div>
      ${untyped.length ? `<p class="insight-note">Not typed this run: ${untyped.join(', ')}.</p>` : ''}
      ${summary.qwerty ? (withTiming ? '' : '<p class="insight-note">No incoming times: a passage is timed only when it is submitted with no mistakes or edits.</p>')
        : '<p class="insight-note">Incoming time needs a physical QWERTY keyboard.</p>'}</details>`;
  host.onchange = event => {
    const control = event.target;
    if (!(control instanceof HTMLInputElement || control instanceof HTMLSelectElement)) return;
    const row = summary.letters.get(control.value);
    if (row) host.querySelector<HTMLElement>('.letter-reading')!.innerHTML = selectedLetter(row, summary);
  };
}
