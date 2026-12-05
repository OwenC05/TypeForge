import type { RunFlag, SessionResult } from './engine.ts';
import { pairPassages } from './pair-corpus.ts';
import { ALGORITHM, randomSeed, stream } from './experiment-random.ts';
import { CHECK_LIMIT_MS, isExperimentCheck, type Visit } from './experiment-tag.ts';
import { checkProgress, exposure, freshPlan, heldBackTimings, localDay, matchPairs, normalText, observation,
  practiceDeadline, practiceTag, PROTOCOL, schedule, type Banks, type Block, type Candidate, type CheckPlan,
  type Checkpoint, type CoachInput, type Forms } from './experiment-rules.ts';
import { counted, pooledOutcome, roundOutcome, TARGET, type Allocation, type PairNames, type RoundEvidence, type VisitEvidence } from './experiment-stats.ts';
import { historyStores, read, storedHistory, transact, write } from './experiment-store.ts';
import { CURRENT_STORE, EXPERIMENT_STORE, sortedJson, suggestedExclusions, validateResult } from './storage.ts';

export { checkProgress, matchPairs, pooledOutcome, roundOutcome, suggestedExclusions };
export type { Banks, CheckPlan, Checkpoint, CoachInput, Visit };

interface Check {
  id: string;
  plan: CheckPlan;
  entries: Checkpoint[];
  startedAt?: string;
  completedAt?: string;
  finish?: CheckFinish;
}
export interface CheckFinish {
  /** Active time since the last saved passage, when the clock expires on an empty passage. */
  trailingActiveMs?: number;
  qwerty?: boolean;
  qualityFlags?: RunFlag[];
}
interface Round {
  open?: 'current';
  number: number;
  id: string;
  seed: string;
  protocol: typeof PROTOCOL;
  algorithm: typeof ALGORITHM;
  enteredAt: string;
  entryDay: string;
  pairs: [Candidate, Candidate];
  forms: [Forms, Forms];
  modelSha256: string;
  bankVersion: string;
  extrapolated: boolean;
  allocation?: Allocation;
  revealedAt?: string;
  baselineDay?: string;
  deadline?: string;
  checks: Partial<Record<Visit, Check>>;
  blocks: Block[];
  deviations: { code: string; at: string }[];
  exposures?: ReturnType<typeof exposure>;
  endedAt?: string;
  cancelled?: { at: string; stage: string };
}
const names = (r: Round): PairNames => [r.pairs[0].pair, r.pairs[1].pair];
const iso = (now: string | Date = new Date()) => new Date(now).toISOString();
const store = (tx: IDBTransaction) => tx.objectStore(EXPERIMENT_STORE);
async function rounds(tx: IDBTransaction): Promise<Round[]> {
  const rows: Round[] = await read(store(tx).getAll());
  if (rows.some(r => r.protocol !== PROTOCOL || r.algorithm !== ALGORITHM)) throw new Error('Unsupported experiment version.');
  return rows.sort((a, b) => a.number - b.number);
}
/** Earlier v1 blocks kept only the saved result ID. Recover their counts when the result still exists. */
async function roundsWithPracticeCounts(tx: IDBTransaction) {
  const rows = await rounds(tx);
  for (const r of rows) {
    const allocation = r.allocation;
    if (!allocation) continue;
    for (const block of r.blocks) {
      if (block.heldBackTimings !== undefined) continue;
      const sources = await Promise.all(historyStores.map(name => read<SessionResult | undefined>(tx.objectStore(name).get(block.id))));
      const saved = sources.find(s => s?.experiment?.role === 'practice' && s.experiment.roundId === r.id &&
        s.manualDrill?.pair === allocation.practised);
      if (saved) {
        try {
          validateResult(saved);
          block.heldBackTimings = heldBackTimings(saved.sentences, allocation.heldBack);
        } catch { /* A missing or unreadable historical block has an unknown count. */ }
      }
    }
  }
  return rows;
}
async function load(tx: IDBTransaction, id: string): Promise<Round> {
  const r: Round = await read(store(tx).get(id));
  if (!r || r.protocol !== PROTOCOL || r.algorithm !== ALGORITHM) throw new Error('Round unavailable.');
  return r;
}
function used(rows: readonly Round[]) {
  return new Set(rows.filter(r => !r.cancelled || Object.values(r.checks).some(c => c.entries.length))
    .flatMap(r => [...names(r)]));
}
function timing(r: Round, now: string) {
  return schedule(r.blocks, r.baselineDay!, r.deadline!, now);
}
function stage(r: Round, now: string) {
  if (r.endedAt) return 'result' as const;
  return r.allocation ? timing(r, now).stage : 'baseline-due' as const;
}
function requireVisit(r: Round, role: Visit, now: string) {
  const state = stage(r, now);
  const due = role === 'baseline' ? state === 'baseline-due' : state === 'follow-up-open' || state === 'follow-up-late';
  if (!due || now < r.enteredAt || r.checks[role]?.completedAt) throw new Error('Check is not due.');
}
function evidence(check: Check): VisitEvidence {
  let correctCharacters = 0;
  for (const { sentence } of check.entries) {
    for (let i = 0; i < sentence.response.length; i++) correctCharacters += Number(sentence.response[i] === sentence.promptText[i]);
  }
  return { qwerty: check.entries.length > 0 && check.entries.every(e => e.qwerty) && check.finish?.qwerty !== false,
    qualityFlags: [...new Set([...check.entries.flatMap(e => e.qualityFlags), ...check.finish?.qualityFlags ?? []])], correctCharacters,
    activeMs: check.entries.reduce((n, e) => n + e.activeMs, check.finish?.trailingActiveMs ?? 0),
    sentences: check.entries.map(e => observation(e.sentence, check.plan.pairs)) };
}
function checkResult(r: Round, check: Check, at: string): SessionResult {
  const v = evidence(check);
  const sum = (key: keyof Checkpoint['attempts']) => check.entries.reduce((n, e) => n + e.attempts[key], 0);
  const attemptedCharacters = sum('attemptedCharacters'), correctAttempts = sum('correctAttempts');
  const accuracy = attemptedCharacters && !v.qualityFlags.includes('invalid-input') ? correctAttempts / attemptedCharacters * 100 : null;
  const wpm = v.activeMs ? v.correctCharacters * 12_000 / v.activeMs : 0;
  return { id: check.id, owner: 'guest', schemaVersion: 1, metricVersion: 1, completedAt: at, mode: 'assessment',
    experiment: { roundId: r.id, role: check.plan.role },
    settings: { inputMode: 'flow-v1', durationMs: CHECK_LIMIT_MS, language: 'en', corpusVersion: r.bankVersion, qwerty: v.qwerty },
    qualityFlags: v.qualityFlags, eligibleForProgress: !v.qualityFlags.length,
    metrics: { elapsedMs: v.activeMs, correctCharacters: v.correctCharacters, attemptedCharacters, correctAttempts,
      accuracy, deletedCharacters: sum('deletedCharacters'), wpm },
    sentences: check.entries.map(entry => entry.sentence), chartSamples: v.activeMs ? [{ elapsedMs: v.activeMs, wpm, accuracy }] : [] };
}
const deviation = (r: Round, code: string, at: string) => {
  if (!r.deviations.some(d => d.code === code)) r.deviations.push({ code, at });
};
function relativeRound(r: Round, now: string, exposures: ReturnType<typeof exposure> | null) {
  const ms = (date: string) => Date.parse(date) - Date.parse(r.enteredAt);
  const visit = (role: Visit) => {
    const check = r.checks[role];
    if (!check) return null;
    return { ...evidence(check), startedMs: check.startedAt ? ms(check.startedAt) : null,
      completedMs: check.completedAt ? ms(check.completedAt) : null, activeMsBySentence: check.entries.map(e => e.activeMs),
      formPassageIds: check.plan.passages.map(p => p.id), stopReason: checkProgress(check.plan, check.entries, check.finish?.trailingActiveMs).reason };
  };
  const baseline = visit('baseline'), followUp = visit('follow-up');
  const end = r.endedAt ?? now;
  const s = r.deadline ? timing(r, end) : null;
  const late = !!(s && r.checks['follow-up']?.startedAt && r.checks['follow-up'].startedAt > s.closesAt);
  const window = s ? { opensMs: ms(s.opensAt), closesMs: ms(s.closesAt), missedDays: s.missedDays } : null;
  const log = r.deviations.map(d => ({ code: d.code, atMs: ms(d.at) }));
  const drillEvents = exposures?.drillEvents.map(e => ({ pair: e.pair, atMs: ms(e.at) })).sort((a, b) => a.atMs - b.atMs) ?? [];
  const firstHeld = drillEvents.find(e => e.pair === r.allocation?.heldBack);
  if (firstHeld) log.push({ code: 'held-back-drill', atMs: firstHeld.atMs });
  if (s?.missedDays && r.allocation && !log.some(d => d.code === 'missed-practice')) log.push({ code: 'missed-practice', atMs: ms(s.opensAt) });
  log.sort((a, b) => a.atMs - b.atMs);
  const lastDay = new Map<number, number>();
  const incidentalHeldBackTimings = r.allocation && r.blocks.every(b => b.heldBackTimings !== undefined)
    ? r.blocks.reduce((n, b) => n + b.heldBackTimings!, 0) : null;
  return { id: r.id, number: r.number, protocol: r.protocol, algorithm: r.algorithm, modelSha256: r.modelSha256, bankVersion: r.bankVersion,
    enteredMs: 0, pairs: names(r), candidates: r.pairs, seed: r.allocation ? r.seed : null, allocation: r.allocation ?? null,
    revealedMs: r.revealedAt ? ms(r.revealedAt) : null, endedMs: r.endedAt ? ms(r.endedAt) : null,
    baseline: baseline?.completedMs != null ? baseline : null, followUp: followUp?.completedMs != null ? followUp : null,
    unfinished: [baseline, followUp].filter(v => v && v.completedMs === null).map(v => ({
      role: v === baseline ? 'baseline' : 'follow-up', ...v })),
    practice: r.blocks.map(b => {
      const n = (lastDay.get(b.day) ?? 0) + 1; lastDay.set(b.day, n);
      return { atMs: ms(b.at), day: b.day, extra: n > 2 || s?.fifthDay !== undefined && b.day > s.fifthDay,
        heldBackTimings: b.heldBackTimings ?? null };
    }), exposures: exposures ? { timings: exposures.timings, drills: exposures.drills, drillEvents, incidentalHeldBackTimings } : null,
    deviationLog: log, deviations: log.map(d => d.code), window, late, extrapolated: r.extrapolated,
    cancelled: !!r.cancelled, cancellation: r.cancelled ? { atMs: ms(r.cancelled.at), stage: r.cancelled.stage } : null };
}

