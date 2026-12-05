import {
  isPatternDrill, pairPracticeIntent, recentPatterns, summarizePatterns, wordPracticeIntent,
  type PairStats, type PatternSource, type PatternSummary, type PracticeIntent, type WordStats,
} from './pattern-stats.ts';
import { typedInstead } from './result-keys.ts';

export type { PatternSource, PracticeIntent } from './pattern-stats.ts';
export interface PatternOptions {
  /** Return a real exercise URL for this intent, or undefined when the bank cannot supply it. */
  practiceHref?: (intent: PracticeIntent) => string | undefined;
  /** Optional additional drill provenance supplied by the caller. */
  isAdditionalDrill?: (source: PatternSource) => boolean;
  /** Set when the caller supplied an incomplete history read. */
  historyIncomplete?: boolean;
  /** Heading level for the section labels: 3 inside a result, 2 on a page. */
  level?: 2 | 3;
}
type Scope = 'run' | 'history';

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  return el;
}
const quantity = (value: number, noun: string, plural = noun + 's') => `${value} ${value === 1 ? noun : plural}`;
const fraction = (count: number, total: number) => total ? `${count}/${total}` : '—';
const meanMs = (sum: number, n: number) => `${Math.round(sum / n)} ms`;
const general = './index.html?mode=practice&practice=general';

/** A labelled ledger section: mono label beside the content. */
export function insightSection(label: string, level: 2 | 3 = 3, id?: string) {
  const section = node('section', undefined, 'insight');
  const heading = node(level === 2 ? 'h2' : 'h3', label, 'insight-label');
  const body = node('div', undefined, 'insight-body');
  if (id) { heading.id = id; section.setAttribute('aria-labelledby', id); }
  section.append(heading, body);
  return { section, body };
}

function cell(row: HTMLTableRowElement, text: string, className = '') {
  const td = row.insertCell();
  td.textContent = text;
  if (className) td.className = className;
  return td;
}
function count(row: HTMLTableRowElement, value: number) { return cell(row, String(value), value ? 'slip' : 'zero'); }

function table(caption: string, headings: string[]) {
  const wrap = node('div', undefined, 'table-scroll');
  const el = node('table', undefined, 'insight-table');
  el.createCaption().textContent = caption;
  el.caption!.className = 'sr-only';
  const head = el.createTHead().insertRow();
  for (const label of headings) {
    const th = node('th', label, label === 'Missed in' ? 'words' : undefined);
    th.scope = 'col';
    head.append(th);
  }
  wrap.append(el);
  return { wrap, body: el.createTBody() };
}
function subject(row: HTMLTableRowElement, text: string) {
  const th = node('th', text);
  th.scope = 'row';
  row.append(th);
}

function practiceCell(row: HTMLTableRowElement, intent: PracticeIntent | undefined, options: PatternOptions) {
  const td = row.insertCell();
  if (!intent || !options.practiceHref) return;
  const href = options.practiceHref(intent);
  const target = intent.kind === 'word' ? intent.word : intent.pair;
  const link = node('a', href ? 'practise →' : 'general →', 'go');
  link.href = href ?? general;
  link.setAttribute('aria-label', href ? `Practise the ${intent.kind} “${target}”` : `No dedicated “${target}” exercise. Start General practice`);
  td.append(link);
}

const slipped = (w: WordStats) => w.firstPass.missed > 0 || w.repairs > 0 || w.outcome.incorrect > 0;
const recurrence = (w: WordStats) => (wordPracticeIntent(w) ? 1000 : 0) + w.slipSessions.size * 10 + w.repairedOccurrences + w.firstPass.missed;

function wordTable(words: readonly WordStats[], scope: Scope, options: PatternOptions) {
  const actions = Boolean(options.practiceHref) && words.some(w => wordPracticeIntent(w));
  const headings = ['Word', ...(scope === 'history' ? ['Sessions with a slip'] : []), 'Right first time', 'Repaired', 'Left wrong', 'Recovery', ...(actions ? [''] : [])];
  const { wrap, body } = table('Words with a slip: first-pass results, repairs and recovery time', headings);
  for (const w of words) {
    const row = body.insertRow();
    subject(row, w.word);
    if (scope === 'history') cell(row, fraction(w.slipSessions.size, w.sessions.size));
    const known = w.firstPass.correct + w.firstPass.missed;
    cell(row, fraction(w.firstPass.correct, known), w.firstPass.missed ? 'slip' : '');
    count(row, w.repairedOccurrences);
    count(row, w.outcome.incorrect);
    cell(row, w.timedRepairs ? meanMs(w.recoveryMs, w.timedRepairs) : w.repairs ? 'untimed' : '—', w.timedRepairs ? '' : 'zero');
    if (actions) practiceCell(row, wordPracticeIntent(w), options);
  }
  return wrap;
}

