import { experiment, readExperiment, blockHref, checkMinutes, dayText, generalHref, lastPracticeDay, minuteText, when,
  type CheckReady, type ExperimentState, type ResultState, type Scheduled } from './experiment-context.ts';
import { mountCheck, type Shell } from './experiment-check.ts';
import { axisLimit, describeRange, displayTime, percent, percentRange, rangeBar, roundDotStrip, slopeChart, typicalTime } from './experiment-chart.ts';
import { dayNumber, localDay } from './experiment-rules.ts';
import { gapPhrase } from './gap-wording.ts';
import { extrapolationNote } from './practice-copy.ts';
import { subscribeStorageInvalidation } from './storage.ts';
import type { ExportedRound, Visit } from './experiment.ts';

type Available = Extract<ExperimentState, { kind: 'ready-to-start' }>;
type Unavailable = Extract<ExperimentState, { kind: 'unavailable' }>;
const primary = (label: string, href?: string) => href
  ? `<a class="key key-primary" id="exp-primary" href="${href}">${label}</a>`
  : `<button type="button" class="key key-primary" id="exp-primary">${label}</button>`;
const heading = (text: string) => `<h1 tabindex="-1">${text}</h1>`;

export function unavailableReason(s: Unavailable) {
  const counts = s.counts;
  switch (s.reason) {
    case 'coach-not-ready': return s.fitPaused ? 'Suggested is paused because your recent typing doesn’t fit the model well. Keep typing General while it checks again.'
      : 'These timings need a physical QWERTY keyboard. TypeForge detects one as you type General.';
    case 'too-few-flagged': return 'It needs two pairs the coach is confident are slow for you. Right now it has ' + counts.flagged + '. Keep typing General. The coach checks after every run.';
    case 'no-disjoint-pairs': return 'Your slow pairs share letters, so practising one would also practise the other.';
    case 'measurement-unavailable': return 'Fresh check text covers 25 common pairs. Only ' + counts.withMeasurement + ' of your slow pairs currently have both checks.';
    case 'drill-unavailable': return 'Only ' + counts.withDrill + ' of your slow pairs have both fresh checks and a Pair exercise. Two are needed.';
    default: return 'Your earlier rounds have used ' + counts.alreadyUsed + ' of your slow pairs. There aren’t two new matching pairs yet.';
  }
}
function remaining(s: Available, needed: number, first = false) {
  const possible = Math.floor(s.counts.qualifying / 2);
  if (!needed || possible >= needed) return '';
  const more = first ? '' : ' more';
  // A ready match guarantees one round. Further matches still need disjoint letters.
  const capacity = possible === 1 ? 'Right now your slow pairs are enough for 1' + more + ' round.'
    : `Your slow pairs could cover up to ${possible}${more} rounds if each match shares no letters.`;
  return `<p class="exp-note">${capacity} A firm answer needs ${needed}${more}. More may qualify as you keep typing.</p>`;
}
function nextRoundNote(s: Unavailable) {
  if (s.reason === 'coach-not-ready') return unavailableReason(s);
  if (s.counts.qualifying === 1) return 'One slow pair is ready for a new round. It needs a match that shares no letters. More may qualify as you keep typing.';
  if (s.reason === 'measurement-unavailable' || s.reason === 'drill-unavailable')
    return 'A new round needs two more slow pairs with fresh check and practice text. More may qualify as you keep typing.';
  if (s.reason === 'no-disjoint-pairs')
    return 'Your remaining slow pairs share letters. A new round needs two that share no letters.';
  return 'A new round needs two more slow pairs that share no letters. More may qualify as you keep typing.';
}
function optIn(s: Available, speed: number) {
  const names = s.pairs.map(p => p.pair);
  return heading('Does practising a slow pair help you?') +
    `<div class="exp-pairs">${s.pairs.map(p => `<div><span class="exp-glyph">${p.pair}</span><p>${gapPhrase(p.gap)} at your speed</p></div>`).join('')}</div>
    <p>These are your closest matching slow pairs that share no letters.</p>
    <ol class="exp-steps"><li>Type a check on fresh sentences · <strong>${minuteText(checkMinutes(names, speed))}</strong>.</li>
    <li>A coin flip picks one pair to practise. Type <strong>two 30-second blocks</strong> on any 5 of the next 8 days. Leave the other pair alone.</li>
    <li>Take a second check on different sentences, from <strong>one day after your last practice</strong>.</li></ol>
    <p>You’ll see whether the practised pair sped up more than the one you left alone. Changes that affect both equally, like a good week or a new keyboard, cancel out.</p>
    ${remaining(s, 6, true)}${s.extrapolated ? `<p class="exp-note">${extrapolationNote}</p>` : ''}
    ${primary('Start the experiment')}
    <details class="exp-detail"><summary>How it works</summary><p>Fresh sentences measure how you type beyond the words you’ve practised. The coin picks the pair so your expectations can’t choose it. Waiting a day measures what stuck after the warm-up.</p><p>Your rounds stay in this browser. You can export or delete them below.</p></details>`;
}
const dots = (count: number, total: number, day = false) => `<span class="exp-slots${day ? ' exp-days' : ''}" aria-hidden="true">${Array.from({length: total}, (_, i) => `<i class="${i < count ? 'filled' : ''}"></i>`).join('')}</span>`;
function practicePage(s: Scheduled, revealed: boolean) {
  const done = s.todayBlocks >= 2, { practised, heldBack } = s.allocation, limit = lastPracticeDay(s);
  const left = Math.max(0, dayNumber(s.localDay, limit));
  return heading(revealed ? `Practise ${practised}. Leave ${heldBack} alone.` : done ? 'Today’s practice is done.' : `Today’s pair is ${practised}.`) +
    `<p>${revealed ? 'Two 30-second blocks a day, on any 5 days by ' + dayText(limit, s.localDay) + '.' : 'Two 30-second blocks make one practice day.'}</p>
    <div class="exp-schedule"><div><span class="micro">Today</span>${dots(s.todayBlocks,2)}<span>${Math.min(2,s.todayBlocks)} of 2 blocks</span></div>
    <div><span class="micro">Practice days</span>${dots(s.daysDone,5,true)}<span>${s.daysDone} of 5 days done · ${left} ${left === 1 ? 'day' : 'days'} left (by ${dayText(limit, s.localDay)})</span></div></div>
    ${done ? primary('Back to General practice', generalHref) : primary(revealed ? 'Start today’s first block' : `Practise ${practised} · 30 s`, blockHref(s))}
    ${done ? '<p>A third block counts as extra practice. ' + (left > 1 ? 'Your next practice day starts tomorrow.' : 'Your second check opens tomorrow.') + '</p>' : ''}
    <p>Leave ${heldBack} alone until the second check. Suggested won’t pick it.</p>
    <p class="exp-note">Keep typing General as usual. Both pairs still appear in everyday typing.</p>`;
}
const deviations: Record<string,string> = {
  'extra-practice': 'Extra practice blocks', 'held-back-drill': 'The held-back pair was drilled', 'missed-practice': 'Some practice days were missed',
  'late-follow-up': 'The second check was late'
};
function incomplete(s: ResultState) {
  if (s.cancelled) return 'You cancelled this round. It stays out of the combined answer.';
  const role = s.baselineAt && s.allocation ? 'follow-up' : 'baseline', name = role === 'baseline' ? 'first' : 'second';
  if (s.outcome.deviations.includes(role + '-layout')) return 'The ' + name + ' check could not count its timings on this keyboard.';
  if (s.outcome.deviations.includes(role + '-flagged')) return 'The ' + name + ' check included unsupported input, so its timings could not count.';
  return 'The ' + name + ' check ended before both pairs had enough clean timings.';
}
const changeAmount = (estimate: number) => Math.abs(estimate) < .5 ? 'less than 1%' : 'about ' + percent(estimate);
function roundResult(s: ResultState, file: Awaited<ReturnType<typeof experiment.exportExperiment>>) {
  const r = file.rounds.find(row => row.id === s.roundId)!;
  const { verdict, shortening, interval, exposures } = s.outcome, { practised: p, heldBack: h } = s.allocation ?? { practised: s.pairs[0], heldBack: s.pairs[1] };
  const amount = shortening === null ? '' : changeAmount(shortening);
  const lead = { helped: `“${p}” sped up ${amount} more than “${h}”.`, slower: `“${p}” slowed ${amount} compared with “${h}”.`,
    unclear: `No clear difference between “${p}” and “${h}” this round.`, incomplete: 'This round is incomplete.' }[verdict];
  const unclearEstimate = shortening === 0 ? `“${p}” and “${h}” changed by the same amount.` : `“${p}” changed ${amount} compared with “${h}”.`;
  const words = { helped: `Practice helped “${p}” this round.`, slower: 'Practice didn’t help this time.',
    unclear: unclearEstimate + ' The range includes no change. More rounds can narrow the estimate.', incomplete: incomplete(s) };
  const range = verdict !== 'incomplete' && interval ? percentRange(interval) : null;
  const estimates = file.outcomes.rounds.flatMap((outcome, i) => outcome.verdict !== 'incomplete' && outcome.shortening !== null
    ? [{ number: file.rounds[i].number, estimate: outcome.shortening }] : []);
  const { k, moreRounds, shortening: average, verdict: combinedVerdict } = file.outcomes.pooled;
  const limit = axisLimit([...(range ?? []), ...estimates.map(r => r.estimate), average ?? 0]);
  const pooledVerdict = { helped: 'Across these rounds, practice helped.', slower: 'Across these rounds, the practised pairs were slower.',
    unclear: 'The combined answer is still unclear.', 'too-few-rounds': '' }[combinedVerdict];
  const combined = k >= 2 && average !== null ? `<section class="exp-pooled"><h2>Across ${k} completed rounds</h2>
    ${pooledVerdict ? '<p>' + pooledVerdict + '</p>' : ''}${roundDotStrip(estimates, average, limit)}</section>` : '';
  const days = new Map<number,number>();
  for (const b of r.practice) days.set(b.day,(days.get(b.day) ?? 0) + 1);
  const dayCount = Math.min(5, [...days.values()].filter(n => n >= 2).length);
  const wpm = (v: ExportedRound['baseline']) => v && v.activeMs ? Math.round(v.correctCharacters * 12000 / v.activeMs) + ' WPM' : 'unavailable';
  const reasons = r.deviations.map(code => deviations[code] ?? ((code.startsWith('baseline') ? 'First' : 'Second') + ' check ' +
    (code.endsWith('layout') ? 'needed physical QWERTY' : code.endsWith('short') ? 'had too few timings' : code.endsWith('coverage') ? 'ran short of fresh text' : 'had unsupported input')));
  const next = s.next.kind === 'ready-to-start' ? remaining(s.next, moreRounds) + primary('Start round ' + (s.roundNumber + 1))
    : `<p class="exp-note">${nextRoundNote(s.next)}</p>${primary('Back to General practice', generalHref)}`;
  return heading(lead) + (range && shortening !== null ? rangeBar(shortening, range, 'Likely range', limit) : '') +
    `<p class="exp-verdict">${words[verdict]}</p><p>${verdict === 'incomplete' ? '' : 'One round is a hint, not proof. '}${moreRounds ? `A firm answer needs at least 6 completed rounds (${moreRounds} more).` : `${k} completed rounds contribute to your combined answer.`}</p>
    ${combined}${r.allocation ? slopeChart(r) : ''}
    ${next}<details class="exp-detail"><summary>Round details</summary>
    ${range ? '<p>The likely range is ' + describeRange(range) + '.</p>' : ''}
    <table class="insight-table"><caption>Clean timings used</caption><thead><tr><th>Pair</th><th>First check</th><th>Second check</th></tr></thead><tbody>
    ${s.pairs.map(pair => `<tr><th scope="row">${pair}</th>${(['baseline','followUp'] as const).map(visit =>
      `<td>${displayTime(typicalTime(r[visit], pair))} · ${s.outcome.counts[visit][pair]} timings</td>`).join('')}</tr>`).join('')}</tbody></table>
    <p>${dayCount} of 5 practice days completed · ${r.practice.filter(b => b.extra).length} extra blocks.</p>
    ${exposures ? `<p>Ordinary typing · ${p}: ${exposures.timings[p]} timings · ${h}: ${exposures.timings[h]} timings.</p>` : ''}
    ${r.allocation ? `<p>${h} timings inside ${p} practice, including warm-ups: ${exposures?.incidentalHeldBackTimings ?? 'unavailable'}.</p>` : ''}
    ${reasons.length ? `<p>${reasons.join('. ')}.</p>` : ''}${r.extrapolated ? `<p>${extrapolationNote}</p>` : ''}
    <p>Overall speed (descriptive) · first check: ${wpm(r.baseline)} · second check: ${wpm(r.followUp)}.</p>
    ${range ? '<p>We compared the change in both pairs. This round’s range comes from resampling your sentences. The combined test checks every way the coin could have landed.</p>' : ''}</details>`;
}

