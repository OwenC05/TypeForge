import { scale } from './chart.ts';
import type { CoachReadout } from './coach.ts';
import { gapAmount, gapPhrase, gapRatio } from './gap-wording.ts';
import { journeyChange, journeyMeta, journeySummary } from './journey-copy.ts';
import { shortDate as journeyDate } from './display-date.ts';
import { compareCursor, type Journey } from './journey.ts';
import { extrapolationNote, suggestedReadiness } from './practice-copy.ts';

const general = './index.html?mode=practice&practice=general&text=standard';
const suggested = './index.html?mode=practice&practice=recommended';
const note = 'Suggested estimated the starting point. Later points use your timings in General practice and assessments. Some change is ordinary variation.';
const action = (pair: string, current?: string) => `<a class="go journey-action" href="${pair === current ? suggested : './index.html?mode=practice&practice=manual&pair=' + pair}">Practise ${pair} →</a>`;
const ratio = (gap: number) => `${gapRatio(gap)}×`;
const calendarDay = (date: string) => {
  const d = new Date(date);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
};

function journeyChart(j: Journey) {
  const points = [
    ...(j.before.gap === null ? [] : [{ label: 'Estimate · ' + journeyDate(j.start.completedAt), gap: j.before.gap, count: j.before.count, x: 0, start: true }]),
    ...j.days.map(day => ({ label: journeyDate(day.date), gap: day.gap, count: day.count,
      x: 1 + calendarDay(day.date) - calendarDay(j.start.completedAt), start: false })),
  ];
  if (!points.length) return '';
  const values = points.map(p => Math.exp(p.gap));
  const min = Math.min(1, ...values), max = Math.max(1.5, ...values);
  const ticks = max <= 4 ? [0, 0.5, 1, 1.5, 2, 3, 4].filter((v, i, a) =>
    (i === a.length - 1 || a[i + 1] > min) && (i === 0 || a[i - 1] < max)) : scale([min, max]).ticks;
  const low = ticks[0], high = ticks.at(-1)!;
  const y = (v: number) => 8 + (high - v) / (high - low) * 80;
  const lastDay = Math.max(1, points.at(-1)!.x);
  const x = (day: number) => (100 * day / lastDay).toFixed(2) + '%';
  const grid = ticks.map(t => `<line class="grid" x1="0" x2="100%" y1="${y(t)}" y2="${y(t)}"/>`).join('');
  const lines = j.after.count < 20 ? '' : points.slice(1).map((p, i) => `<line class="series" x1="${x(points[i].x)}" x2="${x(p.x)}" y1="${y(values[i])}" y2="${y(values[i + 1])}"/>`).join('');
  const marks = points.map((p, i) => `<circle class="dot${p.start ? '' : ' is-latest'}" cx="${x(p.x)}" cy="${y(values[i])}" r="${p.start ? 4 : 3}"/>`).join('');
  const rows = points.map(p => `<tr><th scope="row">${p.label}</th><td>${p.count}</td><td>${ratio(p.gap)}</td></tr>`).join('');
  return `<div class="journey-chart"><div class="trend" aria-hidden="true">
    <div class="journey-plot"><svg class="journey-ticks" height="96">${ticks.map(t => `<text class="axis-label" x="100%" y="${y(t) + 4}" text-anchor="end">${t}×</text>`).join('')}</svg>
    <svg height="96">${grid}<line class="journey-reference" x1="0" x2="100%" y1="${y(1)}" y2="${y(1)}"/>${lines}${marks}</svg></div>
    <div class="journey-axis"><span>${journeyDate(j.start.completedAt)}</span><span>${j.days.length ? points.at(-1)!.label : ''}</span></div>
    <p class="journey-guide"><span>Expected at your speed</span> <span>Lower is faster</span></p></div>
    <details class="journey-values"><summary>Chart values</summary><table class="insight-table"><caption>Pair timing relative to expected at your speed. Lower is faster.</caption>
    <thead><tr><th scope="col">Day</th><th scope="col">Timings</th><th scope="col">Ratio</th></tr></thead><tbody>${rows}</tbody></table></details></div>`;
}

