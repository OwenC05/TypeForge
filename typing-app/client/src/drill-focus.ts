import { readCoach, type CoachReadout } from './coach.ts';
import type { PairCounts, SessionResult } from './engine.ts';
import { isFiniteSource, type SavedSource } from './finite-practice-result.ts';
import { intervalLabel, observedPairTimes } from './pair-insights-data.ts';
import { progressHref } from './pair-insights.ts';
import type { PatternSource, PracticeIntent } from './pattern-stats.ts';
import { listResultsPage } from './storage.ts';
import { readJourneys } from './journey-history.ts';
import { drillJourneyLine } from './journey-copy.ts';

export function drillTarget(source: SavedSource): PracticeIntent | undefined {
  if (isFiniteSource(source)) return { kind: 'pair', pair: source.plan.pair };
  if (source.wordDrill) return { kind: 'word', word: source.wordDrill.word };
  const pair = source.manualDrill?.pair ?? source.practiceFocus?.pair;
  if (pair) return { kind: 'pair', pair };
}

export function completedLabel(source: SessionResult, title: string, repeated = false) {
  if (source.wordDrill) {
    title = `Word practice · “${source.wordDrill.word}”${source.wordDrill.passageCount === 1 ? ' · repeated passage' : ''}`;
  }
  const unit = source.settings.text ? ' s' : ' s';
  return `${title} · ${source.settings.durationMs / 1000}${unit}${repeated ? ' · repeated passage' : ''} · complete`;
}

export async function previousWordBlock(before: Pick<SessionResult, 'completedAt' | 'id'>, word: string, readPage = listResultsPage) {
  let cursor = before;
  for (;;) {
    const rows = await readPage(cursor, 100);
    const match = rows.find(row => row.wordDrill?.word === word);
    if (match || rows.length < 100) return match;
    cursor = rows[rows.length - 1]!;
  }
}

export function wordReading(source: Pick<PatternSource, 'sentences'>, word: string, previous = false) {
  let tracked = 0, right = 0, firstTries = 0, repaired = 0, wrong = 0, unfinished = 0;
  for (const sentence of source.sentences) {
    if (!sentence.diagnosticsAvailable || sentence.typingEvidence?.version !== 1) continue;
    tracked++;
    const words = sentence.promptText.match(/[a-z]+/g) ?? [];
    for (const trace of sentence.typingEvidence.words) {
      if (words[trace.index] !== word) continue;
      if (trace.firstPass !== 'unknown') firstTries++;
      if (trace.firstPass === 'correct') right++;
      if (trace.outcome === 'correct' && trace.repairCount > 0) repaired++;
      if (trace.outcome === 'incorrect') wrong++;
      if (trace.outcome === 'unfinished') unfinished++;
    }
  }
  if (!tracked && source.sentences.length) return 'Word tracking was unavailable for this block.';
  const parts = [firstTries ? `right first time ${right} of ${firstTries}` : 'no recorded first tries'];
  if (!previous && (firstTries || repaired || wrong)) parts.push(`repaired ${repaired}`, `left wrong ${wrong}`);
  if (!previous && unfinished) parts.push(`${unfinished} unfinished`);
  if (tracked < source.sentences.length) parts.push(`tracked ${tracked} of ${source.sentences.length} passages`);
  return parts.join(' · ');
}

type Marker = 'drill' | 'usual' | 'typical';
type Reading = { marker: Marker; ms: number };
type Reference = ReturnType<CoachReadout['pairTiming']> | 'loading' | 'unavailable';

/** Three to five evenly spaced whole-ms ticks, including when all readings coincide. */
export function rulerTicks(values: number[]): number[] {
  if (values.length < 2) return [];
  const min = Math.min(...values), max = Math.max(...values);
  const roughStep = Math.max(1, (max - min) / 3);
  const unit = 10 ** Math.floor(Math.log10(roughStep));
  const step = ([1, 2, 5, 10].find(n => n * unit >= roughStep) ?? 10) * unit;
  let start = Math.floor(min / step) * step;
  let end = Math.ceil(max / step) * step;
  if (end - start < 2 * step) {
    start = Math.max(0, start - step);
    end = Math.max(end, start + 2 * step);
  }
  return Array.from({ length: Math.round((end - start) / step) + 1 }, (_, i) => start + i * step);
}