export async function mountExperiment(shell: Shell, download: (data: unknown, name: string) => void) {
  shell('<p class="small" role="status">Loading your experiment…</p>');
  let generation = 0, onStage = false, busy = false, justRevealed = false;
  let timer: ReturnType<typeof setTimeout>, state: ExperimentState;
  const el = (id: string) => document.getElementById(id);
  async function render(focus = false): Promise<void> {
    if (onStage) return;
    const version = ++generation;
    const { state: s, coach } = await readExperiment();
    const speed = coach.readout.speed === null ? 0 : 12000 / Math.exp(coach.readout.speed);
    let label = 'Practice experiment', content = '', ready: CheckReady | undefined, role: Visit = 'baseline';
    let action: (() => Promise<unknown>) | undefined;
    if ('roundNumber' in s) label += ' · Round ' + s.roundNumber;
    if (s.kind === 'unavailable') content = heading('Two slow pairs make a fair test.') + `<p>${unavailableReason(s)}</p>` + primary('Type General', generalHref);
    else if (s.kind === 'ready-to-start') {
      content = optIn(s, speed);
      action = () => experiment.startRound(coach, { optIn: true });
    } else if (s.kind === 'baseline-due' && s.canReveal) {
      content = heading('Which pair will you practise?') + `<p>Your first check is saved. A fair coin picks ${s.pairs.join(' or ')} for five days of practice.</p>` + primary('Flip the coin');
      action = async () => { await experiment.revealAllocation(s.roundId); justRevealed = true; };
    } else if (s.kind === 'practice') content = practicePage(s, justRevealed && !s.todayBlocks);
    else if (s.kind === 'follow-up-pending') {
      const hours = Math.ceil((Date.parse(s.opensAt) - Date.now()) / 3600000);
      content = heading('Practice done.') + `<p>Your second check opens <strong>${when(s.opensAt,s.opensDay,s.localDay)}</strong>, one day after your last block.</p>
        ${hours <= 24 ? `<p class="micro">In ${hours} hour${hours === 1 ? '' : 's'}</p>` : ''}` + primary('Back to General practice', generalHref);
    } else if (s.kind === 'result') {
      const file = await experiment.exportExperiment();
      if (version !== generation) return;
      if (file.rounds.at(-1)?.id !== s.roundId) return render(focus);
      content = roundResult(s,file);
      if (s.next.kind === 'ready-to-start') action = () => experiment.startRound(coach, { optIn:true });
    } else {
      role = s.kind === 'baseline-due' ? 'baseline' : 'follow-up';
      const check = await experiment.planCheck(s.roundId, role);
      if (check.kind === 'coverage') {
        content = heading('Too little fresh text for this check.') + '<p>Earlier typing used some of these sentences. The fresh ones left cannot measure both pairs fairly.</p>' + primary('Close this round');
        action = async () => { if (window.confirm('Cancel this round? Pairs stay used if you typed any check sentence.')) await experiment.cancelRound(s.roundId); };
      } else {
        ready = check;
        const timing = s.kind === 'follow-up-late' ? 'This check is late. It still counts and the result will note it.' :
          s.kind === 'follow-up-open' ? 'Open until ' + when(s.closesAt,s.closesDay,s.localDay) + '.' : '';
        const missed = 'missedDays' in s && s.missedDays ? `<p>${s.daysDone} of 5 practice days done. The second check opened ${when(s.opensAt,s.opensDay,s.localDay)}. Your result will note the missed days.</p>` : '';
        content = heading(`Check ${role === 'baseline' ? 1 : 2} of 2`) + `<p class="exp-time">${minuteText(checkMinutes(s.pairs,speed,check))}</p>${missed}${timing ? '<p>' + timing + '</p>' : ''}
          <p>This measures <strong>${s.pairs.join(' and ')}</strong> in ordinary sentences. Type naturally. Nothing is underlined.</p>
          <p>You can stop after any sentence and come back. Your progress is saved.</p><p class="exp-note">${role === 'baseline' ? 'Next, flip the coin to find your practice pair.' : 'Next, see how the two pairs changed.'}</p>` +
          primary(check.progress.done ? 'Finish the check' : check.progress.typed ? 'Resume the check' : 'Start the check');
        action = async () => { onStage = true; clearTimeout(timer); mountCheck(shell,s.roundId,role,ready!); };
      }
    }
    if (version !== generation || onStage) return;
    state = s;
    const opened = 'roundId' in s && s.kind !== 'result';
    const keepDetails = Array.from(document.querySelectorAll<HTMLDetailsElement>('.exp-page details')).map(d => d.open);
    const focused = document.activeElement?.id;
    shell(`<article class="exp-page"><header class="micro">${label}</header>${content}
      <details class="exp-data"><summary>Your experiment data</summary><p>Saved only in this browser.</p><div class="actions">
      <button class="key" id="exp-export">Export JSON</button>${opened ? '<button class="key" id="exp-cancel">Cancel this round</button>' : ''}
      <button class="key danger" id="exp-delete">Delete all experiment data</button></div></details><p id="exp-status" role="status"></p></article>`);
    if (focus) document.querySelector<HTMLElement>('.exp-page h1')?.focus();
    else {
      document.querySelectorAll<HTMLDetailsElement>('.exp-page details').forEach((d,i) => { d.open = keepDetails[i] ?? false; });
      if (focused) el(focused)?.focus({ preventScroll:true });
    }
    const operate = (work: () => Promise<unknown>, refresh = true) => async () => {
      if (busy) return;
      busy = true;
      try { await work(); if (refresh && !onStage) await render(true); }
      catch { const status = el('exp-status'); if (status) status.textContent = 'This change could not be saved. Check browser storage and try again.'; }
      finally { busy = false; }
    };
    if (action) el('exp-primary')!.onclick = operate(action);
    el('exp-export')!.onclick = operate(async () => download(await experiment.exportExperiment(),'typeforge-experiment.json'), false);
    if (opened) el('exp-cancel')!.onclick = operate(async () => {
      const typed = !!s.baselineAt || !!ready?.progress.typed;
      if (window.confirm('Cancel this round? ' + (typed ? 'You typed check text, so these pairs stay used.' : 'You haven’t typed any check text. Both pairs can be matched again.'))) await experiment.cancelRound(s.roundId);
    });
    el('exp-delete')!.onclick = operate(async () => {
      if (window.confirm('Delete all experiment data and checks from this browser? Practice blocks stay as ordinary practice.')) await experiment.deleteExperiment();
    });
    clearTimeout(timer);
    if (opened) {
      const nextDay = new Date(); nextDay.setHours(24,0,0,0);
      const changes = [nextDay.valueOf(), ...('opensAt' in s ? [Date.parse(s.opensAt),Date.parse(s.closesAt) + 1] : [])].filter(t => t > Date.now());
      timer = setTimeout(refresh, Math.max(10,Math.min(...changes) - Date.now()));
    }
  }
  function refresh() {
    if (!onStage && !busy) void render().catch(() => { const status = el('exp-status'); if (status) status.textContent = 'Your experiment could not be refreshed. Reopen this page to try again.'; });
  }
  const unsubscribe = subscribeStorageInvalidation(() => { if (!onStage && !busy) { clearTimeout(timer); timer = setTimeout(refresh,100); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state) refresh(); });
  window.addEventListener('pagehide', () => { unsubscribe(); clearTimeout(timer); });
  window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
  await render();
}