export type ExportedRound = ReturnType<typeof relativeRound>;

/** Session labels need only the local round number; no statistical replay is required. */
export async function roundNumbers() {
  return transact('readonly', false, async tx => new Map((await rounds(tx)).map(r => [r.id, r.number])));
}

export async function practiceReceipt(id: string, resultId: string, now = iso()) {
  return transact('readonly', false, async tx => {
    const r = await load(tx, id);
    const block = r.blocks.find(b => b.id === resultId);
    if (!block) return null;
    const day = r.blocks.filter(b => b.day === block.day);
    return { ordinal: day.indexOf(block) + 1,
      activeToday: !r.endedAt && localDay(block.at) === localDay(now) && !r.checks['follow-up']?.startedAt };
  });
}

export async function wasScheduledPair(result: SessionResult) {
  if (!result.manualDrill || result.settings.durationMs === 30_000) return false;
  return transact('readonly', false, async tx => (await rounds(tx)).some(r =>
    r.allocation?.practised === result.manualDrill!.pair && r.revealedAt && r.revealedAt <= result.completedAt &&
    (!r.endedAt || result.completedAt <= r.endedAt) && r.deadline && result.completedAt < r.deadline &&
    timing(r, result.completedAt).stage === 'practice'));
}
/** Recomputes both levels from the exported evidence. Saved verdicts are never inputs. */
export function replayExperiment(file: { version: string; rounds: readonly (RoundEvidence & { protocol: string; algorithm: string })[] }) {
  if (file.version !== 'typeforge-experiment-export-v1' ||
      file.rounds.some(r => r.protocol !== PROTOCOL || r.algorithm !== ALGORITHM)) throw new Error('Unsupported experiment export.');
  const results = file.rounds.map(roundOutcome);
  return { rounds: results, pooled: pooledOutcome(results) };
}

