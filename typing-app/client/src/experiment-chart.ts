import { cell, counted, type RoundEvidence, type VisitEvidence } from './experiment-stats.ts';

export const percent = (value: number) => Math.round(Math.abs(value)) + '%';
const magnitude = (value: number) => value !== 0 && Math.abs(value) < .5 ? 'less than 1%' : percent(value);
const direction = (value: number) => value === 0 ? 'no difference' : magnitude(value) + (value > 0 ? ' quicker' : ' slower');
export const percentRange = ([low, high]: readonly [number, number]): [number, number] =>
  [-100 * Math.expm1(high), -100 * Math.expm1(low)];

export function describeRange([low, high]: readonly [number, number]) {
  if (low <= 0 && high >= 0) return low === high ? 'no difference' : direction(low) + ' to ' + direction(high);
  const [near, far] = low > 0 ? [low, high] : [-high, -low];
  const from = magnitude(near), to = magnitude(far);
  const amount = from === to ? to : near < .5 ? from + ' to ' + to : Math.round(near) + '–' + to;
  return amount + (low > 0 ? ' quicker' : ' slower');
}

export function typicalTime(visit: VisitEvidence | null, pair: string) {
  const mean = counted(visit) ? cell(visit.sentences, pair).mean : null;
  return mean === null ? null : Math.exp(mean);
}
export const displayTime = (ms: number | null) => ms === null ? 'Unavailable' : Math.round(ms) + ' ms';

export const axisLimit = (values: number[]) => Math.max(5, ...values.map(Math.abs)) * 1.12;
const position = (value: number, limit: number) => 50 + 50 * value / limit;
const ticks = '<div class="exp-ticks" aria-hidden="true"><span>Slower</span><span>0</span><span>Quicker</span></div>';

export function rangeBar(estimate: number, range: [number, number] | null, label: string, limit = axisLimit([estimate, ...(range ?? [])])) {
  const [low, high] = range ?? [estimate, estimate];
  const wording = range ? describeRange(range) : 'Range unavailable';
  return `<figure class="exp-range" aria-label="${label}. Estimate ${direction(estimate)}. ${wording}.">
    <div class="exp-range-axis" aria-hidden="true"><span class="exp-zero"></span>
      ${range ? `<span class="exp-interval" style="left:${position(low, limit)}%;width:${position(high, limit) - position(low, limit)}%"></span>` : ''}
      <span class="exp-point" style="left:${position(estimate, limit)}%"></span></div>${ticks}
    <figcaption>${label} · ${wording}</figcaption></figure>`;
}

export function roundDotStrip(rounds: { number: number; estimate: number }[], average: number, limit: number) {
  // Stack nearby marks vertically so equal estimates remain countable at the narrowest viewport.
  const ends: number[] = [];
  const dots = rounds.map(r => position(r.estimate, limit)).sort((a, b) => a - b).map(x => {
    let lane = ends.findIndex(last => x - last >= 4);
    if (lane === -1) lane = ends.length;
    ends[lane] = x;
    return `<span class="exp-round-dot" style="left:${x}%;bottom:${12 + 10 * lane}px"></span>`;
  }).join('');
  const values = rounds.map(r => ({ label: 'Round ' + r.number, text: direction(r.estimate) }));
  return `<div class="exp-rounds"><figure><div class="exp-range-axis" style="height:${24 + 10 * ends.length}px" aria-hidden="true">
    <span class="exp-zero"></span>${dots}<span class="exp-average" style="left:${position(average, limit)}%"></span></div>${ticks}
    <p class="sr-only">${values.map(v => v.label + ', ' + v.text + '.').join(' ')}</p>
    <figcaption>Each dot is one round. The diamond marks the average · <strong>${direction(average)}</strong>.</figcaption></figure>
    <details><summary>Round estimates</summary><table class="insight-table"><caption>Practice effect by round</caption>
    <thead><tr><th scope="col">Round</th><th scope="col">Practised vs held back</th></tr></thead>
    <tbody>${values.map(v => `<tr><th scope="row">${v.label}</th><td>${v.text}</td></tr>`).join('')}</tbody></table></details></div>`;
}

// Fixed label lanes at each endpoint keep equal or crossing times legible on narrow screens.
export function slopeChart(round: Pick<RoundEvidence, 'allocation' | 'baseline' | 'followUp'>) {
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
