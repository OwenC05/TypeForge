export const CHECK_LIMIT_MS = 900_000;
export type Visit = 'baseline' | 'follow-up';
export type ExperimentTag = { roundId: string; role: Visit } | { roundId: string; role: 'practice'; day: number };

/** Accepts older saved-source envelopes, including the finite Suggested format. */
export function isExperimentCheck(source: object): boolean {
  if (!('experiment' in source)) return false;
  const tag = source.experiment as ExperimentTag | undefined;
  return tag?.role === 'baseline' || tag?.role === 'follow-up';
}
