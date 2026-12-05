import { FIT_THRESHOLD, HISTORY_LIMIT, type CoachReadout } from './coach.ts';
import { gapPhrase } from './gap-wording.ts';
import { journeyWhy } from './journey-copy.ts';
import type { Journey } from './journey.ts';

export const extrapolationNote = 'Your speed is outside the range the model learned from (about 32–150 WPM), so its expectations are extrapolated.';

const passageCount = (n: number) => n >= HISTORY_LIMIT ? `${HISTORY_LIMIT}+` : String(n);
const timings = (n: number) => `${n} timing${n === 1 ? '' : 's'}`;

export function generalReason(coach: CoachReadout | null) {
  const count = coach ? ` (${passageCount(coach.cleanPassages)} so far)` : '';
  return `Everyday sentences in lowercase, without punctuation. Each passage you finish without a slip helps Suggested learn your typing${count}.`;
}

export function manualReason(pair: string, coach: CoachReadout | null) {
  const reason = `You chose ${pair}. These passages repeat it, underlined.`;
  const observed = coach?.observedPairs.find(p => p.pair === pair);
  if (!observed) return reason;
  const estimate = observed.gap > 0 ? `Suggested estimates your ${pair} ${gapPhrase(observed.gap)}`
    : `Your ${pair} looks about as fast as expected`;
  return `${reason} ${estimate} (${timings(observed.count)}).`;
}

export function suggestedReadiness(coach: CoachReadout, latestNonQwerty = false, journey?: Journey) {
  const { cleanPassages, fit, focus } = coach;
  const passages = `${passageCount(cleanPassages)} clean passage${cleanPassages === 1 ? '' : 's'}`;
  if (fit.stopped && fit.coverage !== null) {
    const percent = Math.round(fit.coverage * 100);
    const required = Math.round(FIT_THRESHOLD * 100);
    const coverage = percent === required ? `Just under ${required}%` : `Only ${percent}%`;
    return {
      state: 'paused',
      slot: "Suggested is paused because your recent typing doesn't fit the model well, so this block is General.",
      why: `Suggested checks its predictions against your recent passages. ${coverage} of ${fit.checks} checks fell inside its ranges (it needs ${required}%), so it's paused until your typing fits better. Keep typing General practice.`,
    };
  }
  if (focus) {
    const estimate = `Your ${focus.pair} ${gapPhrase(focus.gap)} at your speed`;
    const progress = journey?.pair === focus.pair ? journeyWhy(journey) : '';
    return { state: 'ready', slot: estimate + '.', why: [`${estimate} (${timings(focus.count)}). These passages repeat it.`, progress].filter(Boolean).join(' ') };
  }
  if (!coach.hasEvidence) return {
    state: 'empty',
    slot: 'Suggested needs clean General typing first, so this block is General.',
    why: 'Suggested looks for a letter pair that takes you longer than expected at your speed. It learns from General practice passages you finish without a slip. None are saved yet.' +
      (latestNonQwerty ? ' Your last run didn’t count: Suggested needs a physical QWERTY keyboard, which TypeForge detects as you type.' : ''),
  };
  const watch = coach.gaps[0]; // The readout ranks personal gaps with at least two timings.
  if (watch && watch.gap >= Math.log(1.1)) return {
    state: 'watching',
    slot: `Suggested is watching ${watch.pair}. It isn't sure yet, so this block is General.`,
    why: `From ${passages}, ${watch.pair} may take you longer than expected (${timings(watch.count)}). Suggested only names a pair when it's confident, so keep typing General practice.`,
  };
  if (coach.hasSetAsidePairs) return {
    state: 'watching',
    slot: 'Suggested is watching your other pairs. This block is General.',
    why: 'Keep typing General. Suggested will name another pair when enough clean timings show it takes you longer than expected.',
  };
  if (cleanPassages < 100) return {
    state: 'building', slot: 'No pair stands out yet, so this block is General.',
    why: `Suggested has read ${passages} and no letter pair stands out yet. It names a pair only when one clearly takes you longer than expected at your speed.`,
  };
  return {
    state: 'settled', slot: 'No pair is clearly slow for you, so this block is General.',
    why: `From ${passages}, none of your letter pairs clearly takes longer than expected at your speed. General practice is the best use of your time.`,
  };
}