function allWordsTable(words: readonly WordStats[]) {
  const { wrap, body } = table('Every scored word: occurrences, first-pass results, repairs, deleted characters, clean time and recovery',
    ['Word', 'Seen', 'Right first time', 'Repaired', 'Deleted', 'Clean time', 'Recovery']);
  for (const w of words) {
    const row = body.insertRow();
    subject(row, w.word);
    cell(row, String(w.occurrences));
    cell(row, fraction(w.firstPass.correct, w.firstPass.correct + w.firstPass.missed), w.firstPass.missed ? 'slip' : '');
    count(row, w.repairedOccurrences);
    cell(row, String(w.removed), w.removed ? '' : 'zero');
    cell(row, w.cleanCount ? meanMs(w.cleanMs, w.cleanCount) : '—', w.cleanCount ? '' : 'zero');
    cell(row, w.timedRepairs ? meanMs(w.recoveryMs, w.timedRepairs) : '—', w.timedRepairs ? '' : 'zero');
  }
  return wrap;
}

function missedIn(p: PairStats) {
  const words = [...p.byWord].filter(([, c]) => c.misses > 0).sort(([a, x], [b, y]) => y.misses - x.misses || a.localeCompare(b)).map(([w]) => w);
  return words.slice(0, 3).join(', ') + (words.length > 3 ? ` +${words.length - 3}` : '');
}

function pairTable(pairs: readonly PairStats[], scope: Scope, options: PatternOptions) {
  const actions = Boolean(options.practiceHref) && pairs.some(p => pairPracticeIntent(p));
  const headings = ['Pair', ...(scope === 'history' ? ['Sessions with a miss'] : []), 'Missed', 'Reversed', 'Missed in', ...(actions ? [''] : [])];
  const { wrap, body } = table('Letter pairs with a first-pass miss: misses, observed reversals and the words they were missed in', headings);
  for (const p of pairs) {
    const row = body.insertRow();
    subject(row, p.pair);
    if (scope === 'history') cell(row, fraction(p.missSessions.size, p.sessions.size));
    cell(row, fraction(p.misses, p.attempts), 'slip');
    count(row, p.swaps);
    cell(row, missedIn(p), 'words');
    if (actions) practiceCell(row, pairPracticeIntent(p), options);
  }
  return wrap;
}

function allPairsTable(pairs: readonly PairStats[]) {
  const { wrap, body } = table('Every within-word letter pair: attempts, misses, reversals and words', ['Pair', 'Tries', 'Missed', 'Reversed', 'Words']);
  for (const p of pairs) {
    const row = body.insertRow();
    subject(row, p.pair);
    cell(row, String(p.attempts));
    count(row, p.misses);
    count(row, p.swaps);
    cell(row, String(p.byWord.size));
  }
  return wrap;
}

function disclosure(label: string, content: Node[]) {
  const details = node('details');
  details.append(node('summary', label));
  let filled = false;
  // Long lists render only when opened.
  details.addEventListener('toggle', () => { if (details.open && !filled) { filled = true; details.append(...content); } });
  return details;
}

function wordsBlock(body: HTMLElement, summary: PatternSummary, scope: Scope, options: PatternOptions) {
  if (!summary.words.length) { body.append(node('p', 'No word attempts could be scored.', 'insight-note')); return; }
  const problems = summary.words.filter(slipped);
  if (scope === 'history') problems.sort((a, b) => recurrence(b) - recurrence(a) || b.occurrences - a.occurrences || a.word.localeCompare(b.word));
  const clean = summary.words.length - problems.length;
  if (problems.length) {
    const shown = scope === 'history' ? problems.slice(0, 5) : problems;
    body.append(wordTable(shown, scope, options));
    if (shown.length < problems.length) body.append(node('p', `${problems.length - shown.length} more ${problems.length - shown.length === 1 ? 'word' : 'words'} with a single slip are in the full list.`, 'insight-note'));
  }
  const unfinished = summary.words.reduce((n, w) => n + w.outcome.unfinished, 0);
  const unscored = summary.words.reduce((n, w) => n + w.firstPass.unknown, 0);
  const notes = [problems.length ? (clean ? `${quantity(clean, 'other word')} right first time.` : '') : `All ${quantity(summary.words.length, 'scored word')} right first time.`];
  if (unfinished) notes.push(`${quantity(unfinished, 'word')} unfinished when time ran out.`);
  if (unscored && unscored !== unfinished) notes.push(`${quantity(unscored, 'first pass', 'first passes')} couldn’t be scored.`);
  body.append(node('p', notes.filter(Boolean).join(' '), 'insight-note'),
    disclosure(`All ${quantity(summary.words.length, 'word')}`, [allWordsTable(summary.words),
      node('p', 'Clean time runs from first to last letter of a correct, unedited word. Recovery runs from the corrective edit until the correct text reaches the earlier position.', 'insight-note')]));
}

