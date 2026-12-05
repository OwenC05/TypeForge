import { FIT_MIN_SENTENCES, HISTORY_LIMIT, readSuggestedCoach, type CoachReadout } from './coach.ts';
import { isExperimentCheck } from './experiment-tag.ts';
import { drawLineChart } from './chart.ts';
import { isFiniteSource, type SavedSource } from './finite-practice-result.ts';
import { exampleWords, exerciseWords, intervalLabel, observedPairTimes, ordinaryPairHistory, pairTrend, practiceHref } from './pair-insights-data.ts';
import { insightSection } from './pattern-insights.ts';
import { gapPhrase } from './gap-wording.ts';
import { readJourneys } from './journey-history.ts';
import { focusJourney, showJourneys } from './journey-view.ts';
import { scanHistory, type HistoryRead } from './storage.ts';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function link(label: string, href: string, className = 'go') {
  const anchor = el('a', label, className);
  anchor.href = href;
  return anchor;
}

const general = './index.html?mode=practice&practice=general';
const suggested = './index.html?mode=practice&practice=recommended';
const date = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const shortDate = (value: string) => new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const timings = (count: number) => `${count} clean timing${count === 1 ? '' : 's'}`;
const resultHref = (id: string) => `./results.html?id=${encodeURIComponent(id)}`;
export const progressHref = (pair: string, after?: string) =>
  `./progress.html?pair=${encodeURIComponent(pair)}${after ? `&after=${encodeURIComponent(after)}` : ''}#pair-progress`;
const meanMs = (stats: { count: number; logSum: number }) => Math.exp(stats.logSum / stats.count);

function picker(label: string, choices: string[], initial: string, change: (value: string) => void) {
  const field = el('label', label, 'insight-picker');
  const select = el('select');
  select.setAttribute('aria-label', label);
  for (const pair of choices) select.append(new Option(pair, pair));
  select.value = initial;
  select.addEventListener('change', () => change(select.value));
  field.append(select);
  return field;
}

function pairPractice(pair: string) {
  const words = exerciseWords(pair);
  const line = el('p', undefined, 'insight-note');
  if (words.length) line.append(`The “${pair}” exercise uses words such as ${words.join(', ')}. `, link(`Practise “${pair}” →`, `./index.html?mode=practice&practice=manual&pair=${pair}`));
  else line.append(`There is no dedicated “${pair}” exercise. `, link('Start General practice →', general));
  return line;
}

/** Current coach context in the result's timing details. */
function showFocus(host: HTMLElement, coach: CoachReadout | null) {
  host.replaceChildren(el('p', 'Suggested focus', 'micro'));
  if (!coach) {
    const line = el('p', 'The coach could not read your recent timings. ');
    line.append(link('Start General practice →', general));
    host.append(line);
    return;
  }
  const { fit, focus } = coach;
  const words = focus && !fit.stopped ? exerciseWords(focus.pair) : [];
  if (focus && words.length) {
    const line = el('p');
    line.append(el('strong', focus.pair), ` ${gapPhrase(focus.gap)} at your speed, from ${timings(focus.count)}. Its passages include ${words.join(', ')}. `,
      link('Start Suggested practice →', suggested));
    host.append(line);
  } else {
    const reason = fit.stopped ? 'Suggested is paused because the model fits your recent typing poorly.' :
      coach.speed === null ? 'The coach needs clean physical QWERTY pair timings from saved General practice or assessments.' :
      'Recent timings do not establish a supported pair to practise yet.';
    const line = el('p', `${reason} `);
    line.append(link('Start General practice →', general));
    host.append(line);
  }
  let scope = `Based on up to ${HISTORY_LIMIT} recent eligible passages.`;
  if (coach.hasEvidence) {
    scope += fit.sentences < FIT_MIN_SENTENCES ? ` Fit check warming up (${fit.sentences} of ${FIT_MIN_SENTENCES} checked passages).` :
      ` ${fit.inside} of ${fit.checks} pair checks fell within the model’s expected ranges across ${fit.sentences} passages.`;
  }
  if (coach.outside) scope += ' Your typing speed is outside the model’s training range.';
  host.append(el('p', scope, 'insight-note'));
}

