import { gapAmount, gapPhrase } from './gap-wording.ts';
import type { Journey } from './journey.ts';

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
export const journeyDate = (iso: string) => dateFormat.format(new Date(iso));
const timingCount = (count: number) => `${count} timing${count === 1 ? '' : 's'}`;
const took = (gap: number) => gapPhrase(gap).replace(/^takes /, 'took ');

export function journeyChange(before: number | null, after: number) {
  const end = gapAmount(after);
  if (before === null) return end;
  const start = gapAmount(before);
  for (const unit of ['× as long', '% longer']) {
    if (start.endsWith(unit) && end.endsWith(unit)) {
      return `${start.split(' ').slice(0, 2).join(' ')} → ${end.replace(/^about /, '')}`;
    }
  }
  return `${start} → ${end}`;
}

export function journeySummary(j: Journey) {
  const day = journeyDate(j.start.completedAt);
  const start = j.before.gap === null ? `Suggested picked ${j.pair} on ${day}.` :
    `When Suggested picked it on ${day}, ${j.pair} ${took(j.before.gap)} at your speed.`;
  if (j.after.gap === null || j.after.count < 20) return `${start} Measuring: ${j.after.count} of 20 timings ${j.windowFull ? 'in the latest 200 eligible passages' : 'in General practice so far'}.`;
  if (j.state === 'caught up') {
    const ending = j.before.gap === null ? `. Suggested picked it on ${day}.` : `, from ${gapAmount(j.before.gap)} on ${day}.`;
    return `${j.pair} has caught up. It now ${gapPhrase(j.after.gap)} at your speed${ending}`;
  }
  const baseline = j.before.gap === null ? start : `When Suggested picked it on ${day}, it ${took(j.before.gap)}.`;
  return `In General practice, ${j.pair} now ${gapPhrase(j.after.gap)} at your speed. ${baseline}${j.state === 'practising' ? ' No clear change yet.' : ''}`;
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
  const comparison = gapPhrase(j.after.gap).replace('takes ' + gapAmount(j.after.gap), change);
  return `Since Suggested picked it on ${day}: ${comparison} in General practice (${timingCount(j.after.count)}${j.windowFull ? ' in the latest 200 eligible passages' : ''}).`;
}

export function graduationLine(j: Journey) {
  return `${j.pair} has caught up. In General practice it now ${gapPhrase(j.after.gap!)} at your speed (${timingCount(j.after.count)}${j.windowFull ? ' in the latest 200 eligible passages' : ''} since ${journeyDate(j.start.completedAt)}). Suggested will look for your next pair.`;
}