const mark = (marker: Marker) => `<i class="focus-mark mark-${marker}" aria-hidden="true"></i>`;
function ruler(readings: Reading[]) {
  const ticks = rulerTicks(readings.map(r => r.ms));
  if (!ticks.length) return '';
  const first = ticks[0]!, last = ticks[ticks.length - 1]!;
  const pos = (ms: number) => 100 * (ms - first) / (last - first);
  const marks = readings.map(({ marker, ms }, i) => {
    // When timings coincide, keep their exact x positions and separate the shapes vertically.
    const near = readings.some((r, j) => i !== j && Math.abs(pos(r.ms) - pos(ms)) < 6);
    return `<span class="ruler-mark${near ? ' near-' + marker : ''}" style="left:${pos(ms)}%">${mark(marker)}</span>`;
  }).join('');
  return `<div class="focus-ruler" aria-hidden="true"><div class="ruler-axis">${ticks.map(t =>
    `<span class="ruler-tick" style="left:${pos(t)}%">${t}${t === last ? ' ms' : ''}</span>`).join('')}${marks}</div></div>`;
}

const row = (label: string, value: string, marker?: Marker) =>
  `<div><dt>${marker ? mark(marker) : ''}${label}</dt><dd>${value}</dd></div>`;
const timing = (stats: PairCounts, context = '') =>
  `<strong>${intervalLabel(stats)}</strong><span>${context}<small class="focus-count">${stats.count} timing${stats.count === 1 ? '' : 's'}</small></span>`;

export function pairReadings(drill: PairCounts | undefined, reference: Reference) {
  const values: Reading[] = [];
  const drillRow = row('in this drill', drill ? timing(drill) : 'no clean timing this block. Finish a passage without a slip to time it.', drill ? 'drill' : undefined);
  if (drill) values.push({ marker: 'drill', ms: Math.exp(drill.logSum / drill.count) });
  let usual = 'not enough ordinary typing yet. General practice adds it.';
  let usualMarker: Marker | undefined;
  let typicalRow = '';
  if (reference === 'loading') usual = 'Reading earlier typing…';
  else if (reference === 'unavailable') usual = 'Earlier typing could not be read.';
  else if (reference) {
    if (reference.usual) {
      usual = timing(reference.usual, `in ${reference.usual.from} · `);
      usualMarker = 'usual';
      values.push({ marker: 'usual', ms: Math.exp(reference.usual.logSum / reference.usual.count) });
    }
    const typical = reference.typicalMs < 1 ? 'less than 1 ms' : `about ${Math.round(reference.typicalMs)} ms`;
    typicalRow = row('typical', `<strong>${typical}</strong><span>for typists at your speed${reference.outside ? ' (extrapolated)' : ''}</span>`, 'typical');
    values.push({ marker: 'typical', ms: reference.typicalMs });
  }
  return `<dl class="focus-readings">${drillRow}${row('your usual', usual, usualMarker)}${typicalRow}</dl>${ruler(values)}`;
}

/** Render the block immediately. The historical read updates only this result's reading rows. */
export function mountDrillFocus(host: HTMLElement, source: SavedSource, target: PracticeIntent, level: 2 | 3) {
  const subject = target.kind === 'pair' ? target.pair : `“${target.word}”`;
  host.innerHTML = `<h${level} id="focus-glyph" class="focus-glyph">${subject}</h${level}><div class="focus-values"></div>`;
  const values = host.querySelector<HTMLElement>('.focus-values')!;
  if (target.kind === 'word') {
    const current = row('this block', wordReading(source, target.word));
    const render = (previous: string) => {
      values.innerHTML = `<dl class="focus-readings word-readings">${current}${previous ? row('previous block', previous) : ''}</dl>`;
    };
    render('Reading earlier typing…');
    void previousWordBlock(source, target.word).then(
      previous => render(previous ? wordReading(previous, target.word, true) : ''),
      () => render('Earlier typing could not be read.'));
    return;
  }
  const { pair } = target;
  const drill = source.settings.qwerty ? observedPairTimes(source.sentences).get(pair) : undefined;
  values.innerHTML = pairReadings(drill, 'loading');
  if (drill) {
    host.insertAdjacentHTML('beforeend', `<p class="drill-caveat">Drill passages repeat ${pair}, so they aren't a like-for-like comparison.<br><span class="drill-journey">Reading your General practice…</span> <a class="go" href="${progressHref(pair)}">${pair} in Progress →</a></p>`);
    const sentence = host.querySelector('.drill-journey')!;
    void readJourneys(source).then(journeys => {
      sentence.textContent = drillJourneyLine(pair, journeys.find(j => j.pair === pair));
    }, () => { sentence.textContent = 'General practice history could not be read.'; });
  }
  void readCoach(undefined, source).then(
    coach => { values.innerHTML = pairReadings(drill, coach.pairTiming(pair)); },
    () => { values.innerHTML = pairReadings(drill, 'unavailable'); });
}