/** Render this run immediately. The in-place result calls the returned function when a save settles. */
export function mountResultPairInsights(host: HTMLElement, source: SavedSource, saved = true, level: 2 | 3 = 3) {
  const { section, body } = insightSection('Timing', level, 'result-pairs-title');
  const observations = observedPairTimes(source.settings.qwerty ? source.sentences : []);
  const target = isFiniteSource(source) ? source.plan.pair : source.manualDrill?.pair ?? source.practiceFocus?.pair;
  const passages = source.sentences.filter(s => s.submitted);
  const timed = passages.filter(s => s.eligible && Object.keys(s.pairs).length).length;
  const followUps: HTMLAnchorElement[] = [];
  if (!source.settings.qwerty) {
    body.append(el('p', 'This run has no physical QWERTY pair timings: letter-pair timing needs a physical QWERTY keyboard.', 'insight-note'));
  } else if (!observations.size) {
    body.append(el('p', 'This run has no clean letter-pair timings. A passage is timed only when it is submitted with no mistakes or edits.', 'insight-note'));
  } else {
    // The practised pair first, then the pairs with the most evidence on this run.
    const rows = [...observations].sort(([a, x], [b, y]) => Number(b === target) - Number(a === target) || y.count - x.count || a.localeCompare(b));
    body.append(el('p', `Clean intervals between adjacent letters, from ${timed} of ${passages.length} submitted passages. Each mean is geometric; one timing is a single observation.`, 'insight-note'));
    const table = (list: typeof rows, caption: string) => {
      const wrap = el('div', undefined, 'table-scroll');
      const t = el('table', undefined, 'insight-table');
      t.createCaption().textContent = caption;
      t.caption!.className = 'sr-only';
      const head = t.createTHead().insertRow();
      for (const label of ['Pair', 'Mean interval', 'Timings', 'Words', '']) { const th = el('th', label, label === 'Words' ? 'words' : undefined); th.scope = 'col'; head.append(th); }
      const tbody = t.createTBody();
      for (const [pair, stats] of list) {
        const row = tbody.insertRow();
        const th = el('th', pair); th.scope = 'row'; row.append(th);
        row.insertCell().textContent = intervalLabel(stats);
        row.insertCell().textContent = String(stats.count);
        const words = row.insertCell(); words.className = 'words';
        words.textContent = exampleWords(source.sentences.filter(s => s.eligible && s.submitted && s.pairs[pair]).map(s => s.promptText), pair).join(', ');
        const action = row.insertCell();
        if (source.settings.text || isExperimentCheck(source)) continue;
        const follow = link('later →', progressHref(pair, source.id));
        follow.setAttribute('aria-label', `See later “${pair}” timings`);
        follow.hidden = !saved;
        followUps.push(follow);
        action.append(follow);
      }
      wrap.append(t);
      return wrap;
    };
    body.append(table(rows.slice(0, 5), 'Clean letter-pair intervals on this run, most observed first'));
    if (rows.length > 5) {
      const details = el('details');
      details.append(el('summary', `All ${rows.length} pairs`));
      let filled = false;
      details.addEventListener('toggle', () => { if (details.open && !filled) { filled = true; details.append(table(rows.slice(5), 'Remaining letter-pair intervals on this run')); } });
      body.append(details);
    }
    if (target && !observations.has(target)) body.append(el('p', `No clean timing for “${target}” on this run.`, 'insight-note'));
    if (saved && !source.settings.text && !isExperimentCheck(source)) body.append(el('p', 'Later links open Progress at General practice and assessments after this result, with matching settings.', 'insight-note'));
  }
  const focus = el('div', undefined, 'pair-focus');
  focus.append(el('p', 'Reading the current coach focus…', 'insight-note'));
  body.append(focus);
  host.replaceChildren(section);
  function refreshSavedContext(persisted: boolean) {
    for (const follow of followUps) follow.hidden = !persisted;
    // A retry may finish before an earlier history read. Only the latest read has a visible target.
    const current = el('div', undefined, 'insight-stack');
    current.append(el('p', 'Reading the current coach focus…', 'insight-note'));
    focus.replaceChildren(current);
    void readSuggestedCoach().then(coach => showFocus(current, coach), () => showFocus(current, null));
  }
  if (saved) refreshSavedContext(true);
  return refreshSavedContext;
}

function historyScope(read: HistoryRead) {
  let message = `${read.examinedRows} saved record${read.examinedRows === 1 ? '' : 's'} checked, newest first.`;
  if (!read.complete) message += read.reason === 'failed' || read.reason === 'aborted' ?
    ' History could not be read in full.' : ' The history scan reached its limit. Older sessions may be missing.';
  const skipped = read.diagnostics.invalidRows + (read.diagnostics.unindexableRows ?? 0);
  if (skipped) message += ` ${skipped} unreadable record${skipped === 1 ? ' was' : 's were'} skipped.`;
  return message;
}

