import type { SentenceSummary, SessionResult } from './engine.ts';

const characters = 'abcdefghijklmnopqrstuvwxyz ';
const keyboardRows = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', ' '];
const sparseBelow = 5;
const decimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

type KeySource = { settings: Pick<SessionResult['settings'], 'qwerty'>; sentences: readonly SentenceSummary[] };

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
      for (const [key, counts] of Object.entries(sentence.keys)) {
        const letter = letters.get(key);
        if (!letter) continue;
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
type Summary = ReturnType<typeof summarizeResultKeys>;

const label = (key: string) => key === ' ' ? 'Space' : key.toUpperCase();
function percent(count: number, total: number) {
  const rate = 100 * count / total;
  if (count > 0 && rate < 0.1) return `<${decimal.format(0.1)}%`;
  if (count < total && rate > 99.9) return `>${decimal.format(99.9)}%`;
  return `${decimal.format(rate)}%`;
}
const quantity = (n: number, singular: string) => `${n} ${singular}${n === 1 ? '' : 's'}`;
const sparse = (n: number) => n > 0 && n < sparseBelow ? ' · sparse' : '';
const unavailable = (summary: Summary) => summary.tracked === 0 && summary.passages > 0;

export function keyObservation(summary: Summary) {
  if (unavailable(summary)) return 'First-attempt letter counts are unavailable for this run.';
  if (!summary.attempts) return 'No first attempts were recorded for letters or Space.';
  const row = summary.ranked[0];
  if (!row.misses) return `No misses across ${quantity(summary.attempts, 'recorded first attempt')}.`;
  const sample = row.attempts < sparseBelow ? ' This key has few observations.' : '';
  return `${label(row.key)} was missed on ${row.misses} of ${quantity(row.attempts, 'first attempt')} (${percent(row.misses, row.attempts)}).${sample}`;
}

function timing(row: Letter, summary: Summary) {
  if (row.key === ' ') return 'Space is excluded';
  if (!summary.qwerty) return 'Layout unsupported';
  if (!row.intervals) return 'No intervals';
  const ms = Math.exp(row.logSum / row.intervals);
  const time = ms > 0 && Number.isFinite(ms) ? `${ms < 0.1 ? ms.toExponential(1) : decimal.format(ms)} ms` : 'Unavailable';
  return `${time} · ${quantity(row.intervals, 'interval')}${sparse(row.intervals)}`;
}

function scores(row: Letter, summary: Summary) {
  if (!row.attempts) {
    const reason = unavailable(summary) ? 'Unavailable' : 'No recorded attempts';
    return { misses: reason, accuracy: '—' };
  }
  return {
    misses: `${row.misses} / ${row.attempts} (${percent(row.misses, row.attempts)})${sparse(row.attempts)}`,
    accuracy: percent(row.attempts - row.misses, row.attempts),
  };
}

function selectedLetter(row: Letter, summary: Summary) {
  const score = scores(row, summary);
  return `<h4>${label(row.key)}</h4><dl>
    <div><dt>Misses / first attempts</dt><dd>${score.misses}</dd></div>
    <div><dt>First-attempt accuracy</dt><dd>${score.accuracy}</dd></div>
    <div><dt>Incoming time</dt><dd>${timing(row, summary)}</dd></div>
  </dl>`;
}

function picker(summary: Summary) {
  const first = summary.ranked[0].key;
  if (!summary.qwerty) {
    return `<label class="letter-select">Inspect a letter<select>${[...characters].map(key =>
      `<option value="${key}"${key === first ? ' selected' : ''}>${label(key)}</option>`).join('')}</select></label>`;
  }
  return `<fieldset class="letter-board"><legend>Inspect a key</legend>${keyboardRows.map(line =>
    `<div class="letter-board-row">${[...line].map(key => {
      const row = summary.letters.get(key)!;
      const state = row.misses ? 'missed' : row.attempts ? 'clean' : 'unobserved';
      const count = row.attempts ? `${row.misses} ${row.misses === 1 ? 'miss' : 'misses'} in ${quantity(row.attempts, 'first attempt')}` :
        unavailable(summary) ? 'counts unavailable' : 'no recorded attempts';
      const rate = row.misses ? `<small>${percent(row.misses, row.attempts)}</small>` : '';
      return `<label class="letter-cap" data-state="${state}"><input type="radio" name="inspect-letter" value="${key}" aria-label="${label(key)}, ${count}"${key === first ? ' checked' : ''}><span>${label(key)}${rate}</span></label>`;
    }).join('')}</div>`).join('')}
    <p class="letter-legend">Underlined keys had a miss.<span class="letter-rate-note"> Their percentages show the miss rate.</span> Dotted keys have no recorded first attempts.</p></fieldset>`;
}

export function mountResultKeys(host: HTMLElement, source: KeySource, observation: HTMLElement) {
  const summary = summarizeResultKeys(source);
  observation.textContent = keyObservation(summary);
  const scope = summary.tracked < summary.passages
    ? ` Letter counts cover ${summary.tracked} of ${quantity(summary.passages, 'passage')}.` : '';
  const explanation = summary.qwerty
    ? 'Incoming time is the geometric mean from the previous letter in the same word, using eligible intervals from complete, correct, unedited passages.'
    : 'This run has no supported physical QWERTY layout for timing. Letters are listed alphabetically.';
  if (!summary.attempts && !summary.ranked.some(row => row.intervals)) {
    host.textContent = `${scope.trim()} ${summary.qwerty ? 'No eligible incoming intervals were recorded.' : 'Incoming timing requires a supported physical QWERTY layout.'}`.trim();
    return;
  }
  host.innerHTML = `<div class="letter-explorer">${picker(summary)}<div class="letter-reading" aria-live="polite" aria-atomic="true">${selectedLetter(summary.ranked[0], summary)}</div></div>
    <p class="letter-method">Each prompt position counts once, even after a correction.${scope} ${explanation} Counts below ${sparseBelow} are marked sparse.</p>
    <details class="letter-list"><summary>All letters and counts</summary><table><caption class="sr-only">First attempts and incoming letter timing for this run</caption>
      <thead><tr><th scope="col">Key</th><th scope="col">Misses / attempts</th><th scope="col">Accuracy</th><th scope="col">Incoming time</th></tr></thead>
      <tbody>${[...summary.letters.values()].map(row => {
        const score = scores(row, summary);
        return `<tr><th scope="row">${label(row.key)}</th><td>${score.misses}</td><td>${score.accuracy}</td><td>${timing(row, summary)}</td></tr>`;
      }).join('')}</tbody></table></details>`;
  host.onchange = event => {
    const control = event.target;
    if (!(control instanceof HTMLInputElement || control instanceof HTMLSelectElement)) return;
    const row = summary.letters.get(control.value);
    if (row) host.querySelector<HTMLElement>('.letter-reading')!.innerHTML = selectedLetter(row, summary);
  };
}
