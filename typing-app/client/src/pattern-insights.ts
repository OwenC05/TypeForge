import {
  isPatternDrill, pairPracticeIntent, recentPatterns, summarizePatterns, wordPracticeIntent,
  type ConfusionStats, type PairStats, type PatternSource, type PatternSummary, type PracticeIntent, type WordStats,
} from './pattern-stats.ts';
import './pattern-insights.css';

export type { PatternSource, PracticeIntent } from './pattern-stats.ts';
export interface PatternOptions {
  /** Return a real exercise URL for this intent, or undefined when the bank cannot supply it. */
  practiceHref?: (intent: PracticeIntent) => string | undefined;
  /** Optional additional drill provenance supplied by the caller. */
  isAdditionalDrill?: (source: PatternSource) => boolean;
  /** Set when the caller supplied an incomplete history read. */
  historyIncomplete?: boolean;
}

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  return el;
}

function quantity(value: number, noun: string, plural = noun + 's') {
  return `${value} ${value === 1 ? noun : plural}`;
}
function rate(count: number, total: number) {
  return `${count}/${total} (${Number((count * 100 / total).toFixed(1))}%)`;
}
function meanMs(sum: number, n: number) { return `${Math.round(sum / n)} ms`; }

function practiceLink(row: HTMLElement, intent: PracticeIntent | undefined, options: PatternOptions) {
  if (!intent || !options.practiceHref) return;
  const href = options.practiceHref(intent);
  const target = intent.kind === 'word' ? intent.word : intent.pair;
  if (!href) row.append(node('p', `No dedicated exercise for “${target}”.`));
  const link = node('a', href ? `Practise the ${intent.kind} “${target}”` : 'Start General practice');
  link.href = href ?? './index.html?mode=practice&practice=general';
  row.append(link);
}

function wordMovement(word: string, pairs: readonly PairStats[]) {
  const pair = pairs.find(p => p.byWord.get(word)?.swaps) ?? pairs.find(p => p.byWord.get(word)?.misses);
  if (!pair) return;
  const here = pair.byWord.get(word)!;
  const metric = here.swaps ? 'swaps' : 'misses';
  const event = here.swaps ? 'reversed' : 'missed';
  const local = `“${pair.pair}” was ${event} on ${here[metric]}/${here.attempts} attempts here.`;
  const others = [...pair.byWord].filter(([name]) => name !== word);
  if (!others.length) return local + ' No other word supplied attempts for this pair.';
  others.sort(([, a], [, b]) => b[metric] - a[metric] || b.attempts - a.attempts);
  const examples = others.slice(0, 2).map(([name]) => `“${name}”`).join(', ');
  return local + ` Across ${quantity(others.length, 'other word')} (${examples}${others.length > 2 ? ', …' : ''}), it was ${event} on ${pair[metric] - here[metric]}/${pair.attempts - here.attempts} attempts.`;
}

function wordRow(stats: WordStats, pairs: readonly PairStats[], options: PatternOptions) {
  const row = node('li');
  row.append(node('strong', stats.word), node('span', `${quantity(stats.occurrences, 'occurrence')} in ${quantity(stats.sessions.size, 'session')}`));
  const firstKnown = stats.firstPass.correct + stats.firstPass.missed;
  const finalKnown = stats.outcome.correct + stats.outcome.incorrect;
  let first = firstKnown ? `First pass correct on ${rate(stats.firstPass.correct, firstKnown)}` : 'No scored first passes';
  if (stats.firstPass.unknown) first += ` · ${stats.firstPass.unknown} unscored`;
  let final = finalKnown ? `Finished correctly on ${rate(stats.outcome.correct, finalKnown)} completed` : 'No scored completions';
  if (stats.outcome.incorrect) final += ` · ${stats.outcome.incorrect} finished incorrectly`;
  if (stats.outcome.unfinished) final += ` · ${stats.outcome.unfinished} unfinished`;
  if (stats.outcome.unknown) final += ` · ${stats.outcome.unknown} with unknown outcome`;
  row.append(node('p', `${first}. ${final}.`));
  const edits = `Edited on ${stats.edited}/${stats.occurrences} occurrences.`;
  const repairs = stats.repairs
    ? `${quantity(stats.repairs, 'repair episode')} across ${quantity(stats.repairedOccurrences, 'occurrence')} in ${quantity(stats.repairSessions.size, 'session')}, ${quantity(stats.removed, 'character')} deleted.`
    : `No repair episodes observed. ${quantity(stats.removed, 'character')} deleted.`;
  row.append(node('p', `${edits} ${repairs}`));
  const clean = stats.cleanCount
    ? `Clean word time averaged ${meanMs(stats.cleanMs, stats.cleanCount)} (${quantity(stats.cleanCount, 'timing')}).`
    : 'No clean word timing.';
  const recovery = stats.timedRepairs
    ? ` Recovery averaged ${meanMs(stats.recoveryMs, stats.timedRepairs)} (${stats.timedRepairs}/${stats.repairs} repairs timed).`
    : stats.repairs ? ' Recovery time unavailable.' : '';
  row.append(node('p', clean + recovery));
  const movement = wordMovement(stats.word, pairs);
  if (movement) row.append(node('p', movement));
  practiceLink(row, wordPracticeIntent(stats), options);
  return row;
}