function pairsBlock(body: HTMLElement, summary: PatternSummary, scope: Scope, options: PatternOptions) {
  if (!summary.pairs.length) { body.append(node('p', 'No within-word letter pairs could be scored.', 'insight-note')); return; }
  const problems = summary.pairs.filter(p => p.misses > 0);
  if (scope === 'history') problems.sort((a, b) => Number(Boolean(pairPracticeIntent(b))) - Number(Boolean(pairPracticeIntent(a)))
    || b.missSessions.size - a.missSessions.size || b.misses - a.misses || b.swaps - a.swaps || a.pair.localeCompare(b.pair));
  const shown = scope === 'history' ? problems.slice(0, 5) : problems;
  if (shown.length) body.append(pairTable(shown, scope, options));
  const clean = summary.pairs.length - problems.length;
  const rest = shown.length < problems.length ? `${problems.length - shown.length} more with a miss are in the full list.` : '';
  const note = problems.length ? (clean ? `${quantity(clean, 'other pair')} right first time.${rest ? ` ${rest}` : ''}` : rest)
    : `All ${quantity(summary.pairs.length, 'letter pair')} right first time.`;
  if (note) body.append(node('p', note, 'insight-note'));
  body.append(disclosure(`All ${quantity(summary.pairs.length, 'pair')}`, [allPairsTable(summary.pairs)]));
}

function trackingNotes(body: HTMLElement, summary: PatternSummary) {
  if (summary.trackedPassages < summary.passages) body.append(node('p', `Word tracking covers ${summary.trackedPassages} of ${quantity(summary.passages, 'passage')}.`, 'insight-note'));
}

/** Mount Words and Pairs into a dedicated empty host. Also accepts a completed result whose save failed. */
export function mountPatternResult(host: HTMLElement, source: PatternSource, options: PatternOptions = {}) {
  const summary = summarizePatterns([source]);
  const level = options.level ?? 3;
  const words = insightSection('Words', level, `${host.id || 'patterns'}-words`);
  const pairs = insightSection('Pairs', level, `${host.id || 'patterns'}-pairs`);
  host.replaceChildren(words.section, pairs.section);
  if (!summary.trackedPassages) {
    words.body.append(node('p', 'Word and correction tracking is unavailable for this run.', 'insight-note'));
    pairs.section.remove();
    return summary;
  }
  if (isPatternDrill(source, options.isAdditionalDrill)) words.body.append(node('p', 'This run used selected practice text.', 'insight-note'));
  trackingNotes(words.body, summary);
  wordsBlock(words.body, summary, 'run', options);
  pairsBlock(pairs.body, summary, 'run', options);
  return summary;
}

function cohort(body: HTMLElement, summary: PatternSummary, options: PatternOptions) {
  if (summary.sessions === 1) body.append(node('p', 'A second measured session is needed to check whether these patterns repeat over time.', 'insight-note'));
  trackingNotes(body, summary);
  body.append(node('h3', 'Words'));
  wordsBlock(body, summary, 'history', options);
  body.append(node('h3', 'Pairs'));
  pairsBlock(body, summary, 'history', options);
  const instead = typedInstead(summary.confusions);
  if (instead) body.insertAdjacentHTML('beforeend', instead);
}

/** Mount into a dedicated Progress host with newest-first saved sources. */
export function mountPatternHistory(host: HTMLElement, rows: readonly PatternSource[], options: PatternOptions = {}) {
  const { section, body } = insightSection('Mistakes', options.level ?? 2, 'pattern-history-title');
  host.replaceChildren(section);
  const history = recentPatterns(rows, options.isAdditionalDrill);
  if (!history.checked && !options.historyIncomplete) {
    body.append(node('p', 'Complete a typing session to see which words and pairs keep slipping.', 'insight-note'));
    return;
  }
  const ordinary = history.ordinary.sessions;
  body.append(node('p', ordinary ? `Words and letter pairs that slipped in your latest ${quantity(ordinary, 'session')} of General practice and assessments, most recurrent first.`
    : 'No ordinary typing with usable word tracking in these sessions.', 'insight-lead'));
  let scope = `${quantity(history.checked, 'recent session')} checked.`;
  if (history.hasOlder || options.historyIncomplete) scope += ' Only part of your history is shown.';
  if (history.unavailable) scope += ` ${history.unavailable} without word tracking.`;
  if (history.excluded) scope += ` ${history.excluded} excluded for an input flag or unconfirmed physical layout.`;
  body.append(node('p', scope, 'insight-note'));
  if (ordinary) cohort(body, history.ordinary, options);
  if (history.drills.sessions) {
    const stack = node('div', undefined, 'insight-stack');
    cohort(stack, history.drills, options);
    body.append(disclosure(`Targeted practice · ${quantity(history.drills.sessions, 'session')}`, [stack]));
  }
}
