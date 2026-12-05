import { coachSentences, legacySuggestedPair, type CoachReadout } from './coach.ts';
import type { loadCoachModel } from './coach-model.ts';
import { hasCurrentPairs } from './coach-pair-format.ts';
import type { Metrics, Prompt, RunFlag, SentenceSummary, SessionResult } from './engine.ts';
import { isFiniteSource, type SavedSource } from './finite-practice-result.ts';
import { pairPositions } from './model.ts';
import drillBank from './generated/pair-bank-v3.json' with { type: 'json' };
import { stream } from './experiment-random.ts';
import { cell, TARGET, type Allocation, type Observation, type PairNames } from './experiment-stats.ts';
import { CHECK_LIMIT_MS, type Visit } from './experiment-tag.ts';

export const PROTOCOL = 'experiment-v1' as const;
export type Forms = readonly [readonly Prompt[], readonly Prompt[]];
export interface Banks {
  measurementForms(pair: string): Forms | null;
  measurementBankVersion: string;
  drillPassages(pair: string): readonly Prompt[];
}
export interface CoachInput {
  qwerty: boolean;
  readout: Pick<CoachReadout, 'observedPairs' | 'outside' | 'fit'>;
  model: Awaited<ReturnType<typeof loadCoachModel>>;
}
export type Candidate = { pair: string; gap: number; count: number };
function closestDisjointPairs(candidates: Candidate[]): [Candidate, Candidate] | null {
  candidates.sort((a, b) => a.pair.localeCompare(b.pair));
  let best: [Candidate, Candidate] | null = null;
  let distance = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const a = candidates[i];
    for (let j = i + 1; j < candidates.length; j++) {
      const b = candidates[j];
      if (a.pair.includes(b.pair[0]) || a.pair.includes(b.pair[1])) continue;
      const diff = Math.abs(a.gap - b.gap);
      if (diff < distance) {
        best = [a, b];
        distance = diff;
      }
    }
  }
  return best;
}
export function matchPairs(coach: CoachInput, banks: Banks, used: ReadonlySet<string>) {
  const { readout, model } = coach;
  let flagged = 0, withMeasurement = 0, withDrill = 0, alreadyUsed = 0;
  const available: Candidate[] = [];
  for (const candidate of readout.observedPairs) {
    const { pair, count, gap } = candidate;
    if (!/^[a-z]{2}$/.test(pair) || !Number.isSafeInteger(count) || !Number.isFinite(gap)) continue;
    const i = (pair.charCodeAt(0) - 97) * 26 + pair.charCodeAt(1) - 97;
    const variance = model.tau2[i] * model.sigma2[i] / (model.sigma2[i] + count * model.tau2[i]);
    if (count < model.MIN_COUNT || model.frequency[i] <= 0 || gap - model.COACH_Z * Math.sqrt(variance) <= model.GAP) continue;
    flagged++;
    if (used.has(pair)) alreadyUsed++;
    if (!banks.measurementForms(pair)) continue;
    withMeasurement++;
    if (!banks.drillPassages(pair).length) continue;
    withDrill++;
    if (!used.has(pair)) available.push(candidate);
  }
  const counts = { flagged, withMeasurement, withDrill, alreadyUsed, qualifying: available.length };
  const reason = !coach.qwerty || readout.fit.stopped ? 'coach-not-ready' : flagged < 2 ? 'too-few-flagged'
    : withMeasurement < 2 ? 'measurement-unavailable' : withDrill < 2 ? 'drill-unavailable' : available.length < 2 ? 'pairs-used' : null;
  const pairs = reason ? null : closestDisjointPairs(available);
  if (!pairs) return { kind: 'unavailable' as const, reason: reason ?? 'no-disjoint-pairs', counts,
    qwerty: coach.qwerty, fitPaused: readout.fit.stopped };
  return { kind: 'ready-to-start' as const, pairs, counts, extrapolated: readout.outside };
}

