import { gapAmount, gapPhrase, gapUnit, type GapUnit } from './gap-wording.ts';
import { journeyDifference, type Journey } from './journey.ts';

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
export const journeyDate = (iso: string) => dateFormat.format(new Date(iso));
const timingCount = (count: number) => `${count} timing${count === 1 ? '' : 's'}`;
const took = (gap: number) => gapPhrase(gap).replace(/^takes /, 'took ');
// Later figures keep the unit of the figure Suggested showed, so a card never sets "40% longer" against "2.1× as long".
const unitOf = (before: number | null): GapUnit | undefined => before === null ? undefined : gapUnit(before);

export function journeyChange(before: number | null, after: number) {
  const end = gapAmount(after, unitOf(before));
  if (before === null) return end;
  const start = gapAmount(before);
  for (const unit of ['× as long', '% longer']) {
    if (start.endsWith(unit) && end.endsWith(unit)) {
      return `${start.split(' ').slice(0, 2).join(' ')} → ${end.replace(/^about /, '')}`;
    }
  }
  return `${start} → ${end}`;
}

function changeRange(j: Journey) {
  const difference = journeyDifference(j.before, j.after);
  if (!difference) return '';
  // Back-transform both ends of the pointwise 95% interval on the log-time ratio.
  const percent = (drop: number) => Math.round(-100 * Math.expm1(-drop));
  const amount = (n: number) => n === 0 ? 'no change' : `${Math.abs(n)}% ${n > 0 ? 'less' : 'more'}`;
  const estimate = percent(difference.drop);
  const low = percent(difference.drop - 1.96 * difference.se);
  const high = percent(difference.drop + 1.96 * difference.se);
  const range = low === high ? amount(low) : low * high > 0
    ? `${Math.min(Math.abs(low), Math.abs(high))}–${Math.max(Math.abs(low), Math.abs(high))}% ${low > 0 ? 'less' : 'more'}`
    : `${amount(low)} to ${amount(high)}`;
  const then = journeyDate(j.start.completedAt);
  return ` Allowing for your speed, that’s ${estimate ? `about ${amount(estimate)} time than` : 'about the same time as'} on ${then} (likely ${range}).`;
}

export function journeySummary(j: Journey) {
  const day = journeyDate(j.start.completedAt);
  const start = j.before.gap === null ? `Suggested picked ${j.pair} on ${day}.` :
    `When Suggested picked it on ${day}, ${j.pair} ${took(j.before.gap)} at your speed.`;
  if (j.after.gap === null || j.after.count < 20) return `${start} Measuring: ${j.after.count} of 20 timings ${j.windowFull ? 'in the latest 200 eligible passages' : 'in General practice so far'}.`;
  if (j.state === 'caught up') {
    const ending = j.before.gap === null ? `. Suggested picked it on ${day}.` : `, from ${gapAmount(j.before.gap)} on ${day}.`;
    return `${j.pair} has caught up. It now ${gapPhrase(j.after.gap, unitOf(j.before.gap))} at your speed${ending}${changeRange(j)}`;
  }
  const baseline = j.before.gap === null ? start : `When Suggested picked it on ${day}, it ${took(j.before.gap)}.`;
  return `In General practice, ${j.pair} now ${gapPhrase(j.after.gap, unitOf(j.before.gap))} at your speed. ${baseline}${j.state === 'practising' ? ' No clear change yet.' : changeRange(j)}`;
}

export function journeyMeta(j: Journey) {
  const count = (n: number, kind: string) => `${n} ${kind} block${n === 1 ? '' : 's'}`;
  const scope = j.windowFull ? 'the latest 200 eligible passages from General practice and assessments' : 'General practice and assessments';
  return `Since ${journeyDate(j.start.completedAt)}: ${[count(j.suggested, 'Suggested'), ...(j.manual ? [count(j.manual, 'Pair')] : [])].join(' · ')} · ${timingCount(j.after.count)} in ${scope}.`;
}

export function drillJourneyLine(pair: string, j?: Journey) {
  if (!j) return `A journey for ${pair} starts with its first Suggested block.`;
  if (j.after.gap === null || j.after.count < 20) return `In General practice: measuring, ${j.after.count} of 20 timings.`;
  const label = j.state === 'practising' ? 'no clear change yet' : j.state;
  return `In General practice: ${label}, ${journeyChange(j.before.gap, j.after.gap)} since ${journeyDate(j.start.completedAt)}.`;
}

export function journeyWhy(j: Journey) {
  if (j.end || j.after.count < 20 || j.after.gap === null) return '';
  const day = journeyDate(j.start.completedAt);
  const change = journeyChange(j.before.gap, j.after.gap);
  const unit = unitOf(j.before.gap);
  const comparison = gapPhrase(j.after.gap, unit).replace('takes ' + gapAmount(j.after.gap, unit), change);
  return `Since Suggested picked it on ${day}: ${comparison} in General practice (${timingCount(j.after.count)}${j.windowFull ? ' in the latest 200 eligible passages' : ''}).`;
}

export function graduationLine(j: Journey) {
  return `${j.pair} has caught up. In General practice it now ${gapPhrase(j.after.gap!)} at your speed (${timingCount(j.after.count)}${j.windowFull ? ' in the latest 200 eligible passages' : ''} since ${journeyDate(j.start.completedAt)}). Suggested will look for your next pair.`;
}