function pairRow(stats: PairStats, options: PatternOptions) {
  const row = node('li');
  row.append(node('strong', stats.pair), node('span', `${quantity(stats.attempts, 'attempt')} in ${quantity(stats.sessions.size, 'session')}`));
  const correct = rate(stats.attempts - stats.misses, stats.attempts);
  const misses = stats.misses ? `${quantity(stats.misses, 'miss', 'misses')} in ${quantity(stats.missSessions.size, 'session')}.` : 'No misses recorded.';
  row.append(node('p', `First pass correct on ${correct}. ${misses}`));
  const reversal = stats.swaps
    ? `Typed “${stats.pair[1]}${stats.pair[0]}” for “${stats.pair}” on ${rate(stats.swaps, stats.attempts)} attempts in ${quantity(stats.swapSessions.size, 'session')}.`
    : `Observed reversals on 0/${stats.attempts} attempts.`;
  row.append(node('p', reversal));
  const contexts = [...stats.byWord].sort(([a, x], [b, y]) => y.misses - x.misses || y.attempts - x.attempts || a.localeCompare(b));
  const withMisses = contexts.filter(([, counts]) => counts.misses > 0).length;
  if (stats.misses) {
    const scope = contexts.length === 1 ? `Only “${contexts[0]![0]}” supplied attempts.`
      : `Missed in ${withMisses} of ${quantity(contexts.length, 'word')} with attempts.`;
    row.append(node('p', scope));
    if (stats.swaps && contexts.length > 1) {
      const withSwaps = contexts.filter(([, counts]) => counts.swaps > 0).length;
      row.append(node('p', `Reversal observed in ${withSwaps} of those ${contexts.length} words.`));
    }
  }
  // Word-level examples partition this pair's attempts. Swaps are a subset of misses.
  const examples = contexts.slice(0, 3).map(([word, counts]) => {
    const swaps = counts.swaps ? `, ${quantity(counts.swaps, 'reversal')}` : '';
    return `“${word}” ${counts.misses}/${counts.attempts} missed${swaps}`;
  });
  row.append(node('p', examples.join(' · ') + (contexts.length > examples.length ? ` · ${contexts.length - examples.length} more words` : '')));
  practiceLink(row, pairPracticeIntent(stats), options);
  return row;
}

function confusionRow(stats: ConfusionStats) {
  const key = (char: string) => char === ' ' ? 'Space' : `“${char}”`;
  const row = node('li');
  row.append(node('strong', `Expected ${key(stats.expected)}, typed ${key(stats.actual)}`),
    node('span', `${quantity(stats.count, 'first attempt')} in ${quantity(stats.sessions.size, 'session')}`));
  return row;
}

function addList<T>(parent: HTMLElement, title: string, items: T[], render: (item: T) => HTMLLIElement, description?: string) {
  const details = node('details');
  details.append(node('summary', `${title} (${items.length})`));
  if (description) details.append(node('p', description));
  const list = node('ul'), more = node('button');
  more.type = 'button';
  more.hidden = true;
  let shown = 0;
  function showMore(focus = false) {
    const first = shown, end = Math.min(shown + 8, items.length);
    for (; shown < end; shown++) list.append(render(items[shown]!));
    more.hidden = shown === items.length;
    more.textContent = `Show ${Math.min(8, items.length - shown)} more`;
    if (focus) {
      const next = list.children[first] as HTMLElement;
      next.tabIndex = -1;
      next.focus();
    }
  }
  details.addEventListener('toggle', () => { if (details.open && !shown) showMore(); });
  more.addEventListener('click', () => showMore(true));
  details.append(list, more);
  parent.append(details);
}