export interface CheckPlan { role: Visit; pairs: PairNames; passages: Prompt[] }
export interface SavedPassage { sentence: SentenceSummary; activeMs: number }
export interface Checkpoint extends SavedPassage {
  /** First physical input time for the passage. Omit when 'at' already denotes onset. */
  startedAt?: string;
  /** Changes in engine attempt counters since the previous saved passage. */
  attempts: Pick<Metrics, 'attemptedCharacters' | 'correctAttempts' | 'deletedCharacters'>;
  qwerty: boolean;
  qualityFlags: RunFlag[];
}
export function normalText(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
/** Both visits draw from their own preassigned forms. Text and IDs are unique within the plan. */
export function freshPlan(pairs: PairNames, forms: readonly [Forms, Forms], seed: string, role: Visit, seen: ReadonlySet<string>) {
  const formRandom = stream(seed, 'forms'), orderRandom = stream(seed, 'order');
  const firstBaseline = Number(orderRandom() >= 0.5);
  const first = role === 'baseline' ? firstBaseline : Number(orderRandom() >= 0.5);
  const usedText = new Set(seen), usedIds = new Set<string>();
  const sides = forms.map((choices, i) => {
    const baseline = Number(formRandom() >= 0.5);
    const selected = choices[role === 'baseline' ? baseline : 1 - baseline];
    const passages = selected.filter(prompt => {
      const text = normalText(prompt.text);
      if (usedText.has(text) || usedIds.has(prompt.id)) return false;
      usedText.add(text); usedIds.add(prompt.id);
      return true;
    });
    const opportunities = passages.reduce((n, prompt) => n + pairPositions(prompt.text)
      .filter(end => prompt.text.slice(end - 1, end + 1) === pairs[i]).length, 0);
    return { passages, opportunities };
  });
  const coverage = { [pairs[0]]: sides[0].opportunities, [pairs[1]]: sides[1].opportunities };
  if (sides.some(side => side.opportunities < TARGET)) return { kind: 'coverage' as const, coverage };
  const passages: Prompt[] = [];
  for (let i = 0; i < Math.max(sides[0].passages.length, sides[1].passages.length); i++) {
    for (const side of [first, 1 - first]) if (sides[side].passages[i]) passages.push(sides[side].passages[i]);
  }
  return { kind: 'ready' as const, plan: { role, pairs, passages }, coverage };
}

export function observation(sentence: SentenceSummary, names: PairNames): Observation {
  const current = hasCurrentPairs(sentence);
  return { passageId: sentence.promptId, clean: current && sentence.eligible && sentence.submitted,
    eligible: sentence.eligible, submitted: sentence.submitted, currentFormat: current, qualityFlags: sentence.qualityFlags,
    pairs: Object.fromEntries(names.flatMap(pair => current && sentence.pairs[pair] ? [[pair, sentence.pairs[pair]]] : [])) };
}

/** A cursor into an immutable plan. Duplicate checkpoint IDs never add time or evidence.
 * liveMs is active time on the current passage, useful before the timer interrupts it. */
export function checkProgress(plan: CheckPlan, savedSentences: readonly SavedPassage[], liveMs = 0) {
  const seen = new Set<string>(), observations: Observation[] = [];
  let activeMs = 0;
  for (const { sentence, activeMs: ms } of savedSentences) {
    if (seen.has(sentence.promptId)) continue;
    const next = plan.passages[seen.size];
    if (next?.id !== sentence.promptId || next.text !== sentence.promptText) throw new Error('Check passage is out of order.');
    if (!Number.isFinite(ms) || ms < 0) throw new RangeError('Invalid passage active time.');
    seen.add(sentence.promptId);
    observations.push(observation(sentence, plan.pairs));
    activeMs += ms;
  }
  if (!Number.isFinite(liveMs) || liveMs < 0) throw new RangeError('Invalid live typing time.');
  activeMs += liveMs;
  const counts = Object.fromEntries(plan.pairs.map(p => [p, cell(observations, p).count]));
  const reason = plan.pairs.every(p => counts[p] >= TARGET) ? 'coverage' : activeMs >= CHECK_LIMIT_MS ? 'time'
    : seen.size >= plan.passages.length ? 'passages' : null;
  return { counts, activeMs, typed: seen.size, done: !!reason, reason, next: reason ? null : plan.passages[seen.size] };
}

export function localDay(iso: string) {
  const d = new Date(iso);
  if (!Number.isFinite(d.valueOf())) throw new RangeError('Invalid local date.');
  return [String(d.getFullYear()).padStart(4, '0'), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}
export function dayNumber(baselineDay: string, day: string) {
  return 1 + (Date.parse(day + 'T00:00:00Z') - Date.parse(baselineDay + 'T00:00:00Z')) / 86_400_000;
}
export function practiceDeadline(baseline: string) {
  const date = new Date(baseline);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + 8);
  return date.toISOString();
}
export type Block = { id: string; at: string; day: number; heldBackTimings?: number };

/** Observed intervals in an assigned Pair block, including its warm-up. */
export function heldBackTimings(sentences: readonly SentenceSummary[], heldBack: string): number {
  return sentences.reduce((total, s) => total +
    (s.eligible && s.submitted && hasCurrentPairs(s) ? s.pairs[heldBack]?.count ?? 0 : 0), 0);
}
export function schedule(blocks: readonly Block[], baselineDay: string, deadline: string, now: string) {
  const perDay = new Map<number, Block[]>();
  for (const block of blocks) {
    if (block.at > now) continue;
    const list = perDay.get(block.day) ?? [];
    list.push(block); perDay.set(block.day, list);
  }
  const completed = [...perDay].filter(([, list]) => list.length >= 2).sort(([a], [b]) => a - b);
  const today = dayNumber(baselineDay, localDay(now));
  const daysDone = Math.min(5, completed.length), daysLeft = 5 - daysDone;
  const todayBlocks = perDay.get(today)?.length ?? 0;
  const fifth = completed[4];
  const extraBlocks = [...perDay].reduce((n, [day, list]) =>
    n + (fifth && day > fifth[0] ? list.length : Math.max(0, list.length - 2)), 0);
  const anchor = fifth ? Math.max(...fifth[1].map(b => Date.parse(b.at))) : null;
  const opens = anchor !== null ? anchor + 86_400_000 : Date.parse(deadline);
  const closes = opens + 2 * 86_400_000;
  const missedDays = !fifth && Date.parse(now) >= opens ? daysLeft : 0;
  const stage: 'practice' | 'follow-up-pending' | 'follow-up-open' | 'follow-up-late' =
    !fifth && Date.parse(now) < opens ? 'practice' : Date.parse(now) < opens ? 'follow-up-pending'
    : Date.parse(now) <= closes ? 'follow-up-open' : 'follow-up-late';
  const opensAt = new Date(opens).toISOString(), closesAt = new Date(closes).toISOString();
  return { stage, today, todayBlocks, daysDone, daysLeft, extraBlocks, missedDays, fifthDay: fifth?.[0],
    deadline, deadlineDay: localDay(deadline), opensAt, opensDay: localDay(opensAt), closesAt, closesDay: localDay(closesAt) };
}

export function practiceTag(id: string, allocation: Allocation, result: SessionResult, banks: Banks,
  timing: ReturnType<typeof schedule>, reveal: string) {
  const p = allocation.practised, first = result.sentences[0];
  const bank = new Map(banks.drillPassages(p).map(prompt => [prompt.id, prompt.text]));
  const warmupWords: Readonly<Record<string, readonly string[]>> = drillBank.warmupWords;
  const words = first?.promptText.split(' ') ?? [];
  if (Date.parse(result.completedAt) - 30_000 < Date.parse(reveal) || timing.today < 1 || timing.today > 8 ||
      timing.fifthDay !== undefined && timing.today !== timing.fifthDay) throw new Error('Outside scheduled practice.');
  if (result.mode !== 'practice' || result.manualDrill?.pair !== p || result.settings.durationMs !== 30_000 ||
      result.metrics.elapsedMs !== 30_000 || !first || first.promptId !== ['warmup', 'v' + drillBank.version, p, ...words].join('-') ||
      words.length > 7 || first.promptText.length > 49 || new Set(words).size !== words.length ||
      !words.every(word => warmupWords[p]?.includes(word)) ||
      result.sentences.slice(1).some(s => bank.get(s.promptId) !== s.promptText)) throw new Error('Expected a full 30-second Pair block including its warm-up.');
  return { roundId: id, role: 'practice' as const, day: timing.today };
}

/** Exposure uses the ordinary evidence gate, including old Suggested-plan recognition.
 * A targeted drill on the control is recorded even if its typing was flagged. */
export function exposure(history: readonly SavedSource[], names: PairNames, after: string, before: string) {
  const timings = Object.fromEntries(names.map(p => [p, 0])), drills = { ...timings };
  const drillEvents: { pair: string; at: string }[] = [];
  const seen = new Set<string>();
  for (const source of history) {
    if (source.completedAt <= after || source.completedAt >= before || seen.has(source.id)) continue;
    seen.add(source.id);
    const target = isFiniteSource(source) ? source.plan.pair : source.manualDrill?.pair ?? source.practiceFocus?.pair ??
      (source.mode === 'practice' && !source.settings.text && !source.wordDrill ? legacySuggestedPair(source.sentences) : undefined);
    for (const pair of names) {
      if (target === pair || !isFiniteSource(source) && source.wordDrill?.word.includes(pair)) {
        drills[pair]++;
        drillEvents.push({ pair, at: source.completedAt });
      }
    }
    if (!isFiniteSource(source)) for (const row of coachSentences(source)) {
      for (const pair of names) timings[pair] += row.pairs[pair]?.count ?? 0;
    }
  }
  return { timings, drills, drillEvents };
}