function describeSettings(settings: SavedSource['settings']) {
  return `${settings.durationMs / 1000} s · ${settings.inputMode ? 'Space flow' : 'Legacy Enter'} · ${settings.language} · corpus ${settings.corpusVersion}`;
}

function showTrend(host: HTMLElement, history: ReturnType<typeof ordinaryPairHistory>, pair: string, after?: SavedSource) {
  const { settings, sessions } = pairTrend(history, pair, after);
  host.replaceChildren(el('h3', after ? `“${pair}” after this result` : `“${pair}” over time`));
  if (after) {
    const reference = el('p', 'Showing sessions completed after ', 'insight-note');
    reference.append(link(date(after.completedAt), resultHref(after.id), ''), '. ', link('See all dates →', progressHref(pair)));
    host.append(reference);
  }
  const buckets = new Map<string, SavedSource['settings']>();
  if (!after) {
    for (const run of history) {
      if (run.pairs.has(pair)) buckets.set(describeSettings(run.settings), run.settings);
    }
  }
  const detail = el('div', undefined, 'insight-stack');
  if (settings && buckets.size > 1) {
    // Keep the selector focused while replacing the chart and table for the newly chosen settings.
    const draw = (label: string) => renderTrendSessions(detail, pair, pairTrend(history, pair, undefined, buckets.get(label)!).sessions);
    host.append(picker('Session settings', [...buckets.keys()], describeSettings(settings), draw), detail);
    draw(describeSettings(settings));
  } else {
    if (settings) host.append(el('p', `Matching settings · ${describeSettings(settings)}.`, 'insight-note'));
    renderTrendSessions(detail, pair, sessions);
    host.append(detail);
  }
  host.append(pairPractice(pair));
}

function renderTrendSessions(host: HTMLElement, pair: string, sessions: ReturnType<typeof pairTrend>['sessions']) {
  host.replaceChildren();
  if (!sessions.length) {
    host.append(el('p', 'No matching General practice or assessment with eligible passages in the history checked.', 'insight-note'));
    return;
  }
  // Only sessions with two or more clean timings get a trend value, oldest first on the chart.
  const plotted = sessions.filter(run => run.timing && run.timing.count >= 2).reverse();
  if (plotted.length >= 2) {
    const chart = el('div', undefined, 'trend');
    host.append(chart);
    drawLineChart(chart, plotted.map((run, index) => ({ x: index, y: meanMs(run.timing!) })), {
      label: `“${pair}” mean interval by session, ${plotted.length} sessions from ${shortDate(plotted[0]!.completedAt)} to ${shortDate(plotted.at(-1)!.completedAt)}; the table below lists each value.`,
      unit: 'ms', dots: true, xLabels: [shortDate(plotted[0]!.completedAt), shortDate(plotted.at(-1)!.completedAt)],
    });
  }
  const wrap = el('div', undefined, 'table-scroll');
  const table = el('table', undefined, 'insight-table');
  table.append(el('caption', 'Clean within-word timings by session, newest first'));
  table.caption!.className = 'sr-only';
  const tr = table.createTHead().insertRow();
  for (const label of ['Session', 'Timings', 'Mean interval']) {
    const th = el('th', label);
    th.scope = 'col';
    tr.append(th);
  }
  const body = table.createTBody();
  const more = el('button', 'Show older sessions', 'text-button');
  more.type = 'button';
  let rendered = 0;
  const appendPage = () => {
    for (const run of sessions.slice(rendered, rendered + 8)) {
      const row = body.insertRow();
      row.insertCell().append(link(date(run.completedAt), resultHref(run.id), ''), el('small', run.mode === 'practice' ? 'General practice' : 'Assessment', 'below'));
      const count = run.timing?.count ?? 0;
      row.insertCell().textContent = String(count);
      row.insertCell().textContent = !run.timing ? 'No timing' : count < 2 ? 'Single observation' : intervalLabel(run.timing);
      rendered++;
    }
    more.hidden = rendered >= sessions.length;
  };
  more.addEventListener('click', appendPage);
  appendPage();
  wrap.append(table);
  host.append(wrap, more, el('p', 'A session needs two clean timings for a trend value. Passages vary between sessions.', 'insight-note'));
}