function renderSummary(parent: HTMLElement, summary: PatternSummary, options: PatternOptions) {
  if (!summary.trackedPassages) {
    parent.append(node('p', 'Word and correction tracking is unavailable for this run.'));
    return;
  }
  if (summary.trackedPassages < summary.passages) {
    parent.append(node('p', `Word tracking covers ${summary.trackedPassages} of ${quantity(summary.passages, 'passage')}.`));
  }
  if (summary.words.length) {
    const known = summary.words.reduce((n, w) => n + w.firstPass.correct + w.firstPass.missed, 0);
    const correct = summary.words.reduce((n, w) => n + w.firstPass.correct, 0);
    const repairs = summary.words.reduce((n, w) => n + w.repairs, 0);
    const first = known ? `${correct} of ${quantity(known, 'scored word')} correct on the first pass.` : 'No scored first passes.';
    let note = `${first} ${quantity(repairs, 'repair episode')} observed.`;
    const word = summary.words[0]!;
    const reversal = summary.pairs.find(pair => pair.swaps);
    if (word.repairedOccurrences >= 2) {
      note += ` You repaired “${word.word}” on ${word.repairedOccurrences}/${word.occurrences} occurrences in ${quantity(word.repairSessions.size, 'session')}.`;
    } else if (reversal) {
      note += ` You typed “${reversal.pair[1]}${reversal.pair[0]}” for “${reversal.pair}” on ${reversal.swaps}/${reversal.attempts} attempts.`;
    } else if (word.repairedOccurrences) {
      note += ` You repaired “${word.word}” on ${word.repairedOccurrences}/${word.occurrences} occurrences.`;
    } else if (word.outcome.incorrect) {
      note += ` “${word.word}” finished incorrectly on ${word.outcome.incorrect}/${word.outcome.correct + word.outcome.incorrect} scored completions.`;
    }
    parent.append(node('p', note));
    addList(parent, 'Word outcomes and repairs', summary.words, stats => wordRow(stats, summary.pairs, options),
      'Clean time runs from first to last letter on an unedited correct word. Recovery starts at the corrective edit and ends when the correct text reaches the earlier position.');
  } else {
    parent.append(node('p', 'No word attempts could be scored.'));
  }
  if (summary.pairs.length) {
    addList(parent, 'Letter-pair accuracy and reversals', summary.pairs, stats => pairRow(stats, options));
  } else {
    parent.append(node('p', 'No scoreable within-word pair attempts.'));
  }
  if (summary.confusions.length) {
    addList(parent, 'First-attempt key confusions', summary.confusions, confusionRow);
  } else {
    parent.append(node('p', 'No first-attempt key confusion was recorded in the tracked passages.'));
  }
}

function section(host: HTMLElement, title: string) {
  const block = node('section');
  block.className = 'pattern-insights';
  block.append(node('h2', title));
  host.replaceChildren(block);
  return block;
}

/** Mount into a dedicated empty host. Also accepts a completed result whose save failed. */
export function mountPatternResult(host: HTMLElement, source: PatternSource, options: PatternOptions = {}) {
  const block = section(host, 'Words and corrections');
  if (isPatternDrill(source, options.isAdditionalDrill)) block.append(node('p', 'This run used selected practice text.'));
  renderSummary(block, summarizePatterns([source]), options);
}

/** Mount into a dedicated Progress host with newest-first saved sources. */
export function mountPatternHistory(host: HTMLElement, rows: readonly PatternSource[], options: PatternOptions = {}) {
  const block = section(host, 'Recent words and corrections');
  const history = recentPatterns(rows, options.isAdditionalDrill);
  if (!history.checked && !options.historyIncomplete) {
    block.append(node('p', 'Complete a typing session to see word outcomes and repairs here.'));
    return;
  }
  let scope = `${quantity(history.checked, 'recent session')} checked.`;
  if (history.hasOlder || options.historyIncomplete) scope += ' Only part of your history is shown.';
  if (history.unavailable) scope += ` ${history.unavailable} without word tracking.`;
  if (history.excluded) scope += ` ${history.excluded} excluded for an input flag or unconfirmed physical layout.`;
  block.append(node('p', scope));
  for (const [label, summary] of [['General practice and assessments', history.ordinary], ['Targeted practice', history.drills]] as const) {
    if (!summary.sessions) continue;
    block.append(node('h3', `${label} · ${quantity(summary.sessions, 'session')}`));
    if (summary.sessions === 1) block.append(node('p', 'A second measured session is needed to check whether these patterns repeat over time.'));
    renderSummary(block, summary, options);
  }
  if (!history.ordinary.sessions) block.append(node('p', 'No ordinary typing with usable word tracking in these sessions.'));
}
