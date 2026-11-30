import './pair-insights.css';
import { FIT_MIN_SENTENCES, HISTORY_LIMIT, readCoach, type CoachReadout } from './coach.ts';
import { isFiniteSource, type SavedSource } from './finite-practice-result.ts';
import { exampleWords, exerciseWords, intervalLabel, observedPairTimes, ordinaryPairHistory, pairTrend } from './pair-insights-data.ts';
import { scanHistory, type HistoryRead } from './storage.ts';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function link(label: string, href: string) {
  const anchor = el('a', label);
  anchor.href = href;
  return anchor;
}

const general = './index.html?mode=practice&practice=general';
const suggested = './index.html?mode=practice&practice=recommended';
const date = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const timings = (count: number) => `${count} clean timing${count === 1 ? '' : 's'}`;
const resultHref = (id: string) => `./results.html?id=${encodeURIComponent(id)}`;
const progressHref = (pair: string, after?: string) =>
  `./progress.html?pair=${encodeURIComponent(pair)}${after ? `&after=${encodeURIComponent(after)}` : ''}#pair-progress`;

function picker(label: string, choices: string[], initial: string, change: (value: string) => void) {
  const field = el('label', label);
  field.className = 'pair-picker';
  const select = el('select');
  for (const pair of choices) select.append(new Option(pair, pair));
  select.value = initial;
  select.addEventListener('change', () => change(select.value));
  field.append(select);
  return field;
}

function pairPractice(pair: string) {
  const words = exerciseWords(pair);
  const area = el('div');
  if (words.length) {
    area.append(el('p', `Words in the pair exercise include ${words.join(', ')}.`),
      link(`Practise “${pair}”`, `./index.html?mode=practice&practice=manual&pair=${pair}`));
  } else {
    area.append(el('p', `There is no dedicated “${pair}” exercise.`), link('Start General practice', general));
  }
  return area;
}

function showFocus(host: HTMLElement, coach: CoachReadout | null) {
  host.replaceChildren(el('h3', 'Current Suggested focus'));
  if (!coach) {
    host.append(el('p', 'The coach could not read your recent timings.'), link('Start General practice', general));
    return;
  }
  const { fit, focus } = coach;
  const words = focus && !fit.stopped ? exerciseWords(focus.pair) : [];
  if (focus && words.length) {
    const percent = Math.round(100 * Math.expm1(focus.gap)) || 'less than 1';
    const line = el('p');
    line.append(el('strong', focus.pair), ` is estimated to take ${percent}% longer than expected at your typing speed, from ${timings(focus.count)}.`);
    host.append(line, el('p', `Suggested passages include words such as ${words.join(', ')}.`), link('Start Suggested practice', suggested));
  } else {
    const reason = fit.stopped ? 'Suggested is paused because the model fits your recent typing poorly.' :
      coach.speed === null ? 'The coach needs clean physical QWERTY pair timings from saved General practice or assessments.' :
      'Recent timings do not establish a supported pair to practise yet.';
    host.append(el('p', reason), link('Start General practice', general));
  }
  const scope = el('p', `Based on up to ${HISTORY_LIMIT} recent eligible passages.`);
  scope.className = 'small';
  if (coach.hasEvidence) {
    scope.append(fit.sentences < FIT_MIN_SENTENCES ? ` Fit check warming up (${fit.sentences} of ${FIT_MIN_SENTENCES} checked passages).` :
      ` ${fit.inside} of ${fit.checks} pair checks fell within the model’s expected ranges across ${fit.sentences} passages.`);
  }
  if (coach.outside) scope.append(' Your typing speed is outside the model’s training range.');
  host.append(scope);
}

function section(title: string) {
  const area = el('section');
  area.className = 'pair-insights';
  area.append(el('h2', title));
  return area;
}