function card(j: Journey, current?: string, level: 3 | 4 = 3) {
  // A caught-up pair leads only when Suggested has nothing to issue, so its next step is General practice.
  const done = level === 3 && j.state === 'caught up';
  return `<article class="journey-card" data-journey="${j.start.id}" tabindex="-1" aria-labelledby="journey-${j.start.id}">
    <header><h${level} class="journey-glyph" id="journey-${j.start.id}">${j.pair}</h${level}><span class="micro journey-state">${j.state}</span></header>
    <p class="journey-summary">${journeySummary(j)}${done ? ' Suggested will look for your next pair.' : ''}</p><p class="insight-note journey-meta">${journeyMeta(j)}</p>
    ${journeyChart(j)}${done ? `<a class="go journey-action" href="${general}">Practise General →</a>` : action(j.pair, current)}
    <p class="insight-note journey-note">${j.before.gap === null ? 'Points show your timings in General practice and assessments.' : note}${j.before.outside || j.after.outside ? ' ' + extrapolationNote : ''}</p></article>`;
}

function ledger(title: string, entries: Journey[]) {
  if (!entries.length) return '';
  const rows = entries.map(j => {
    const now = j.after.count < 20 || j.after.gap === null ? `Measuring · ${j.after.count}/20 timings` : gapAmount(j.after.gap);
    const reading = j.end && j.after.gap !== null ? journeyChange(j.before.gap, j.after.gap) : now;
    const date = j.end ? journeyDate(j.end.completedAt) : 'Since ' + journeyDate(j.start.completedAt);
    return `<details class="journey-row" data-row="${j.start.id}"><summary><strong>${j.pair}</strong><span>${j.end ? date : j.state}</span>
      <span>${reading}</span>${j.end ? '' : `<span>${date}</span>`}</summary></details>`;
  }).join('');
  return `<section class="journey-ledger"><h3>${title}</h3>${rows}</section>`;
}

export function showJourneys(host: HTMLElement, journeys: Journey[], coach: CoachReadout | null, latestNonQwerty: boolean) {
  const focus = coach?.focus;
  const ended = journeys.filter(j => j.end).sort((a, b) => compareCursor(b.end!, a.end!));
  const current = focus ? journeys.find(j => !j.end && j.pair === focus.pair) : journeys.find(j => !j.end) ?? ended[0];
  let top: string;
  if (current) top = card(current, focus?.pair);
  else if (focus) {
    top = `<article class="journey-card journey-next"><header><h3 class="journey-glyph">${focus.pair}</h3><span class="micro journey-state">Up next</span></header>
    <p class="journey-summary">Suggested picked ${focus.pair}: it ${gapPhrase(focus.gap)} at your speed. Its progress starts with your first Suggested block.</p>${action(focus.pair, focus.pair)}</article>`;
  } else {
    const readiness = coach && suggestedReadiness(coach, latestNonQwerty);
    const why = readiness?.state === 'building' ? readiness.why.split('. ')[0] + '.' :
      readiness?.state === 'empty' ? readiness.why.split('. ').slice(1).join('. ') : readiness?.why;
    top = `<div class="journey-empty"><p class="journey-summary">Pairs you practise appear here, with their progress in General practice. Suggested names one when a letter pair clearly takes you longer than expected at your speed.</p>
    <p class="insight-note">${why ?? 'Suggested could not read your saved timings.'}</p>
    <a class="go journey-action" href="${general}">Practise General →</a></div>`;
  }
  const others = journeys.filter(j => j !== current);
  host.innerHTML = top + (!current && coach?.outside ? `<p class="insight-note">${extrapolationNote}</p>` : '') +
    ledger('Other pairs', others.filter(j => !j.end)) +
    ledger('Caught up', ended.filter(j => j !== current));
  const byId = new Map(others.map(j => [j.start.id, j]));
  for (const row of host.querySelectorAll<HTMLDetailsElement>('.journey-row')) {
    const j = byId.get(row.dataset.row!)!;
    row.addEventListener('toggle', () => { if (row.open) expandRow(row, j, focus?.pair); });
  }
}

function expandRow(row: HTMLDetailsElement, j: Journey, current?: string) {
  if (!row.querySelector('article')) row.insertAdjacentHTML('beforeend', card(j, current, 4));
}

export function focusJourney(host: HTMLElement, journey: Journey, current?: string) {
  const row = host.querySelector<HTMLDetailsElement>(`[data-row="${CSS.escape(journey.start.id)}"]`);
  if (row) {
    row.open = true;
    expandRow(row, journey, current);
  }
  const target = host.querySelector<HTMLElement>(`[data-journey="${CSS.escape(journey.start.id)}"]`);
  target?.focus();
}
