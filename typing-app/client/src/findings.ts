import { wordPracticeIntent, type PatternSummary, type PracticeIntent } from './pattern-stats.ts';
import { isSparse, keyLabel, keyObservation, percent, type KeySummary } from './result-keys.ts';

/** One observed thing from this run: a glyph subject (key, pair or word) and what happened to it. */
export interface Finding {
  subject: string;
  /** A count such as "3 words" rather than a glyph. */
  count?: boolean;
  detail: string;
  action?: { label: string; href: string; name: string };
}

const quote = (text: string) => `“${text}”`;
function list(items: readonly string[], limit = 3) {
  const shown = items.slice(0, limit).map(quote);
  const rest = items.length - shown.length;
  if (rest > 0) return `${shown.join(', ')} and ${rest} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown[0] ?? '';
}
const times = (n: number) => n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`;

/**
 * Up to `limit` findings, most actionable first: words that qualify for practice, observed
 * reversals, the most-missed key (with what was typed instead), then other repaired or wrong words.
 * A key with fewer than five first tries moves to the end.
 * Every count comes from the summaries; nothing is estimated.
 */
export function runFindings(keys: KeySummary, patterns: PatternSummary | null,
  practiceHref?: (intent: PracticeIntent) => string | undefined, limit = 3): Finding[] {
  const findings: Finding[] = [];
  const reported = new Set<string>();
  const words = patterns?.trackedPassages ? patterns.words : [];
  for (const stats of words) {
    const intent = wordPracticeIntent(stats);
    if (!intent) continue;
    const href = practiceHref?.(intent);
    findings.push({
      subject: stats.word,
      detail: stats.repairedOccurrences >= 2 ? `repaired on ${stats.repairedOccurrences} of ${stats.occurrences} tries`
        : `missed first time on ${stats.firstPass.missed} of ${stats.occurrences} tries`,
      action: href ? { label: 'practise', href, name: `Practise ${quote(stats.word)}` } : undefined,
    });
    reported.add(stats.word);
  }
  for (const pair of patterns?.trackedPassages ? patterns.pairs : []) {
    if (!pair.swaps) continue;
    const inWords = [...pair.byWord].filter(([, counts]) => counts.swaps).map(([word]) => word);
    findings.push({ subject: pair.pair,
      detail: `typed ${quote(pair.pair[1]! + pair.pair[0]!)} instead${pair.swaps > 1 ? `, ${times(pair.swaps)}` : ''}${inWords.length ? `, in ${list(inWords, 2)}` : ''}` });
  }
  const key = keys.ranked[0];
  let keyFinding: Finding | undefined;
  if (key && key.misses && keys.tracked) {
    const swaps = (patterns?.confusions ?? []).filter(row => row.expected === key.key);
    const top = swaps[0];
    const instead = top && top.count > 1 ? `, typed ${top.actual === ' ' ? 'Space' : quote(top.actual)} ${top.count === key.misses ? (key.misses === 2 ? 'both times' : 'each time') : times(top.count)}` : '';
    keyFinding = { subject: keyLabel(key.key),
      detail: `missed ${key.misses} of ${key.attempts} first ${key.attempts === 1 ? 'try' : 'tries'} (${percent(key.misses, key.attempts)})${instead}${isSparse(key.attempts) ? ' · few tries' : ''}` };
  }
  // A key seen only a few times is weaker evidence than a word's outcome, so it ranks after them.
  const sparseKey = key !== undefined && isSparse(key.attempts);
  if (keyFinding && !sparseKey) findings.push(keyFinding);
  // A repair opens with a deletion, so only words that also finished correct count as repaired here.
  const repaired = words.filter(stats => stats.repairs > 0 && stats.outcome.correct > 0 && !stats.outcome.incorrect && !reported.has(stats.word)).map(stats => stats.word);
  if (repaired.length) findings.push({ subject: `${repaired.length} ${repaired.length === 1 ? 'word' : 'words'}`, count: true, detail: `repaired after a slip: ${list(repaired)}` });
  const wrong = words.filter(stats => stats.outcome.incorrect > 0 && !reported.has(stats.word)).map(stats => stats.word);
  if (wrong.length) findings.push({ subject: `${wrong.length} ${wrong.length === 1 ? 'word' : 'words'}`, count: true, detail: `left with a mistake: ${list(wrong)}` });
  if (keyFinding && sparseKey) findings.push(keyFinding);
  return findings.slice(0, limit);
}

/** The findings list, or one honest sentence when there is nothing to list. */
export function renderFindings(host: HTMLElement, keys: KeySummary, findings: readonly Finding[]) {
  host.replaceChildren();
  if (!findings.length) {
    const line = document.createElement('p');
    line.textContent = keyObservation(keys);
    host.append(line);
    return;
  }
  const label = document.createElement('p');
  label.className = 'micro findings-label';
  label.textContent = 'What stood out';
  label.id = `${host.id || 'findings'}-label`;
  const items = document.createElement('ul');
  items.setAttribute('aria-labelledby', label.id);
  for (const finding of findings) {
    const item = document.createElement('li');
    const subject = document.createElement('span');
    subject.className = finding.count ? 'finding-subject is-count' : 'finding-subject';
    subject.textContent = finding.subject;
    const detail = document.createElement('span');
    detail.className = 'finding-detail';
    detail.textContent = finding.detail;
    item.append(subject, detail);
    if (finding.action) {
      const link = document.createElement('a');
      link.className = 'go';
      link.href = finding.action.href;
      link.textContent = `${finding.action.label} →`;
      link.setAttribute('aria-label', finding.action.name);
      item.append(link);
    }
    items.append(item);
  }
  host.append(label, items);
}
