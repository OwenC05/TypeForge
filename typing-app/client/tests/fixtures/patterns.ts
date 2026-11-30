import type { PatternSource } from '../../src/pattern-stats.ts';

type Sentence = PatternSource['sentences'][number];
type Evidence = NonNullable<Sentence['typingEvidence']>;
type Word = Evidence['words'][number];

export function word(index: number, fields: Partial<Word> = {}): Word {
  return {
    index, firstPass: 'correct', outcome: 'correct', edited: false,
    pairAttempts: [], pairMisses: [], swaps: [], repairCount: 0, removedCharacters: 0,
    timedRepairs: 0, recoveryMs: 0, ...fields,
  };
}

export function passage(text: string, words: Word[], confusions: Evidence['confusions'] = []): Sentence {
  return { promptText: text, diagnosticsAvailable: true, typingEvidence: { version: 1, words, confusions } };
}

export function run(id: string, sentences: Sentence[], fields: Partial<PatternSource> = {}): PatternSource {
  return {
    id, sentences, mode: 'practice', qualityFlags: [],
    settings: { inputMode: 'flow-v1', durationMs: 30000, language: 'en', qwerty: true, corpusVersion: '1' },
    ...fields,
  };
}

export function patternRuns() {
  // Each array is an independent capture. Unfinished "before" has an observed pair but no word score.
  const repairedWord = (index: number, swaps: number[], fields: Partial<Word> = {}) =>
    word(index, { firstPass: 'missed', edited: true, pairAttempts: [0], pairMisses: [0], swaps,
      repairCount: 1, removedCharacters: 2, timedRepairs: 1, recoveryMs: 480, ...fields });
  return [
    run('recent', [
      passage('because before because', [
        repairedWord(0, [0]), word(1, { pairAttempts: [0, 1, 2, 3, 4], cleanMs: 500 }),
        word(2, { pairAttempts: [0, 1, 2, 3, 4, 5], cleanMs: 600 }),
      ], [{ expected: 'b', actual: 'e', count: 1 }]),
      passage('before', [word(0, { firstPass: 'unknown', outcome: 'unfinished', pairAttempts: [0], pairMisses: [0] })]),
    ]),
    run('earlier', [passage('because because', [
      repairedWord(0, [], { repairCount: 2, timedRepairs: 1, recoveryMs: 120, removedCharacters: 3, outcome: 'incorrect' }),
      word(1, { pairAttempts: [0, 1, 2, 3, 4, 5], cleanMs: 700 }),
    ], [{ expected: 'b', actual: 'e', count: 2 }])], { mode: 'assessment' }),
  ];
}