/** Progress uses a bounded scan for its observations. The coach retains its own evidence window. */
export async function mountPairProgress(host: HTMLElement, sources: readonly SavedSource[], query: URLSearchParams) {
  const { section, body } = insightSection('Pairs', 2, 'pair-progress-title');
  const cards = el('div', 'Reading your pair journeys…');
  const lookup = el('details', undefined, 'pair-lookup');
  lookup.append(el('summary', 'Look up a pair'));
  const followUp = el('div', undefined, 'insight-stack');
  lookup.append(followUp);
  body.append(cards, lookup);
  host.replaceChildren(section);
  const [journeys, coach] = await Promise.all([readJourneys(undefined, sources).catch(() => null), readSuggestedCoach().catch(() => null)]);
  if (journeys) showJourneys(cards, journeys, coach, sources.find(s => !s.settings.text && !isExperimentCheck(s))?.settings.qwerty === false);
  else cards.textContent = 'Your pair journeys could not be read. Reopen Progress to try again.';
  const originId = query.get('after');
  const after = sources.find(source => source.id === originId && !source.settings.text && !isExperimentCheck(source));
  const requested = query.get('pair') ?? '';
  const pair = /^[a-z]{2}$/.test(requested) ? requested : null;
  const target = journeys?.find(j => j.pair === pair);
  if (target && !originId) focusJourney(cards, target, coach?.focus?.pair);
  else if (pair || originId) lookup.open = true;
  if (originId && !after) {
    const missing = el('p', 'The starting result is unavailable in saved history. ', 'insight-note');
    missing.append(link('See all dates →', pair ? progressHref(pair) : './progress.html#pair-progress'));
    followUp.append(missing);
    return;
  }
  const loadLookup = () => showPairLookup(followUp, journeys?.map(j => j.pair) ?? [], coach?.focus?.pair, pair, after)
    .catch(() => { followUp.textContent = 'Saved pair timings could not be read.'; });
  if (lookup.open) {
    await loadLookup();
    if (pair && !originId && document.activeElement === document.body) followUp.querySelector('select')?.focus();
  } else lookup.addEventListener('toggle', loadLookup, { once: true });
}

async function showPairLookup(followUp: HTMLElement, journeyPairs: string[], suggestedPair: string | undefined, pair: string | null, after?: SavedSource) {
  followUp.replaceChildren(el('p', 'Reading saved pair timings…', 'insight-note'));
  const read = await scanHistory();
  const history = ordinaryPairHistory(read.results);
  const totals = new Map<string, number>();
  for (const run of history) for (const [name, stats] of run.pairs) totals.set(name, (totals.get(name) ?? 0) + stats.count);
  const requestedWithoutTimings = pair && !totals.has(pair) ? [pair] : [];
  const choices = new Set([...requestedWithoutTimings, ...journeyPairs, ...[...totals].sort((a, b) => b[1] - a[1]).map(([name]) => name)]);
  if (suggestedPair) choices.add(suggestedPair);
  const eligibility = el('p', 'Physical QWERTY timings from clean passages in General practice and assessments. Flagged runs and targeted practice are excluded.', 'insight-note');
  const scope = el('p', historyScope(read), 'insight-note');
  followUp.replaceChildren(eligibility);
  if (choices.size) {
    const detail = el('div', undefined, 'insight-stack');
    const initial = pair ?? choices.values().next().value!;
    const complete = read.complete && !read.diagnostics.invalidRows && !read.diagnostics.unindexableRows;
    const show = (value: string) => {
      const empty = !after && !totals.has(value);
      eligibility.hidden = empty;
      scope.hidden = empty && complete;
      if (!empty) return showTrend(detail, history, value, after);
      const message = complete ? `No timings for ${value} yet in General practice or assessments.` :
        `No timings for ${value} in the General practice or assessment history checked.`;
      const href = practiceHref({ kind: 'pair', pair: value });
      detail.replaceChildren(el('p', message), link(href ? `Practise ${value} →` : 'Practise General →', href ?? general));
    };
    followUp.append(picker('Letter pair', [...choices], initial, value => {
      window.history.replaceState(null, '', progressHref(value, after?.id));
      show(value);
    }), detail);
    show(initial);
  } else {
    followUp.append(el('p', 'No eligible pair timings in the history checked yet.', 'insight-note'));
  }
  followUp.append(scope);
}
