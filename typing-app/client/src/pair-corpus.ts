import { shufflePrompts, type Prompt } from './corpus.ts';
import { MAX_SENTENCES } from './engine.ts';
import drills from './generated/pair-bank-v3.json' with { type: 'json' };
import measurements from './generated/measurement-bank-v3.json' with { type: 'json' };

type PairIndex<T> = Readonly<Record<string, T>>;
const words: PairIndex<readonly string[]> = drills.warmupWords;
const drillIds: PairIndex<readonly number[]> = drills.pairs;
let drillText: Map<string, string> | undefined;
let measurementText: Map<string, string> | undefined;

function passages(ids: readonly number[], text: ReadonlyMap<string, string>): Prompt[] {
  return ids.map(number => {
    const id = `tatoeba-${number}`;
    return { id, text: text.get(id)! };
  });
}

/** The distinct whole sentences available for this workout. */
export function pairPassages(pair: string): Prompt[] {
  if (!Object.hasOwn(drillIds, pair)) return [];
  drillText ??= new Map(drills.sentences.map(p => [p.id, p.text]));
  return passages(drillIds[pair]!, drillText);
}

function warmup(pair: string, random: () => number): Prompt {
  const remaining = [...words[pair]!];
  const selected: string[] = [];
  let length = 0;
  while (remaining.length && selected.length < 7) {
    const choices = selected.length ? remaining.length : Math.min(4, remaining.length);
    const [word] = remaining.splice(Math.floor(random() * choices), 1);
    const nextLength = length + (selected.length ? 1 : 0) + word!.length;
    if (nextLength <= 49) {
      selected.push(word!);
      length = nextLength;
    }
  }
  // The first prompt is saved even when time expires partway through it. Its ID
  // identifies the text and drill bank independently of the trend settings version.
  return { id: `warmup-v${drills.version}-${pair}-${selected.join('-')}`, text: selected.join(' ') };
}

export function selectPairPrompts(pair: string, random = Math.random): Prompt[] {
  const bank = pairPassages(pair);
  if (!bank.length) return [];
  const first = warmup(pair, random);
  const sentences = shufflePrompts(bank, random);
  // The engine cycles finite plans. Keep its next-passage preview and every possible
  // scored passage on real sentences after the single opening warm-up.
  const plan = [first];
  for (let i = 0; i < MAX_SENTENCES; i++) plan.push(sentences[i % sentences.length]!);
  return plan;
}

/** Reserved source sentences, in visit order. Each sentence belongs to exactly one target. */
export function measurementPassages(pair: string): Prompt[] {
  const measurementIds: PairIndex<readonly number[]> = measurements.pairs;
  if (!Object.hasOwn(measurementIds, pair)) return [];
  measurementText ??= new Map(measurements.sentences.map(p => [p.id, p.text]));
  return passages(measurementIds[pair]!, measurementText);
}

export function measurementCoverage(pair: string) {
  const coverage: PairIndex<{ available: boolean; occurrences: number }> = measurements.coverage;
  return Object.hasOwn(coverage, pair) ? { ...coverage[pair]! } : { available: false, occurrences: 0 };
}
