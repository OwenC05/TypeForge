// Shared wording for how much longer a letter pair takes than the coach expects at the typist's speed.
// Several workers create this file byte-identically in the 5 Dec 2026 UX phase; keep it that way.

/** The typist's time divided by the expected time, rounded to two decimals. */
export function gapRatio(logGap: number): number {
  return Math.round(Math.exp(logGap) * 100) / 100;
}

/** "about 40% longer" below 1.5×, "about 2.2× as long" from 1.5×, "no longer" at or below 1×. */
export function gapAmount(logGap: number): string {
  const ratio = gapRatio(logGap);
  if (ratio <= 1) return 'no longer';
  if (ratio >= 1.5) return `about ${Number(ratio.toFixed(1))}× as long`;
  return `about ${Math.round((ratio - 1) * 100)}% longer`;
}

/** "takes about 2.2× as long as expected", "takes about 40% longer than expected". */
export function gapPhrase(logGap: number): string {
  const amount = gapAmount(logGap);
  return `takes ${amount} ${amount.endsWith('as long') ? 'as' : 'than'} expected`;
}
