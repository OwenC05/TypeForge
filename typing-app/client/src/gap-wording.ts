// Shared wording for how much longer a letter pair takes than the coach expects at the typist's speed.

export type GapUnit = 'times' | 'percent';

/** The typist's time divided by the expected time, rounded to two decimals. */
export function gapRatio(logGap: number): number {
  return Math.round(Math.exp(logGap) * 100) / 100;
}

/** The unit a figure takes on its own: × from 1.5×, % below. */
export function gapUnit(logGap: number): GapUnit {
  return gapRatio(logGap) >= 1.5 ? 'times' : 'percent';
}

/**
 * "about 40% longer" below 1.5×, "about 2.2× as long" from 1.5×, "no longer" at or below 1×.
 * Pass an earlier figure's unit to keep a before-and-after comparison in one unit.
 */
export function gapAmount(logGap: number, unit: GapUnit = gapUnit(logGap)): string {
  const ratio = gapRatio(logGap);
  if (ratio <= 1) return 'no longer';
  if (unit === 'percent') return `about ${Math.round((ratio - 1) * 100)}% longer`;
  const times = Number(ratio.toFixed(1));
  return times > 1 ? `about ${times}× as long` : 'about as long';
}

/** "takes about 2.2× as long as expected", "takes about 40% longer than expected". */
export function gapPhrase(logGap: number, unit?: GapUnit): string {
  const amount = gapAmount(logGap, unit);
  return `takes ${amount} ${amount.endsWith('as long') ? 'as' : 'than'} expected`;
}
