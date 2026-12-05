import { parseCoachModel } from '../../src/coach-model.ts';
import type { Prompt, SessionResult } from '../../src/engine.ts';
import type { Banks, Checkpoint, CoachInput, Forms } from '../../src/experiment-rules.ts';
import { pairPositions } from '../../src/model.ts';
import { pairPassages, selectPairPrompts } from '../../src/pair-corpus.ts';

const vector = (value: number) => Array<number>(676).fill(value);
export function fixtureCoach(): CoachInput {
  const hash = 'a'.repeat(64);
  const model = parseCoachModel({ version: 1, modelSha256: hash, trainSha256: hash, pairFrequenciesSha256: hash,
    center: 4, low: 3, high: 6, a: vector(4), b: vector(1), sigma2: vector(0.16), tau2: vector(0.1),
    frequency: vector(1), MIN_COUNT: 4, GAP: 0.1, COACH_Z: 1, RANGE_Z: 1.28 });
  return { model, qwerty: true, readout: { observedPairs: [{ pair: 'st', gap: 0.55, count: 12 },
    { pair: 'he', gap: 0.58, count: 14 }], outside: false,
    fit: { inside: 10, checks: 11, coverage: 10 / 11, sentences: 9, stopped: false } } };
}

export function fixtureForms(pair: string): Forms {
  const form = (name: string) => ['one', 'two', 'six'].map(word => ({
    id: ['measure', pair, name, word].join('-'), text: (pair + ' ').repeat(10) + name + ' ' + word,
  }));
  return [form('alpha'), form('beta')];
}
export const fixtureBanks: Banks = { measurementForms: fixtureForms, measurementBankVersion: 'fixture-v1', drillPassages: pairPassages };

export function checkpoint(prompt: Prompt, logMs = 5, activeMs = 1_500): Checkpoint {
  const pairs: SessionResult['sentences'][number]['pairs'] = {};
  for (const end of pairPositions(prompt.text)) {
    const pair = prompt.text.slice(end - 1, end + 1);
    const row = pairs[pair] ??= { count: 0, logSum: 0 };
    row.count++; row.logSum += logMs;
  }
  return { sentence: { promptId: prompt.id, promptText: prompt.text, response: prompt.text, eligible: true, submitted: true,
    diagnosticsAvailable: true, qualityFlags: [], keys: {}, pairs }, activeMs,
    attempts: { attemptedCharacters: prompt.text.length, correctAttempts: prompt.text.length, deletedCharacters: 0 },
    qwerty: true, qualityFlags: [] };
}
export function timedResult(prompt: Prompt, at: string, ...following: Prompt[]): SessionResult {
  const sentences = [prompt, ...following].map(p => checkpoint(p).sentence);
  const n = sentences.reduce((total, s) => total + s.response.length, 0);
  return { id: crypto.randomUUID(), owner: 'guest', schemaVersion: 1, metricVersion: 1, completedAt: at, mode: 'practice',
    settings: { inputMode: 'flow-v1', durationMs: 30_000, language: 'en', corpusVersion: '1', qwerty: true },
    qualityFlags: [], eligibleForProgress: true, metrics: { elapsedMs: 30_000, correctCharacters: n,
      attemptedCharacters: n, correctAttempts: n, deletedCharacters: 0, wpm: n * 12_000 / 30_000, accuracy: 100 },
    sentences, chartSamples: [{ elapsedMs: 30_000, wpm: n * 12_000 / 30_000, accuracy: 100 }] };
}
export function pairBlock(pair: string, at: string, ...passages: Prompt[]) {
  const [warmup] = selectPairPrompts(pair, () => 0);
  const result = timedResult(warmup, at, ...passages);
  result.manualDrill = { source: 'manual', pair };
  return result;
}