/** Render this run immediately. The in-place result calls the returned function when a save settles. */
export function mountResultPairInsights(host: HTMLElement, source: SavedSource, saved = true) {
  const area = section('Letter-pair timing');
  const observations = observedPairTimes(source.settings.qwerty ? source.sentences : []);
  const observed = [...observations.keys()].sort();
  const target = isFiniteSource(source) ? source.plan.pair : source.manualDrill?.pair ?? source.practiceFocus?.pair;
  const choices = [...new Set([...observed, ...(target ? [target] : [])])].sort();
  const focus = el('div', 'Reading the current coach focus…');
  focus.className = 'pair-focus';
  const followUp = el('a');
  followUp.hidden = !saved;
  if (choices.length) {
    const detail = el('div');
    const show = (pair: string) => {
      const stats = observations.get(pair);
      const words = exampleWords(source.sentences.filter(s => s.eligible && s.submitted && s.pairs[pair]).map(s => s.promptText), pair);
      detail.replaceChildren(el('p', stats ? `${intervalLabel(stats)} · ${timings(stats.count)} on this run${stats.count === 1 ? ' (single observation)' : ''}.` :
        `No clean timing for “${pair}” on this run.`));
      if (words.length) detail.append(el('p', `Words in the timed passages include ${words.join(', ')}.`));
      followUp.textContent = `See later “${pair}” timings`;
      followUp.href = progressHref(pair, source.id);
      detail.append(pairPractice(pair), followUp);
    };
    const first = target ?? observed.reduce((a, b) => observations.get(a)!.count >= observations.get(b)!.count ? a : b);
    area.append(el('p', 'Time between adjacent letters in fully correct, unedited passages, reported as a geometric mean.'),
      picker('Pair on this run', choices, first, show), detail);
    show(first);
  } else {
    area.append(el('p', source.settings.qwerty ? 'This run has no clean within-word pair timings.' :
      'This run has no physical QWERTY pair timings.'));
  }
  area.append(focus);
  host.replaceChildren(area);
  function refreshSavedContext(persisted: boolean) {
    followUp.hidden = !persisted;
    // A retry may finish before an earlier history read. Only the latest read has a visible target.
    const current = el('div', 'Reading the current coach focus…');
    focus.replaceChildren(current);
    void readCoach().then(coach => showFocus(current, coach), () => showFocus(current, null));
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
  const heading = el('h3', after ? `“${pair}” after this result` : `“${pair}” over time`);
  host.replaceChildren(heading);
  if (after) {
    const reference = el('p', 'Showing sessions completed after ');
    reference.append(link(date(after.completedAt), resultHref(after.id)), '. ', link('See all dates', progressHref(pair)));
    host.append(reference);
  }
  const buckets = new Map<string, SavedSource['settings']>();
  if (!after) {
    for (const run of history) {
      if (run.pairs.has(pair)) buckets.set(describeSettings(run.settings), run.settings);
    }
  }
  if (settings && buckets.size > 1) {
    // Keep the selector focused while replacing the table for the newly chosen settings.
    const detail = el('div');
    const draw = (label: string) => {
      const selected = buckets.get(label)!;
      renderTrendSessions(detail, pairTrend(history, pair, undefined, selected).sessions);
    };
    host.append(picker('Session settings', [...buckets.keys()], describeSettings(settings), draw), detail);
    draw(describeSettings(settings));
  } else {
    if (settings) host.append(el('p', `Matching settings · ${describeSettings(settings)}.`));
    const detail = el('div');
    renderTrendSessions(detail, sessions);
    host.append(detail);
  }
  host.append(pairPractice(pair));
}

function renderTrendSessions(host: HTMLElement, sessions: ReturnType<typeof pairTrend>['sessions']) {
  host.replaceChildren();
  if (!sessions.length) {
    host.append(el('p', 'No matching General practice or assessment with eligible passages in the history checked.'));
  } else {
    const table = el('table');
    table.append(el('caption', 'Clean within-word timings by session, newest first'));
    const tr = table.createTHead().insertRow();
    for (const label of ['Session', 'Timings', 'Geometric mean']) {
      const th = el('th', label);
      th.scope = 'col';
      tr.append(th);
    }
    const body = table.createTBody();
    const more = el('button', 'Show older sessions');
    more.type = 'button';
    more.className = 'text-button';
    let rendered = 0;
    const appendPage = () => {
      for (const run of sessions.slice(rendered, rendered + 8)) {
        const row = body.insertRow();
        row.insertCell().append(link(date(run.completedAt), resultHref(run.id)), el('small', run.mode === 'practice' ? 'General practice' : 'Assessment'));
        const count = run.timing?.count ?? 0;
        row.insertCell().textContent = String(count);
        row.insertCell().textContent = !run.timing ? 'No timing' : count < 2 ? 'Single observation' : intervalLabel(run.timing);
        rendered++;
      }
      more.hidden = rendered >= sessions.length;
    };
    more.addEventListener('click', appendPage);
    appendPage();
    host.append(table, more, el('p', 'A session needs two clean timings for a trend value. Passages vary between sessions.'));
  }
}

/** Progress uses a bounded scan for its observations. The coach retains its own evidence window. */
export async function mountPairProgress(host: HTMLElement, sources: readonly SavedSource[], query: URLSearchParams) {
  const area = section('Letter-pair progress');
  const focus = el('div', 'Reading the current coach focus…');
  const followUp = el('div', 'Reading saved pair timings…');
  focus.className = 'pair-focus';
  area.append(focus, followUp);
  host.replaceChildren(area);
  const [read, coach] = await Promise.all([scanHistory(), readCoach().catch(() => null)]);
  showFocus(focus, coach);
  const history = ordinaryPairHistory(read.results);
  const originId = query.get('after');
  const after = sources.find(source => source.id === originId);
  const requested = query.get('pair') ?? '';
  const pair = /^[a-z]{2}$/.test(requested) ? requested : null;
  followUp.replaceChildren(el('h3', 'Follow a pair'));
  if (originId && !after) {
    followUp.append(el('p', 'The starting result is unavailable in saved history.'), link('See all dates', pair ? progressHref(pair) : './progress.html#pair-progress'));
    return;
  }
  const choices = new Set(history.flatMap(run => [...run.pairs.keys()]));
  if (pair) choices.add(pair);
  if (coach?.focus) choices.add(coach.focus.pair);
  const scope = el('p', historyScope(read));
  scope.className = 'small';
  followUp.append(el('p', 'Compare physical QWERTY timings from clean passages in General practice and assessments. Flagged runs and targeted practice are excluded.'));
  if (choices.size) {
    const detail = el('div');
    const initial = pair ?? coach?.focus?.pair ?? choices.values().next().value!;
    const show = (value: string) => showTrend(detail, history, value, after);
    followUp.append(picker('Pair to follow', [...choices].sort(), initial, value => {
      window.history.replaceState(null, '', progressHref(value, after?.id));
      show(value);
    }), detail);
    show(initial);
  } else {
    followUp.append(el('p', 'No eligible pair timings in the history checked yet.'));
  }
  followUp.append(scope);
}
