import assessmentBank from './generated/assessment-bank-v2.json' with { type: 'json' };
import practiceBank from './generated/practice-bank-v2.json' with { type: 'json' };
import candidatePairs from './generated/manual-pairs-v2.json' with { type: 'json' };
import { practicePrompts, shufflePrompts, type Prompt } from './corpus.ts';
import { isPracticeWord, MAX_WORD_PASSAGES } from './word-drill.ts';
export { measurementCoverage, measurementPassages, pairPassages, selectPairPrompts } from './pair-corpus.ts';

export const assessmentPrompts = assessmentBank.sentences;
// Ship just the 100 candidate_pairs from ml/corpus/pair_frequencies.json in the standalone client.
export const manualPairs = candidatePairs.toSorted();

export function selectAssessmentPrompts(excludeIds: readonly string[], random = Math.random): Prompt[] {
  const excluded = new Set(excludeIds);
  return shufflePrompts(assessmentPrompts.filter(prompt => !excluded.has(prompt.id)), random);
}

const pairOnly: Readonly<Record<string, string>> = practiceBank.pairOnly;

// Built on the first word drill lookup. Preserve the passages reserved for individual pair workouts.
let practiceWords: Map<string, Prompt[]> | undefined;
export function wordPassages(word: string): readonly Prompt[] {
  if (!isPracticeWord(word)) return [];
  if (!practiceWords) {
    practiceWords = new Map();
    for (const prompt of [...practicePrompts, ...practiceBank.sentences]) {
      if (pairOnly[prompt.id]) continue;
      for (const token of new Set(prompt.text.split(' '))) {
        const matches = practiceWords.get(token);
        if (matches) matches.push(prompt);
        else practiceWords.set(token, [prompt]);
      }
    }
  }
  return practiceWords.get(word) ?? [];
}

export function selectWordPrompts(word: string, random = Math.random): Prompt[] {
  return shufflePrompts(wordPassages(word), random).slice(0, MAX_WORD_PASSAGES);
}
