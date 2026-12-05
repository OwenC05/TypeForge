import type { SessionResult } from './engine.ts';
import type { Scheduled } from './experiment-context.ts';
import { saveSource, subscribeStorageInvalidation, suggestedExclusions, type Persistence } from './storage.ts';

interface Choice { kind: string; pair?: string; word?: string }
export async function scheduleBeforeDrill(): Promise<Scheduled | null> {
  try {
    if (!(await suggestedExclusions()).length) return null;
    const { state } = await (await import('./experiment-context.ts')).readExperiment();
    return 'revealedDay' in state ? state : null;
  } catch { return null; }
}

export function connectExperimentPractice(input: HTMLTextAreaElement, choice: () => Choice, duration: () => number,
  marker: string | null, initial: Scheduled | null | undefined, idle: () => boolean, relabel: () => void, choosePair: () => void) {
  const notice = document.getElementById('experiment-notice')!, guard = document.getElementById('experiment-warning')!;
  const why = document.getElementById('experiment-why')!;
  let round = initial ?? undefined, loaded = initial !== undefined, allowed = '', previousChoice = '', version = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function selectedKey() { const c = choice(); return [round?.roundId,c.kind,c.pair,c.word].join('/'); }
  function protects() {
    const c = choice(), held = round?.allocation.heldBack;
    return !!held && (c.kind === 'manual' && c.pair === held || c.kind === 'word' && c.word?.includes(held));
  }
  function update() {
    why.hidden = choice().kind !== 'recommended' || !why.textContent;
    const key = selectedKey();
    if (key !== previousChoice) { allowed = ''; previousChoice = key; }
    const show = idle() && protects() && allowed !== key;
    const appearing = show && guard.hidden;
    guard.hidden = !show;
    if (show) {
      guard.querySelector('p')!.textContent = round!.allocation.heldBack + ' is being held back in your experiment. Practising it now would blur the result.';
      if (appearing) (guard.querySelector('button') as HTMLButtonElement).focus();
    }
  }
  const blockInput = (event: Event) => {
    if (!idle() || event instanceof KeyboardEvent && (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey)) return;
    if (!['manual','word'].includes(choice().kind)) return;
    if (!loaded || protects() && allowed !== selectedKey()) {
      event.preventDefault(); event.stopImmediatePropagation(); update();
    }
  };
  input.addEventListener('keydown', blockInput, true);
  input.addEventListener('beforeinput', blockInput, true);
  guard.querySelector<HTMLButtonElement>('[data-choose]')!.onclick = choosePair;
  guard.querySelector<HTMLButtonElement>('[data-anyway]')!.onclick = () => { allowed = selectedKey(); update(); input.focus(); };
  async function refresh() {
    const epoch = ++version;
    try {
      const reservedPairs = await suggestedExclusions();
      if (epoch !== version || !input.isConnected) return;
      clearTimeout(timer);
      if (!reservedPairs.length) {
        round = undefined; notice.hidden = true; why.textContent = ''; loaded = true; update();
        if (idle() && marker) relabel();
        return;
      }
      const { readExperiment, checkDeadline } = await import('./experiment-context.ts');
      const { state, coach } = await readExperiment();
      if (epoch !== version || !input.isConnected) return;
      round = 'revealedDay' in state ? state : undefined;
      const duePractice = round?.kind === 'practice' && round.todayBlocks < 2;
      const dueCheck = round?.kind === 'follow-up-open' || round?.kind === 'follow-up-late';
      notice.hidden = !duePractice && !dueCheck;
      if (round && !notice.hidden) {
        const full = duePractice ? `Experiment: today’s ${round.allocation.practised} practice, ${round.todayBlocks} of 2 blocks →` : 'Experiment: your second check is open →';
        notice.innerHTML = `<a href="./experiment.html" aria-label="${full}"><span class="full">${full}</span><span class="compact">${duePractice ? `Experiment · ${round.allocation.practised} · ${round.todayBlocks}/2 blocks →` : 'Experiment · second check →'}</span></a>`;
      }
      const reserved = coach.readout.focus && reservedPairs.includes(coach.readout.focus.pair) && 'roundId' in state && state.kind !== 'result';
      why.textContent = reserved ? reservedPairs.join(' and ') + ' are set aside for your experiment until the second check' +
        (round && round.kind !== 'follow-up-late' ? ', by ' + checkDeadline(round.closesAt, round.closesDay, round.localDay) : '') + '.' : '';
      loaded = true; update();
      if (round) {
        const midnight = new Date(); midnight.setHours(24,0,0,0);
        const times = [midnight.valueOf(), Date.parse(round.opensAt), Date.parse(round.closesAt) + 1].filter(t => t > Date.now());
        timer = setTimeout(() => void refresh(), Math.max(10,Math.min(...times) - Date.now()));
      }
      if (idle() && marker) relabel();
    } catch { if (epoch === version) { loaded = true; update(); } }
  }
  const unsub = subscribeStorageInvalidation(() => { if (idle()) void refresh(); });
  window.addEventListener('pageshow', e => { if (e.persisted) void refresh(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && idle()) void refresh(); });
  window.addEventListener('pagehide', () => { clearTimeout(timer); unsub(); }, { once:true });
  update();
  void refresh();
  return {
    update,
    label() {
      if (!round || marker !== round.roundId || choice().pair !== round.allocation.practised || duration() !== 30000 || round.kind !== 'practice') return '';
      return round.todayBlocks < 2 ? 'Experiment practice · block ' + (round.todayBlocks + 1) + ' of 2' : 'Experiment practice · extra block';
    },
    async save(source: SessionResult): Promise<Persistence> {
      if (!source.manualDrill) return saveSource(source);
      if (!round && !(await suggestedExclusions(source.completedAt).catch(() => [])).length) return saveSource(source);
      const currentActions = document.getElementById('result-actions');
      const { experiment, readExperiment, blockHref } = await import('./experiment-context.ts');
      const state = (await readExperiment(source.completedAt)).state;
      if (!('revealedDay' in state) || state.kind !== 'practice' && state.kind !== 'follow-up-pending') return saveSource(source);
      let note = '', tag;
      try {
        tag = await experiment.recordPractice(state.roundId, source);
        source.experiment = tag;
      } catch (error) {
        // These are the API's ordinary non-counting cases. Storage errors stay retryable.
        if (!(error instanceof Error && /^(Expected a full|Outside scheduled practice|No scheduled practice)/.test(error.message))) throw error;
        if (source.manualDrill.pair === state.allocation.practised && source.settings.durationMs !== 30000)
          note = 'This Pair block was saved. Only 30-second blocks count for an experiment day.';
      }
      const saved = tag ? { state:'saved' as const, sourceId:source.id } : await saveSource(source);
      if (saved.state !== 'saved' || !currentActions?.isConnected) return saved;
      if (tag) {
        const { practiceReceipt } = await import('./experiment.ts');
        const info = await practiceReceipt(tag.roundId,source.id).catch(() => null);
        const ordinal = info?.ordinal ?? 0;
        note = ordinal > 2 ? `Extra practice on experiment day ${tag.day}. It adds no extra day.` : `Counted for experiment day ${tag.day}${ordinal ? ' · block ' + ordinal + ' of 2' : ''}.`;
        const next = ordinal === 1 && info?.activeToday;
        if (ordinal >= 2 && info?.activeToday) note = 'Today’s practice is done. ' + note;
        if (info?.activeToday || marker) {
          const hadFocus = currentActions.contains(document.activeElement) || document.activeElement === document.body;
          currentActions.innerHTML = `<a class="key key-primary" href="${next ? blockHref(state) : './experiment.html'}">${next ? 'Next block' : 'Back to experiment'} ↵</a>`;
          if (hadFocus) currentActions.querySelector('a')!.focus({preventScroll:true});
        }
      }
      if (note) { const p = document.createElement('p'); p.className = 'exp-result-note'; p.textContent = note; currentActions.before(p); }
      return saved;
    }
  };
}
