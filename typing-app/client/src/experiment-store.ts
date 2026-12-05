import { hasCurrentPairs } from './coach-pair-format.ts';
import { validateFinitePracticeResult, type SavedSource } from './finite-practice-result.ts';
import { normalText } from './experiment-rules.ts';
import { CURRENT_STORE, EXPERIMENT_STORE, STORE, committed, openDatabase, validateResultShape } from './storage.ts';

export const historyStores = [STORE, CURRENT_STORE];
const mutations = new WeakSet<IDBTransaction>();
export function read<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function write<T>(request: IDBRequest<T>) {
  mutations.add(request.transaction!);
  return read(request);
}

/** Callbacks await only requests made on this transaction. Every mutation reads
 * the current round under the same IndexedDB write lock as its source changes. */
export async function transact<T>(mode: IDBTransactionMode, history: boolean, work: (tx: IDBTransaction) => Promise<T>) {
  const db = await openDatabase();
  try {
    const tx = db.transaction(history ? [EXPERIMENT_STORE, ...historyStores] : [EXPERIMENT_STORE], mode);
    const finished = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('Experiment transaction aborted.'));
    });
    try {
      const value = await work(tx);
      await finished;
      if (mutations.has(tx)) committed();
      return value;
    } catch (error) {
      try { tx.abort(); } catch { /* Already settled. */ }
      await finished.catch(() => undefined);
      throw error;
    }
  } finally { db.close(); }
}

/** Freshness needs even obsolete prompts. Exposure needs compatible sources only
 * between the visits. Stream both partitions without cloning the entire history at once. */
export async function storedHistory(tx: IDBTransaction, interval?: { after: string; before: string }) {
  const texts = new Set<string>(), sources: SavedSource[] = [];
  if (interval && interval.after >= interval.before) return { texts, sources };
  await Promise.all(historyStores.map(name => new Promise<void>((resolve, reject) => {
    const partition = tx.objectStore(name);
    const request = interval
      ? partition.index('completedAt-id').openCursor(IDBKeyRange.bound([interval.after, []], [interval.before], true, true))
      : partition.openCursor();
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const item = request.result;
      if (!item) { resolve(); return; }
      const raw = item.value;
      if (raw && Array.isArray(raw.sentences)) {
        if (!interval) {
          for (const s of raw.sentences) if (typeof s?.promptText === 'string') texts.add(normalText(s.promptText));
        } else if (raw.completedAt > interval.after && raw.completedAt < interval.before) {
          try {
            if ('schemaId' in raw) sources.push(validateFinitePracticeResult(raw));
            else {
              // Preserve the original prompt order for legacy Suggested prefixes. Obsolete
              // timing rows supply no pairs; coachSentences applies the per-sentence gate.
              const projected = { ...raw, sentences: raw.sentences.filter(hasCurrentPairs) };
              validateResultShape(projected);
              sources.push({ ...projected, sentences: raw.sentences.filter((s: unknown) => s && typeof s === 'object') });
            }
          } catch { /* Unreadable results cannot supply exposure counts. */ }
        }
      }
      item.continue();
    };
  })));
  return { texts, sources };
}
