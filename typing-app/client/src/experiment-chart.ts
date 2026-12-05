import type { ExportedRound } from './experiment.ts';
import { cell, counted } from './experiment-stats.ts';

export const percent = (value: number) => Math.round(Math.abs(value)) + '%';
const direction = (value: number) => value === 0 ? 'no difference' : percent(value) + (value > 0 ? ' quicker' : ' slower');
export const percentRange = ([low, high]: readonly [number, number]): [number, number] =>
  [-100 * Math.expm1(high), -100 * Math.expm1(low)];

export function describeRange([low, high]: readonly [number, number]) {
  if (low > 0) return 'between ' + percent(low) + ' and ' + percent(high) + ' quicker';
  if (high < 0) return 'between ' + percent(high) + ' and ' + percent(low) + ' slower';
  return 'from ' + direction(low) + ' to ' + direction(high);
}

export function typicalTime(visit: ExportedRound['baseline'], pair: string) {
  const mean = counted(visit) ? cell(visit.sentences, pair).mean : null;
  return mean === null ? null : Math.exp(mean);
}
export const displayTime = (ms: number | null) => ms === null ? 'Unavailable' : Math.round(ms) + ' ms';

export function rangeBar(estimate: number, range: [number, number] | null, label: string) {
  const [low, high] = range ?? [estimate, estimate];
  const limit = Math.max(5, Math.abs(low), Math.abs(high), Math.abs(estimate)) * 1.12;
  const position = (n: number) => 50 + 50 * n / limit;
  const wording = range ? direction(low) + ' to ' + direction(high) : 'Range unavailable';
  return `<figure class="exp-range" aria-label="${label}. Estimate ${direction(estimate)}. ${wording}.">
    <div class="exp-range-axis" aria-hidden="true"><span class="exp-zero"></span>
      ${range ? `<span class="exp-interval" style="left:${position(low)}%;width:${position(high) - position(low)}%"></span>` : ''}
      <span class="exp-point" style="left:${position(estimate)}%"></span></div>
    <div class="exp-ticks" aria-hidden="true"><span>Slower</span><span>0</span><span>Quicker</span></div>
    <figcaption>${label} · ${wording}</figcaption></figure>`;
}

// Fixed label lanes at each endpoint keep equal or crossing times legible on narrow screens.
export function slopeChart(round: ExportedRound) {
  if (!round.allocation) return '';
  const { practised, heldBack } = round.allocation;
  const pairs = [practised, heldBack];
  const visits = [round.baseline, round.followUp];
  const values = pairs.map(pair => visits.map(visit => typicalTime(visit, pair)));
  const table = `<table class="insight-table"><caption>Typical time between letters</caption><thead><tr><th>Pair</th><th>First check</th><th>Second check</th></tr></thead><tbody>${values.map(([a,b], i) =>
    `<tr><th scope="row">${pairs[i]} · ${i ? 'held back' : 'practised'}</th><td>${displayTime(a)}</td><td>${displayTime(b)}</td></tr>`).join('')}</tbody></table>`;
  if (values.some(row => row.some(v => v === null))) return table;
  const [p, h] = values as [number[], number[]];
  const low = Math.min(...p, ...h), span = Math.max(1, Math.max(...p, ...h) - low);
  const y = (n: number) => 100 - 64 * (n - low) / span;
  const ends = [0, 1].map(i => {
    const ys = [y(p[i]), y(h[i])];
    if (Math.abs(ys[0] - ys[1]) < 19) {
      const middle = (ys[0] + ys[1]) / 2, offset = ys[0] <= ys[1] ? -10 : 10;
      return [middle + offset, middle - offset];
    }
    return ys;
  });
  const lines = [p, h].map(([a,b], i) => `<g class="${i ? 'exp-held' : 'exp-practised'}">
    <path d="M103 ${y(a)} L207 ${y(b)}" fill="none" stroke="currentColor" stroke-width="2" ${i ? 'stroke-dasharray="5 4"' : ''}/>
    <circle cx="103" cy="${y(a)}" r="3"/><circle cx="207" cy="${y(b)}" r="3"/>
    <text x="96" y="${ends[0][i] + 4}" text-anchor="end">${pairs[i]} ${displayTime(a)}</text>
    <text x="214" y="${ends[1][i] + 4}">${pairs[i]} ${displayTime(b)}</text></g>`).join('');
  const description = values.map(([before, after], i) => `The ${i ? 'held-back' : 'practised'} pair ${pairs[i]} took ${displayTime(before)} in the first check and ${displayTime(after)} in the second.`).join(' ');
  return `<figure class="exp-slope"><figcaption>Typical time between letters</figcaption><p class="sr-only">${description}</p><svg aria-hidden="true" focusable="false" viewBox="0 0 310 125">
    <text x="103" y="14" text-anchor="end">First check</text><text x="207" y="14">Second check</text>${lines}</svg>
    <p class="small">${practised} practised · ${heldBack} held back</p><details><summary>Time values</summary>${table}</details></figure>`;
}
