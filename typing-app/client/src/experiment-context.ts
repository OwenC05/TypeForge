import { readCoach } from './coach.ts';
import { loadCoachModel } from './coach-model.ts';
import { createExperiment, type CheckPlan } from './experiment.ts';
import { dayNumber, localDay } from './experiment-rules.ts';
import { isExperimentCheck } from './experiment-tag.ts';
import { TARGET } from './experiment-stats.ts';
import { measurementForms, measurementBankVersion } from './pair-corpus.ts';
import { pairPositions } from './model.ts';
import { latestSavedSource } from './storage.ts';
import type { Prompt } from './engine.ts';

export const experiment = createExperiment({ measurementForms, measurementBankVersion });
export type ExperimentState = Awaited<ReturnType<typeof experiment.experimentState>>;
export type Scheduled = Extract<ExperimentState, { allocation: { practised: string } }>;
export type ResultState = Extract<ExperimentState, { kind: 'result' }>;
export type CheckReady = Extract<Awaited<ReturnType<typeof experiment.planCheck>>, { kind: 'ready' }>;

export async function readExperiment(at = new Date().toISOString()) {
  const [readout, model, latest] = await Promise.all([readCoach(), loadCoachModel(),
    latestSavedSource(row => !row.settings.text && !isExperimentCheck(row))]);
  const coach = { readout, model, qwerty: latest?.settings.qwerty === true };
  const state = await experiment.experimentState(coach, at);
  return { state, coach };
}

export const experimentHref = './experiment.html';
export const generalHref = './index.html?practice=general';
export const blockHref = (round: Scheduled) =>
  './index.html?practice=manual&pair=' + encodeURIComponent(round.allocation.practised) +
  '&duration=30&experiment=' + encodeURIComponent(round.roundId);

export function dayText(day: string, today = localDay(new Date().toISOString())) {
  const delta = dayNumber(today, day) - 1;
  if (delta === 0) return 'today';
  if (delta === 1) return 'tomorrow';
  return new Date(day + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}
export function when(at: string, day = localDay(at), today?: string) {
  return dayText(day, today) + ' ' + new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}
export function checkDeadline(at: string, day: string, today: string) {
  const lastMoment = localDay(new Date(Date.parse(at) - 1).toISOString());
  return lastMoment !== day ? dayText(lastMoment, today) : when(at, day, today);
}
export const lastPracticeDay = (round: Scheduled) => localDay(new Date(Date.parse(round.deadline) - 1).toISOString());

// Count the characters through the first whole sentence that could complete both targets.
function plannedCharacters(passages: readonly Prompt[], pairs: readonly string[], initial: Record<string, number>) {
  const counts = { ...initial };
  let characters = 0;
  for (const passage of passages) {
    characters += passage.text.length + 1;
    for (const end of pairPositions(passage.text)) {
      const pair = passage.text.slice(end - 1, end + 1);
      if (pairs.includes(pair)) counts[pair] = (counts[pair] ?? 0) + 1;
    }
    if (pairs.every(pair => (counts[pair] ?? 0) >= TARGET)) break;
  }
  return characters;
}
export function checkMinutes(pairs: readonly string[], wpm: number, ready?: CheckReady) {
  let characters = 0;
  if (ready) characters = plannedCharacters(ready.plan.passages.slice(ready.progress.typed), pairs, ready.progress.counts);
  else {
    // Before opt-in the forms and order are still unknown. Use the longest of the eight possibilities.
    const [left, right] = pairs.map(pair => measurementForms(pair));
    if (left && right) for (const a of left) for (const b of right) for (const sides of [[a,b],[b,a]]) {
      const passages: CheckPlan['passages'] = [];
      for (let i = 0; i < Math.max(a.length, b.length); i++) for (const side of sides) if (side[i]) passages.push(side[i]);
      characters = Math.max(characters, plannedCharacters(passages, pairs, {}));
    }
  }
  return Number.isFinite(wpm) && wpm > 0 && characters ? Math.min(15, Math.max(1, Math.ceil(characters / (5 * wpm)))) : null;
}
export const minuteText = (minutes: number | null) => minutes ? 'about ' + minutes + ' minute' + (minutes === 1 ? '' : 's') : 'up to 15 active minutes';
export function progressLine(state: ExperimentState) {
  switch (state.kind) {
    case 'unavailable': return '';
    case 'ready-to-start': return 'Does practice help you? Compare two of your slow pairs, ' + state.pairs.map(p => p.pair).join(' and ') + ', before and after five practice days.';
    case 'baseline-due': return state.canReveal ? 'First check saved · ready to flip the coin' : 'First check · ready when you are';
    case 'practice': return 'Day ' + state.today + ' of 8 · ' + (state.todayBlocks >= 2 ? 'today’s practice is done' : 'practise ' + state.allocation.practised + ' today (' + state.todayBlocks + ' of 2 blocks)');
    case 'follow-up-pending': return 'Second check opens ' + when(state.opensAt, state.opensDay, state.localDay);
    case 'follow-up-open': return 'Second check open until ' + when(state.closesAt, state.closesDay, state.localDay);
    case 'follow-up-late': return 'Your second check is late and still available';
    case 'result': return 'Round ' + state.roundNumber + ' result · ' + ({ helped: 'practice helped this round', slower: 'the practised pair was slower', unclear: 'no clear difference', incomplete: state.cancelled ? 'withdrawn' : 'incomplete' })[state.outcome.verdict];
  }
}