/** Bind the versioned measurement provider once. All times accept ISO strings.
 * Only startRound with optIn:true creates a round. All writes survive a reload. */
export function createExperiment(deps: Omit<Banks, 'drillPassages'> & Partial<Pick<Banks, 'drillPassages'>>) {
  const banks: Banks = { drillPassages: pairPassages, ...deps };
  async function experimentState(coach: CoachInput, now = iso()) {
    now = iso(now);
    const rows = await transact('readonly', true, roundsWithPracticeCounts);
    const r = rows.find(r => !r.endedAt) ?? rows.at(-1);
    const next = () => matchPairs(coach, banks, used(rows));
    if (!r) return next();
    const common = { roundId: r.id, roundNumber: r.number, pairs: names(r), enteredAt: r.enteredAt, entryDay: r.entryDay, baselineAt: r.checks.baseline?.completedAt,
      baselineDay: r.baselineDay, extrapolated: r.extrapolated, localDay: localDay(now) };
    if (r.endedAt) {
      const outcomes = rows.filter(row => row.endedAt).map(row => roundOutcome(relativeRound(row, now, row.exposures ?? null)));
      const window = r.deadline ? timing(r, r.endedAt) : null;
      return { ...common, kind: 'result' as const, allocation: r.allocation ?? null, outcome: outcomes.at(-1)!,
        endedAt: r.endedAt, endedDay: localDay(r.endedAt), followUpAt: r.checks['follow-up']?.completedAt,
        window: window ? { opensAt: window.opensAt, opensDay: window.opensDay, closesAt: window.closesAt, closesDay: window.closesDay } : null,
        pooled: pooledOutcome(outcomes), cancelled: r.cancelled ?? null, next: next() };
    }
    if (!r.allocation) return { ...common, kind: 'baseline-due' as const, canReveal: !!r.checks.baseline?.completedAt };
    const s = timing(r, now);
    return { ...common, ...s, kind: s.stage, allocation: r.allocation, revealedAt: r.revealedAt!, revealedDay: localDay(r.revealedAt!) };
  }
  async function startRound(coach: CoachInput, options: { optIn: boolean; now?: string }) {
    if (options.optIn !== true) throw new Error('Opt in to start a round.');
    const now = iso(options.now);
    return transact('readwrite', false, async tx => {
      const rows = await rounds(tx);
      if (rows.some(r => !r.endedAt)) throw new Error('A round is already open.');
      const match = matchPairs(coach, banks, used(rows));
      if (match.kind !== 'ready-to-start') throw new Error(match.reason);
      if (!/^[a-f0-9]{64}$/.test(coach.model.modelSha256) || !banks.measurementBankVersion ||
          banks.measurementBankVersion.length > 80) throw new Error('Missing model or bank version.');
      const [a, b] = match.pairs;
      const r: Round = { open: 'current', number: (rows.at(-1)?.number ?? 0) + 1, id: crypto.randomUUID(), enteredAt: now, entryDay: localDay(now), pairs: match.pairs,
        seed: randomSeed(), protocol: PROTOCOL, algorithm: ALGORITHM, modelSha256: coach.model.modelSha256,
        bankVersion: banks.measurementBankVersion, forms: [banks.measurementForms(a.pair)!, banks.measurementForms(b.pair)!],
        extrapolated: match.extrapolated, checks: {}, blocks: [], deviations: [] };
      await write(store(tx).add(r));
      return { roundId: r.id, pairs: names(r), enteredAt: now, entryDay: r.entryDay };
    });
  }
  async function planCheck(id: string, role: Visit, at = iso()) {
    const now = iso(at);
    return transact('readwrite', true, async tx => {
      const r = await load(tx, id);
      requireVisit(r, role, now);
      let check = r.checks[role];
      if (!check) {
        const { texts } = await storedHistory(tx);
        for (const row of await rounds(tx)) for (const c of Object.values(row.checks)) {
          for (const e of c.entries) texts.add(normalText(e.sentence.promptText));
        }
        const fresh = freshPlan(names(r), r.forms, r.seed, role, texts);
        if (fresh.kind === 'coverage') {
          if (!r.deviations.some(d => d.code === role + '-coverage')) {
            deviation(r, role + '-coverage', now);
            await write(store(tx).put(r));
          }
          return fresh;
        }
        check = r.checks[role] = { id: crypto.randomUUID(), plan: fresh.plan, entries: [] };
        await write(store(tx).put(r));
      }
      const issue = check.entries.some(e => !e.qwerty) ? 'layout' as const
        : check.entries.some(e => e.qualityFlags.length) ? 'flagged' as const : null;
      return { kind: 'ready' as const, plan: check.plan, progress: checkProgress(check.plan, check.entries),
        ...(issue ? { inputIssue: issue } : {}) };
    });
  }
  /** Save the first accepted key as an unfinished checkpoint. Its writer can replace
   * that exact snapshot until another passage starts. A reloaded tab skips it. */
  async function savePassage(id: string, role: Visit, entry: Checkpoint, at = iso(), replace?: Checkpoint) {
    const now = iso(at);
    return transact('readwrite', false, async tx => {
      const r = await load(tx, id), check = r.checks[role];
      if (!check) throw new Error('Plan the check first.');
      const previous = check.entries.find(e => e.sentence.promptId === entry.sentence.promptId);
      if (previous && sortedJson(previous) === sortedJson(entry)) {
        return checkProgress(check.plan, check.entries);
      }
      requireVisit(r, role, now);
      if (previous && (!replace || previous !== check.entries.at(-1) || previous.sentence.submitted ||
          sortedJson(previous) !== sortedJson(replace) || entry.activeMs < previous.activeMs ||
          previous.qualityFlags.some(f => !entry.qualityFlags.includes(f)))) throw new Error('Passage already saved with different evidence.');
      if (!previous && checkProgress(check.plan, check.entries).done) throw new Error('Check has ended.');
      if (!Number.isFinite(entry.activeMs) || entry.activeMs < 0 || typeof entry.qwerty !== 'boolean' ||
          !entry.sentence.response.length && !entry.attempts.attemptedCharacters ||
          !Object.values(entry.attempts).every(n => Number.isSafeInteger(n) && n >= 0) ||
          entry.attempts.correctAttempts > entry.attempts.attemptedCharacters) throw new Error('Invalid checkpoint.');
      if (previous) check.entries[check.entries.length - 1] = entry;
      else check.entries.push(entry);
      const progress = checkProgress(check.plan, check.entries);
      if (progress.activeMs > CHECK_LIMIT_MS || entry.sentence.eligible && !entry.activeMs) throw new Error('Invalid check clock.');
      validateResult(checkResult(r, check, now));
      check.startedAt ??= entry.startedAt ? iso(entry.startedAt) : now;
      requireVisit(r, role, check.startedAt);
      if (now < check.startedAt) throw new Error('Invalid check start time.');
      await write(store(tx).put(r));
      return progress;
    });
  }
  async function recordCheck(id: string, role: Visit, at = iso(), finish: CheckFinish = {}) {
    const now = iso(at);
    return transact('readwrite', true, async tx => {
      const r = await load(tx, id), c = r.checks[role];
      if (!c) throw new Error('Plan the check first.');
      if (c.completedAt) return { resultId: c.id, completedAt: c.completedAt };
      requireVisit(r, role, now);
      c.finish = finish;
      const v = evidence(c), progress = checkProgress(c.plan, c.entries, finish.trailingActiveMs);
      if (!c.startedAt || now < c.startedAt || !progress.done && counted(v)) throw new Error('Check is still in progress.');
      const result = checkResult(r, c, now);
      validateResult(result);
      if (await read(tx.objectStore(historyStores[0]).getKey(c.id)) !== undefined) throw new Error('Check ID already used.');
      await write(tx.objectStore(CURRENT_STORE).add(result));
      c.completedAt = now;
      if (v.qualityFlags.length) deviation(r, role + '-flagged', now);
      if (!v.qwerty) deviation(r, role + '-layout', now);
      if (Object.values(progress.counts).some(n => n < TARGET)) deviation(r, role + '-short', now);
      if (role === 'baseline') {
        r.baselineDay = localDay(now);
        if (!counted(v) || Object.values(progress.counts).some(n => n < TARGET)) r.endedAt = now;
        else r.deadline = practiceDeadline(now);
      } else {
        const s = timing(r, c.startedAt);
        if (s.missedDays) deviation(r, 'missed-practice', s.opensAt);
        if (c.startedAt > s.closesAt) deviation(r, 'late-follow-up', c.startedAt);
        const after = r.checks.baseline!.completedAt!;
        const history = await storedHistory(tx, { after, before: c.startedAt });
        r.exposures = exposure(history.sources, names(r), after, c.startedAt);
        r.endedAt = now;
      }
      if (r.endedAt) delete r.open;
      await write(store(tx).put(r));
      return { resultId: c.id, completedAt: now };
    });
  }
  async function revealAllocation(id: string, at = iso()) {
    const now = iso(at);
    return transact('readwrite', false, async tx => {
      const r = await load(tx, id);
      if (r.allocation) return { ...r.allocation, revealedAt: r.revealedAt! };
      if (r.endedAt || !r.checks.baseline?.completedAt || now < r.checks.baseline.completedAt) throw new Error('Complete the baseline before allocation.');
      const side = Number(stream(r.seed, 'allocation')() >= 0.5);
      r.allocation = { practised: names(r)[side], heldBack: names(r)[1 - side] };
      r.revealedAt = now;
      await write(store(tx).put(r));
      return { ...r.allocation, revealedAt: now };
    });
  }
  async function recordPractice(id: string, result: SessionResult) {
    return transact('readwrite', true, async tx => {
      const r = await load(tx, id);
      const previous = r.blocks.find(block => block.id === result.id);
      if (!r.allocation || !r.revealedAt || !previous && (r.endedAt || r.checks['follow-up']?.startedAt)) throw new Error('No scheduled practice.');
      const tag = previous ? { roundId: id, role: 'practice' as const, day: previous.day }
        : practiceTag(id, r.allocation, result, banks, timing(r, result.completedAt), r.revealedAt);
      if (result.experiment && (result.experiment.roundId !== id || result.experiment.role !== 'practice' || result.experiment.day !== tag.day)) throw new Error('Conflicting experiment tag.');
      const tagged = { ...result, experiment: tag };
      validateResult(tagged);
      const existing = await Promise.all(historyStores.map(name => read(tx.objectStore(name).get(result.id))));
      if (existing.every(Boolean)) throw new Error('Conflicting saved result IDs.');
      const partition = existing[0] ? historyStores[0] : CURRENT_STORE, saved = existing[0] ?? existing[1];
      if (saved && (saved.experiment && saved.experiment.roundId !== id ||
          sortedJson({ ...saved, experiment: tag }) !== sortedJson(tagged))) throw new Error('Conflicting saved block.');
      if (!previous) {
        await write(tx.objectStore(partition).put(tagged));
        r.blocks.push({ id: result.id, at: result.completedAt, day: tag.day,
          heldBackTimings: heldBackTimings(tagged.sentences, r.allocation.heldBack) });
        r.blocks.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
        const last = r.blocks.at(-1)!.at;
        if (timing(r, last).extraBlocks) deviation(r, 'extra-practice', last);
        await write(store(tx).put(r));
      }
      return tag;
    });
  }
  async function cancelRound(id: string, at = iso()) {
    const now = iso(at);
    return transact('readwrite', true, async tx => {
      const r = await load(tx, id);
      if (r.cancelled) return r.cancelled;
      const lastAction = [r.enteredAt, r.endedAt, r.revealedAt, r.blocks.at(-1)?.at,
        ...Object.values(r.checks).flatMap(c => [c.startedAt, c.completedAt])].filter((at): at is string => !!at).sort().at(-1)!;
      if (now < lastAction) throw new Error('Cancellation predates recorded activity.');
      r.cancelled = { at: now, stage: stage(r, now) };
      if (!r.exposures && r.checks.baseline?.completedAt) {
        const after = r.checks.baseline.completedAt, before = r.checks['follow-up']?.startedAt ?? now;
        const history = await storedHistory(tx, { after, before });
        r.exposures = exposure(history.sources, names(r), after, before);
      }
      r.endedAt ??= now;
      delete r.open;
      await write(store(tx).put(r));
      return r.cancelled;
    });
  }
  async function exportExperiment(at = iso()) {
    const now = iso(at);
    const rows = await transact('readonly', true, async tx => {
      const all = await roundsWithPracticeCounts(tx);
      const live = all.find(r => !r.endedAt && r.checks.baseline?.completedAt);
      const history = live ? await storedHistory(tx, { after: live.checks.baseline!.completedAt!, before: live.checks['follow-up']?.startedAt ?? now }) : null;
      return all.map(r => relativeRound(r, now, r.exposures ?? (r === live && history ? exposure(history.sources,
        names(r), r.checks.baseline!.completedAt!, r.checks['follow-up']?.startedAt ?? now) : null)));
    });
    const file = { version: 'typeforge-experiment-export-v1' as const, rounds: rows };
    return { ...file, outcomes: replayExperiment(file) };
  }
  return { experimentState, startRound, planCheck, savePassage, recordCheck, revealAllocation,
    recordPractice, cancelRound, suggestedExclusions, exportExperiment, deleteExperiment };
}

export async function deleteExperiment() {
  return transact('readwrite', true, async tx => {
    await write(store(tx).clear());
    for (const name of historyStores) {
      const partition = tx.objectStore(name);
      await new Promise<void>((resolve, reject) => {
        const cursor = partition.openCursor();
        cursor.onerror = () => reject(cursor.error);
        cursor.onsuccess = () => {
          const item = cursor.result;
          if (!item) { resolve(); return; }
          const row = item.value;
          if (row?.experiment) {
            if (isExperimentCheck(row)) item.delete();
            else if (row.experiment.role === 'practice') { delete row.experiment; item.update(row); }
          }
          item.continue();
        };
      });
    }
  });
}
