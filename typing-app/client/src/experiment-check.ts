import { TypingEngine, type Prompt } from './engine.ts';
import type { Checkpoint, Visit } from './experiment.ts';
import { CHECK_LIMIT_MS } from './experiment-tag.ts';
import { TARGET } from './experiment-stats.ts';
import { experiment, type CheckReady } from './experiment-context.ts';
import { subscribeStorageInvalidation } from './storage.ts';
import { drawPassage, reconstructEdit, typingSurface, type PendingEdit, type PhysicalKey } from './typing-surface.ts';

export type Shell = (content: string, layout?: { stage?: boolean }) => void;
const noTargets = new Set<number>();

export function mountCheck(shell: Shell, id: string, role: Visit, ready: CheckReady) {
  shell(`<h1 class="sr-only">Experiment check</h1><div class="column">
    <section class="stage exp-check" id="stage" data-state="idle" data-focus="in" data-bank-version="2" aria-label="Typing exercise">
    <div class="run-line"><p class="micro block-label">Experiment check</p><label class="exp-meter">Check progress <progress id="check-progress" max="40" value="0"></progress></label></div>
    ${typingSurface}
    <div class="slot-row"><div class="slot" role="status"><p id="check-message" class="slot-text"></p></div>
    <button type="button" class="key" id="pause-check">pause</button></div>
    <p class="foot-hints"><kbd>space</kbd> next passage · <kbd>esc</kbd> pause</p>
    <div id="check-recovery" hidden><button class="key key-primary" id="retry-check">retry saving</button><a class="key key-primary" id="reopen-check" href="./experiment.html" hidden>Reopen experiment</a></div>
    </section></div>`, { stage: true });
  const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  const input = el<HTMLTextAreaElement>('typing-input'), stage = el('stage'), pause = el<HTMLButtonElement>('pause-check');
  const progress = el<HTMLProgressElement>('check-progress'), message = el('check-message');
  const plan = ready.plan;
  let cursor = ready.progress;
  let engine: TypingEngine;
  let startedAt = '', baseMs = cursor.activeMs, elapsed = 0, previousInput: number | null = null;
  let key: PhysicalKey | null = null, before: PendingEdit | null = null, composing = false;
  let previous: Checkpoint | undefined, pending: Checkpoint | undefined;
  let action: 'next' | 'finish' | 'pause' | null = null;
  let destination = './experiment.html';
  let writing = false, failed = false, invalid = !!ready.inputIssue, closed = false;
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
  const say = (copy: string) => { if (message.textContent !== copy) message.textContent = copy; };
  function showProgress() {
    progress.value = plan.pairs.reduce((n, pair) => n + Math.min(TARGET, cursor.counts[pair]), 0);
    progress.setAttribute('aria-valuetext', Math.round(progress.value / (2 * TARGET) * 100) + '% complete');
  }
  function paint() {
    if (closed || !engine) return;
    const s = engine.snapshot(performance.now()), start = input.selectionStart, end = input.selectionEnd;
    drawPassage(el('prompt'), el('typing-viewport'), input, s, start, end, input.selectionDirection === 'backward' ? start : end, noTargets);
    const needsKeyboard = ready.inputIssue === 'layout' || engine.keyboardLayout === 'unsupported';
    if (needsKeyboard || ready.inputIssue === 'flagged' || s.qualityFlags.length) {
      invalid = true;
      say(needsKeyboard ? 'This check needs a physical QWERTY keyboard. These timings cannot count.' : 'This check had an unsupported edit. Its timings cannot count.');
      message.classList.add('is-notice');
      pause.textContent = 'finish check';
    } else if (s.state === 'stopped') {
      say('This passage reached its typing limit. Pause to save it and continue on a fresh sentence.');
      input.readOnly = true;
    }
  }
  function openPassage(prompt: Prompt) {
    engine = new TypingEngine({ id: crypto.randomUUID(), prompts: [prompt], mode: 'assessment', inputMode: 'flow-v1', experimentCheck: true });
    elapsed = 0; previousInput = null; startedAt = ''; previous = undefined; before = null; key = null;
    baseMs = cursor.activeMs;
    input.value = ''; input.readOnly = false;
    el('target-description').textContent = 'Passage to copy: ' + prompt.text;
    el('next-prompt').textContent = plan.passages[cursor.typed + 1]?.text ?? '';
    stage.dataset.state = 'idle';
    paint();
  }
  function checkpoint(submitted = false) {
    if (!startedAt) return;
    const snap = engine.snapshot(performance.now());
    const sentence = submitted ? engine.submittedSummaries.at(-1) : engine.unfinishedSummary;
    if (!sentence) return;
    const { attemptedCharacters, correctAttempts, deletedCharacters } = snap.metrics;
    pending = { startedAt, sentence, activeMs: Math.min(CHECK_LIMIT_MS - baseMs, elapsed),
      attempts: { attemptedCharacters, correctAttempts, deletedCharacters },
      qwerty: engine.keyboardLayout === 'qwerty', qualityFlags: snap.qualityFlags };
  }
  async function drain() {
    if (writing || failed || closed) return;
    writing = true;
    try {
      while (pending || action) {
        if (pending) {
          const entry = pending; pending = undefined;
          try { cursor = await experiment.savePassage(id, role, entry, new Date().toISOString(), previous); }
          catch (error) { pending ??= entry; throw error; }
          previous = entry; showProgress();
          continue;
        }
        if (action === 'finish' || cursor.done) {
          await experiment.recordCheck(id, role, new Date().toISOString(),
            invalid && startedAt ? { qwerty: engine.keyboardLayout === 'qwerty', qualityFlags: engine.snapshot(performance.now()).qualityFlags } : {});
          closed = true; location.replace('./experiment.html'); return;
        }
        if (action === 'pause') { closed = true; location.assign(destination); return; }
        if (action === 'next' && cursor.next) {
          el('previous-prompt').textContent = previous?.sentence.promptText ?? '';
          openPassage(cursor.next);
        }
        action = null;
      }
    } catch (error) {
      failed = true; input.readOnly = true; clearTimeout(deadlineTimer);
      if (error instanceof Error && /different evidence|not due|unavailable|out of order/i.test(error.message)) {
        stale();
        return;
      }
      say('This check could not be saved. Your typing is still here.');
      message.classList.add('is-notice');
      el('check-recovery').hidden = false; el('retry-check').focus();
    } finally { writing = false; }
  }
  function stale() {
    failed = true; input.readOnly = true; clearTimeout(deadlineTimer);
    say('This check changed in another tab. Reopen the experiment for your saved next step.');
    el('check-recovery').hidden = false; el('retry-check').hidden = true;
    el('reopen-check').hidden = false; el('reopen-check').focus();
  }
  function stop(next: 'pause' | 'finish') {
    if (closed || failed) return;
    clearTimeout(deadlineTimer);
    if (!action) checkpoint();
    input.readOnly = true;
    action = next;
    void drain();
  }
  // Use real key timestamps for pair intervals. The active-time budget counts consecutive
  // input within the engine's five-second timing window. Reading and time away cost nothing.
  function activeInput(now: number) {
    if (previousInput !== null && now - previousInput <= 5000) elapsed += now - previousInput;
    previousInput = now;
    clearTimeout(deadlineTimer);
    const left = CHECK_LIMIT_MS - baseMs - elapsed;
    if (left <= 0) { elapsed = CHECK_LIMIT_MS - baseMs; stop('finish'); return false; }
    if (left <= 5000) deadlineTimer = setTimeout(() => { elapsed = CHECK_LIMIT_MS - baseMs; stop('finish'); }, left);
    return true;
  }
  el('edit-help').textContent = 'Space after the last word advances. Backspace corrects the passage. Escape pauses and saves.';
  el('continue-typing').onclick = () => input.focus();
  el('retry-check').onclick = () => {
    failed = false; el('check-recovery').hidden = true; message.classList.remove('is-notice'); say('');
    input.readOnly = !!action; input.focus(); void drain();
  };
  pause.onclick = () => stop(invalid ? 'finish' : 'pause');
  stage.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); stop('pause'); }
  });
  input.onkeydown = event => {
    if (event.key === 'Escape' || event.key === 'Tab' || input.readOnly || composing) return;
    if (event.key === 'Enter') { event.preventDefault(); say('Press Space after the last word to continue.'); return; }
    const now = performance.now();
    engine.keydown(event, now);
    key = event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey
      ? { key: event.key, time: now, repeat: event.repeat, start: input.selectionStart, end: input.selectionEnd } : null;
    paint();
  };
  input.onbeforeinput = event => {
    if (input.readOnly || event.inputType === 'insertLineBreak' || event.inputType === 'insertParagraph') { event.preventDefault(); return; }
    before = { value: engine.value, start: input.selectionStart, end: input.selectionEnd, type: event.inputType, data: event.data };
  };
  function accept(event: InputEvent) {
    if (input.readOnly || action || failed || closed) return;
    const now = performance.now(), edit = reconstructEdit(before ?? { value: engine.value, start: key?.start ?? 0,
      end: key?.end ?? 0, type: event.inputType || '', data: event.data }, input.value);
    if (!activeInput(now)) return;
    const matched = key && edit.text === key.key;
    const first = !startedAt;
    engine.edit({ ...edit, tracked: edit.tracked && (!edit.text || !!matched), pressTime: matched ? key!.time : undefined,
      repeat: !!matched && key!.repeat, composing: composing || event.isComposing }, now);
    if (engine.state !== 'idle') startedAt ||= new Date().toISOString();
    before = null; key = null;
    const committed = engine.snapshot(now).sentenceIndex > 0;
    if (committed) {
      clearTimeout(deadlineTimer);
      // Keep the just-typed passage visible until its immutable checkpoint is acknowledged.
      input.value = engine.submittedSummaries[0].response; input.readOnly = true;
      action = invalid ? 'finish' : 'next';
    } else {
      if (input.value !== engine.value) input.value = engine.value;
      stage.dataset.state = engine.state; paint();
    }
    if (first || committed || invalid) { checkpoint(committed); void drain(); }
  }
  input.addEventListener('input', e => accept(e as InputEvent));
  input.onkeyup = () => { key = null; };
  input.onselect = () => { if (!input.readOnly) paint(); };
  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => {
    if (input.value !== engine.value && !input.readOnly) accept(new InputEvent('input'));
    composing = false; before = null; key = null;
  });
  for (const kind of ['paste','drop']) input.addEventListener(kind, e => { e.preventDefault(); say('Please type the sentence.'); });
  input.onfocus = () => { stage.dataset.focus = 'in'; };
  input.onblur = () => { stage.dataset.focus = 'out'; previousInput = null; clearTimeout(deadlineTimer); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop('pause'); });
  window.addEventListener('pagehide', () => { if (!closed && !failed && !action) { checkpoint(); void drain(); } });
  document.addEventListener('click', event => {
    const link = (event.target as Element).closest<HTMLAnchorElement>('a[href]');
    if (!link || link.hash || event.ctrlKey || event.metaKey || closed || failed) return;
    if (input.readOnly || writing || startedAt) {
      event.preventDefault();
      destination = link.href;
      stop('pause');
    }
  });
  const unsubscribe = subscribeStorageInvalidation(async () => {
    if (writing || action || failed || closed) return;
    try {
      const fresh = await experiment.planCheck(id, role);
      if (!writing && !action && !closed && (fresh.kind !== 'ready' || fresh.progress.typed > cursor.typed)) stale();
    } catch { if (!writing && !action && !closed) stale(); }
  });
  window.addEventListener('pagehide', unsubscribe, { once:true });
  showProgress();
  if (cursor.next) { openPassage(cursor.next); input.focus(); }
  else { action = 'finish'; void drain(); }
}
