import { loadCoachModel } from './coach-model.ts';
import { isFiniteSource, type SavedSource } from './finite-practice-result.ts';
import { compareCursor, journeyBlock, keepJourneySentence, pairJourneys, type Cursor } from './journey.ts';
import { getStorageDiagnostics, listResultsPage, listSavedSources } from './storage.ts';

/** Keep the coach's readable sentences in older records containing both timing formats. */
async function recoverMixedRows(known: Set<string>, before: Cursor | null) {
  const recovered = [];
  const savedOrder = new WeakMap<object, readonly unknown[]>();
  const currentFormat = keepJourneySentence(savedOrder);
  let cursor = before;
  for (;;) {
    const page = await listResultsPage(cursor, 100, currentFormat);
    for (const row of page) {
      if (!known.has(row.id)) recovered.push(journeyBlock(row, savedOrder.get(row.sentences[0])));
    }
    if (page.length < 100) return recovered;
    cursor = page.at(-1)!;
  }
}

export async function readJourneys(result?: SavedSource, saved?: readonly SavedSource[]) {
  const sources = saved ?? await listSavedSources();
  const prior = result ? sources.filter(s => compareCursor(s, result) < 0) : sources;
  const mixed = getStorageDiagnostics().length > 0;
  const suggested = (s: SavedSource) => isFiniteSource(s) || !!s.practiceFocus;
  if (!mixed && !(result && suggested(result)) && !prior.some(suggested)) return [];
  const blocks = prior.map(s => journeyBlock(s));
  if (mixed) {
    blocks.push(...await recoverMixedRows(new Set(prior.map(s => s.id)), result ?? null));
  }
  return pairJourneys(await loadCoachModel(), blocks, result && journeyBlock(result));
}
