import { shufflePrompts, type Prompt } from './corpus.ts';
import { MAX_SENTENCES } from './engine.ts';
import drills from './generated/pair-bank-v3.json' with { type: 'json' };
import measurements from './generated/measurement-bank-v4.json' with { type: 'json' };

type PairIndex<T> = Readonly<Record<string, T>>;
const words: PairIndex<readonly string[]> = drills.warmupWords;
const drillIds: PairIndex<readonly number[]> = drills.pairs;
let drillText: Map<string, string> | undefined;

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

export const measurementBankVersion = measurements.version;

interface MeasurementPair {
  forms: { A: readonly Prompt[]; B: readonly Prompt[] };
  occurrences: readonly number[];
}

const measuredPairs: PairIndex<MeasurementPair> = measurements.pairs;

function measuredPair(pair: string) {
  return Object.hasOwn(measuredPairs, pair) ? measuredPairs[pair] : undefined;
}

/** Ordered, disjoint whole passages for the two experiment checks. */
export function measurementForms(pair: string): readonly [Prompt[], Prompt[]] | null {
  const entry = measuredPair(pair);
  if (!entry || !entry.occurrences.every(count => count >= measurements.minimumOccurrencesPerForm)) return null;
  return [entry.forms.A.map(p => ({ ...p })), entry.forms.B.map(p => ({ ...p }))];
}

/** All reserved passages, in form A order followed by form B order. */
export function measurementPassages(pair: string): Prompt[] {
  const entry = measuredPair(pair);
  return entry ? [...entry.forms.A, ...entry.forms.B].map(p => ({ ...p })) : [];
}

export function measurementCoverage(pair: string) {
  const counts = measuredPair(pair)?.occurrences;
  const forms: [number, number] = [counts?.[0] ?? 0, counts?.[1] ?? 0];
  return {
    available: forms.every(count => count >= measurements.minimumOccurrencesPerForm),
    occurrences: forms[0] + forms[1],
    forms,
  };
}
