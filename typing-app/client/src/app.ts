import './style.css';
import './insights.css';
import './practice-stage.css';
import './drill-focus.css';
import './journey.css';
import { readJourneys } from './journey-history.ts';
import { journeyBlock, type Journey } from './journey.ts';
import { graduationLine } from './journey-copy.ts';
import { renderContext, targetHint, targetPositions, type PassageTarget } from './passage-target.ts';
import { extrapolationNote, generalReason, manualReason, suggestedReadiness } from './practice-copy.ts';
import { completedLabel, drillTarget, mountDrillFocus } from './drill-focus.ts';
import './real-text.css';
import { keysMethod, mountResultKeys, summarizeResultKeys } from './result-keys.ts';
import { renderFindings, runFindings } from './findings.ts';
import { drawLineChart } from './chart.ts';
import { gapAmount } from './gap-wording.ts';
import { mountPairProgress, mountResultPairInsights } from './pair-insights.ts';
import { practiceHref } from './pair-insights-data.ts';
import { mountPatternHistory, mountPatternResult } from './pattern-insights.ts';
import '@ui-sdk/web/segmented-control';
import '@ui-sdk/web/collapsible';
import type { UiChangeEvent, UiCollapsibleElement, UiSegmentedControlElement, UiSelectElement } from '@ui-sdk/web';
import { CORPUS_VERSION, selectPrompts } from './corpus.ts';
import { assessmentPrompts, manualPairs, selectAssessmentPrompts, selectPairPrompts, selectWordPrompts, wordPassages } from './corpus-v2.ts';
import { wordDrillLabel } from './word-drill.ts';
import { advanceCustomText, customPrompts, readCustomText, realAssessmentPrompts, selectRealPrompts, type TextKind } from './real-text.ts';
import { mountRealTextControls, realTextWhy } from './real-text-controls.ts';
import { TypingEngine, type SessionResult, type SentenceSummary, SUPPORTED_DURATIONS, type DurationMs } from './engine.ts';
import { getResult, getSavedSource, latestSavedSource, listSavedSources, deleteResult, listResultsPage, getStorageDiagnostics,
  saveSource, subscribeStorageInvalidation, type Persistence } from './storage.ts';
import { isFiniteSource, type SavedSource, type FinitePracticeResult } from './finite-practice-result.ts';
import { FIT_MIN_SENTENCES, readCoach, type CoachReadout } from './coach.ts';
import { loadPreferences, savePreferences, withRemembered } from './preferences.ts';
import { UnsavedResults, unsavedLine, newSaveRecord, applyOutcome, type SaveRecord } from './unsaved.ts';

import { parseModelArtifact, predictSentence, type ModelArtifact } from './model.ts';
import { selectHistory, buildHistory, appendHistory, resolveRetest, compatible } from './profile.ts';

// Optional bundled evidence: a missing artifact must not disable ordinary typing.
const generated = import.meta.glob(['./generated/model.json', './generated/benchmark.json'], { eager: true, import: 'default' });
let artifact: ModelArtifact | null = null;
try { artifact = parseModelArtifact(generated['./generated/model.json']); } catch { /* honest no-model state */ }
const settings = (durationMs: DurationMs, text?: TextKind): SessionResult['settings'] => ({durationMs, inputMode: 'flow-v1', language: 'en', qwerty: true, corpusVersion: CORPUS_VERSION, ...(text ? {text} : {})});
const assessmentBank = (text?: TextKind) => text === 'real' ? realAssessmentPrompts : assessmentPrompts;
function typingHelp(prompt: string, value: string): string {
  const instructions = 'Space advances words; Backspace corrects the current passage. Enter does not advance. Tab restarts the block; Shift+Tab, or Escape then Tab, leaves the passage. Completed passages cannot be edited.';
  for (let index = 0; index < value.length; index++) {
    if (value[index] === prompt[index]) continue;
    const correction = index >= prompt.length ? 'remove the extra character' : `expected ${prompt[index] === ' ' ? 'a space' : JSON.stringify(prompt[index])}`;
    return `${instructions} Correction at character ${index + 1}: ${correction}.`;
  }
  return instructions;
}
function parseDuration(value: string | null, inherited: DurationMs = 60000): {durationMs: DurationMs; reason: string} {
  if (value === null) return {durationMs: inherited, reason: ''};
  const supported = SUPPORTED_DURATIONS.find(duration => String(duration / 1000) === value);
  return supported ? {durationMs: supported, reason: ''} : {durationMs: 60000, reason: 'Unsupported duration. Using 60 seconds.'};
}
type PracticeKind = 'general' | 'recommended' | 'manual' | 'word';
function parsePracticeChoice(kind: string | null, pair: string | null, pairs: readonly string[], word?: string | null): {kind: PracticeKind; pair?: string; word?: string; reason: string} {
  if (kind === 'word') {
    if (word && wordPassages(word).length) return {kind, word, reason: ''};
    return {kind: 'general', reason: 'No matching word exercise. Using General practice.'};
  }
  if (kind === 'manual') {
    if (pair && pairs.includes(pair)) return {kind, pair, reason: ''};
    return {kind: 'general', reason: 'Unsupported manual pair. Using General practice; choose a pair from the supported list.'};
  }
  if (kind === 'recommended') return {kind, reason: ''};
  return {kind: 'general', reason: kind && kind !== 'general' ? 'Unsupported practice choice. Using General practice.' : ''};
}
async function calibration(actualSettings: SessionResult['settings']) {
  let sentences: SentenceSummary[] = [];
  let cursor: {completedAt: string; id: string} | null = null;
  const diagnostics: string[] = [];
  for (;;) {
    let batch: SessionResult[];
    try { batch = await listResultsPage(cursor); }
    catch { diagnostics.push('Browser history is unavailable. This run can still be exported if saving fails.'); break; }
    for (const notice of getStorageDiagnostics()) if (!diagnostics.includes(notice)) diagnostics.push(notice);
    // Pages arrive newest first; each selection is chronological. Keep only ten summaries,
    // never previously scanned sessions or a growing history-wide sort.
    sentences = [...selectHistory(batch, actualSettings), ...sentences].slice(-10);
    if (sentences.length >= 10 || batch.length < 100) break;
    const last = batch.at(-1)!; cursor = {completedAt: last.completedAt, id: last.id};
  }
  return {sentences, diagnostics};
}
function storageNoticeText(messages: readonly string[]) {
  return `Some saved evidence could not be read (${messages.length} notice${messages.length === 1 ? '' : 's'}). Invalid records are skipped, not deleted. ${messages.includes('Browser history is unavailable. This run can still be exported if saving fails.') ? 'Browser history is unavailable. You can still type and export this run if saving fails.' : 'Valid history is retained; export it before clearing browser data.'}`;
}
// The practice stage routes this notice into its reserved slot so it never pushes the stage down.
let stageNotice: ((message: string) => void) | null = null;
function storageNotice(messages: readonly string[]) {
  if (!messages.length) return;
  if (stageNotice) { stageNotice(storageNoticeText(messages)); return; }
  const notice = document.createElement('p'); notice.className = 'notice';
  notice.textContent = storageNoticeText(messages);
  $('#main').prepend(notice);
}

const app = document.querySelector<HTMLDivElement>('#app')!;
const page = document.body.dataset.page;
const params = new URLSearchParams(location.search);
const format = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 1 });
const accuracy = (value: number | null) => value === null ? '—' : `${format(value)}%`;
const date = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

function shell(content: string, layout: {stage?: boolean} = {}) {
  const here = page === 'home' || (page === 'practice' && params.get('mode') === 'practice') ? 'practice' : page === 'practice' ? 'assessment' : page;
  const links = [['practice', './index.html'], ['assessment', './practice.html'], ['progress', './progress.html'], ['lab', './lab.html']]
    .map(([name, href]) => `<a href="${href}" ${here === name ? 'aria-current="page"' : ''}>${name}</a>`).join('');
  app.innerHTML = `<header class="topbar">
    <a class="brand" href="./index.html"><span class="brand-mark" aria-hidden="true">t_</span><span class="brand-name">typeforge</span></a>
    <nav class="site-nav" aria-label="Main navigation">${links}</nav>
    <ui-collapsible class="nav-menu" id="nav-menu">
      <ui-collapsible-trigger><button type="button" class="key key-small">menu</button></ui-collapsible-trigger>
      <ui-collapsible-panel class="nav-menu-panel" keep-mounted hidden><nav aria-label="Main navigation">${links}</nav></ui-collapsible-panel>
    </ui-collapsible>
  </header><main id="main" class="${layout.stage ? 'main-stage' : 'main-page'}">${content}</main>
  <footer class="site-footer"><p>Results stay in this browser.</p></footer>`;
}

function showError(message: string) {
  shell(`<section class="page-intro"><p class="micro">Something needs attention</p><h1>We could not load this page.</h1><p id="error" class="lead"></p><a class="key key-primary" href="./index.html">Back to practice</a></section>`);
  $('#error').textContent = message;
}

// `/` is practice itself: no hero, welcome or setup step on first or later visits.
async function home() {
  const requested = new URLSearchParams(location.search);
  requested.set('mode', 'practice');
  await practice(requested, {home: true});
}

// Focus the user moves while the stage is being prepared must never be taken back.
let preparationFocusMoved = false;
document.addEventListener('focusin', () => { preparationFocusMoved = true; });

type PendingEdit = { value: string; start: number; end: number; type: string; data: string | null };
type PhysicalKey = { key: string; time: number; repeat: boolean; start: number; end: number };

// Native selection ranges disambiguate repeated letters and replacing equal text.
function reconstructEdit(before: PendingEdit, value: string) {
  const { value: old, start, end, type, data } = before;
  if (type.startsWith('insert') && data !== null && old.slice(0, start) + data + old.slice(end) === value) {
    return { start, end, text: data, tracked: type === 'insertText' && data.length === 1 };
  }
  if (type.startsWith('delete')) {
    let from = start;
    let to = end;
    if (start === end) {
      const count = old.length - value.length;
      if (type.endsWith('Backward')) from -= count;
      else if (type.endsWith('Forward')) to += count;
    }
    if (from >= 0 && to >= from && old.slice(0, from) + old.slice(to) === value) {
      return { start: from, end: to, text: '', tracked: true };
    }
  }
  let from = 0;
  while (from < old.length && from < value.length && old[from] === value[from]) from++;
  let tail = 0;
  while (tail < old.length - from && tail < value.length - from && old[old.length - 1 - tail] === value[value.length - 1 - tail]) tail++;
  return { start: from, end: old.length - tail, text: value.slice(from, value.length - tail), tracked: false,
    inputData: type.startsWith('insert') ? data : null };
}

const esc = (text: string) => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const ended = (state: string) => state === 'completed' || state === 'aborted' || state === 'stopped';

const speedWpm = (speed: number) => Math.round(12000 / Math.exp(speed));
const gapPercent = (gap: number) => Math.round(100 * Math.expm1(gap)) || 'less than 1';
const speedNote = 'The model learned from typing at about 32 to 150 WPM. At this speed it extrapolates. The fit check decides whether those expectations hold.';

const keyboardTimingLine = 'Timing predictions need a physical QWERTY keyboard.';
const keyboardLabLine = 'Your last run didn’t count: these timings need a physical QWERTY keyboard, which TypeForge detects as you type.';
const keyboardResultLine = 'This run doesn’t count toward trends or Suggested, which need a physical QWERTY keyboard. TypeForge detects one as you type.';

async function savedCoachContext(signal?: AbortSignal, includeCoach = true) {
  const [coach, latest, latestStandard] = await Promise.all([
    includeCoach ? readCoach(signal).catch(() => null) : null,
    latestSavedSource().catch(() => null),
    latestSavedSource(source => !source.settings.text).catch(() => null),
  ]);
  return { coach, latestNonQwerty: latestStandard?.settings.qwerty === false, firstVisit: latest === undefined };
}

type StageOptions = { home?: boolean };

async function practice(requested: URLSearchParams = new URLSearchParams(location.search), options: StageOptions = {}) {
  const mode = requested.get('mode') === 'practice' ? 'practice' : 'assessment';
  // Remembered values only fill settings the URL leaves absent; layout never feeds prompt choice.
  const preferences = loadPreferences();
  const params = withRemembered(requested, mode, preferences);
  let excluded: string[] = [];
  let sourceAssessmentId: string | undefined;
  let origin: SessionResult | null = null;
  let lineageMessage = '';
  const originId = params.get('retest') ?? params.get('from');
  if (originId) {
    try { origin = await getResult(originId) ?? null; }
    catch { origin = null; } // Unreadable evidence cannot establish a fresh comparison.
  }
  const parsedDuration = parseDuration(params.get('duration'), origin?.settings.durationMs);
  let durationMs = parsedDuration.durationMs;
  let practiceChoice = parsePracticeChoice(mode === 'practice' ? params.get('practice') : null, params.get('pair'), manualPairs, params.get('word'));
  const retesting = params.has('retest') && origin?.mode === 'assessment';
  const requestedText = params.get('text');
  const format = requestedText === 'real' || requestedText === 'custom' || requestedText === 'standard' ? requestedText
    : retesting ? origin?.settings.text ?? 'standard' : undefined;
  let realText = format ? format !== 'standard' : Boolean(preferences[mode].realText);
  let useCustom = format ? format === 'custom' : Boolean(preferences[mode].customText);
  let savedText = realText && useCustom ? readCustomText() : null;
  const textAvailable = () => mode === 'assessment' || practiceChoice.kind === 'general';
  const textKind = (): TextKind | undefined => realText && textAvailable() ? (useCustom && savedText ? 'custom' : 'real') : undefined;
  if (params.has('retest')) {
    const resolved = resolveRetest(origin, settings(durationMs, textKind()), assessmentBank(textKind()));
    if (resolved.kind === 'retest') { excluded = resolved.excludedPromptIds; sourceAssessmentId = resolved.sourceAssessmentId; }
    else lineageMessage = `New assessment: ${resolved.reason}`;
  } else if (mode === 'practice' && origin?.mode === 'assessment' && origin.eligibleForProgress && compatible(origin, settings(durationMs, textKind()))) sourceAssessmentId = origin.id;
  // Optional saved evidence loads after the stage is ready; General practice never waits for it.
  let history: SentenceSummary[] = [];
  let historyKey = durationMs;
  let runHistory: SentenceSummary[] = [];
  const initialWord = practiceChoice.word;
  let coach: CoachReadout | null = null;
  let whyCoach: CoachReadout | null = null;
  let whyJourney: Journey | undefined;
  let latestNonQwerty = false;
  let suggestedPair: string | null = null;
  const wantsSuggested = () => mode === 'practice' && practiceChoice.kind === 'recommended';
  const choosePrompts = () => {
    if (textKind() === 'custom' && savedText) return customPrompts(savedText);
    if (textKind() === 'real') return selectRealPrompts(mode, excluded);
    if (suggestedPair) return selectPairPrompts(suggestedPair);
    if (mode === 'assessment') return selectAssessmentPrompts(excluded);
    if (practiceChoice.kind === 'word') return selectWordPrompts(practiceChoice.word!);
    if (practiceChoice.kind === 'manual') return selectPairPrompts(practiceChoice.pair!);
    return selectPrompts('practice');
  };
  let prompts = choosePrompts();
  const initialPair = practiceChoice.pair ?? 'th';
  shell(`<h1 class="sr-only">${mode === 'practice' ? 'Practice' : 'Assessment'}</h1>
  <div class="column">
  <section class="rail" id="rail" aria-label="${mode === 'practice' ? 'Practice' : 'Assessment'} settings">
    <div class="rail-group">
      <ui-segmented-control id="duration" class="keys" aria-label="Duration in seconds" default-value="${durationMs / 1000}">
        ${SUPPORTED_DURATIONS.map(value => `<ui-segmented-control-item value="${value / 1000}">${value / 1000}</ui-segmented-control-item>`).join('')}
      </ui-segmented-control><span class="unit" aria-hidden="true">s</span>
    </div>
    ${mode === 'practice' ? `<span class="rail-rule" aria-hidden="true"></span>
    <div class="rail-group">
      <ui-segmented-control id="practice-kind" class="keys" aria-label="Practice" default-value="${practiceChoice.kind}">
        <ui-segmented-control-item value="general">general</ui-segmented-control-item>
        ${initialWord ? '<ui-segmented-control-item value="word">word</ui-segmented-control-item>' : ''}
        <ui-segmented-control-item value="manual">pair</ui-segmented-control-item>
        <ui-segmented-control-item value="recommended" id="suggested-item"><span>suggested<span id="suggested-pair"></span></span></ui-segmented-control-item>
      </ui-segmented-control>
      <ui-select id="manual-pair" class="pair-select" default-value="${initialPair}" ${practiceChoice.kind === 'manual' ? '' : 'hidden'}>
        <ui-select-label class="sr-only">Pair</ui-select-label>
        <ui-select-trigger><button type="button" class="key"><ui-select-value>${initialPair}</ui-select-value><span class="caret-glyph" aria-hidden="true">▾</span></button></ui-select-trigger>
        <ui-select-content class="pair-list"></ui-select-content>
      </ui-select>
    </div>` : ''}
    <span class="rail-rule" aria-hidden="true"></span>
    <button type="button" class="key" id="real-text" aria-pressed="false">real text</button>
  </section>
  <p id="settings-status" class="sr-only"></p>
  <p id="today-summary" class="micro today"><span class="first-visit">New here? Type a few General blocks and TypeForge will find the letter pairs that slow you down.</span><span id="today-count"></span></p>
  <section class="stage" id="stage" aria-label="Typing exercise" data-state="idle" data-focus="out" data-mode="${mode}">
    <div class="run-line">
      <span class="countdown" id="remaining" role="timer" aria-label="Seconds left">${durationMs / 1000}</span>
      <p class="micro block-label" id="block-identity"></p>
      <ui-collapsible class="why" id="why">
        <ui-collapsible-trigger><button type="button" class="text-button">why?</button></ui-collapsible-trigger>
        <ui-collapsible-panel class="why-panel" keep-mounted hidden>
          <p id="focus-state"></p><div id="coach-why"></div>
          <p id="exercise-intro" ${mode === 'assessment' ? '' : 'hidden'}>English · lowercase · ${sourceAssessmentId && mode === 'assessment' ? 'fresh assessment passages' : 'short sentences'}</p><p id="prediction-state" ${mode === 'assessment' ? '' : 'hidden'}></p>
          <p id="timer-note">The timer keeps running if you leave the text. Interrupted runs stay in history, outside headline progress.</p>
          ${realTextWhy}
        </ui-collapsible-panel>
      </ui-collapsible>
    </div>
    <label class="sr-only" for="typing-input">Type the passage</label>
    <p id="target-description" class="sr-only"></p>
    <p id="typing-help" class="sr-only"><span id="edit-help"></span><span id="practice-target-help"></span></p>
    <div class="surface-wrap">
      <div class="stage-cover"><button class="key key-primary" id="continue-typing" type="button">start typing ↵</button></div>
      <div class="typing-surface" id="typing-viewport">
        <p id="previous-prompt" class="passage-context" aria-hidden="true"></p>
        <div class="active-passage"><div class="prompt" id="prompt" aria-hidden="true"></div>
          <textarea class="typing-input" id="typing-input" rows="1" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="target-description typing-help"></textarea>
        </div><p id="next-prompt" class="passage-context" aria-hidden="true"></p>
      </div>
    </div>
    <div class="slot-row">
      <div class="slot" id="slot" role="status" aria-live="polite"><div class="carried" id="carried" hidden></div><p id="layout-status" class="slot-text" hidden>${keyboardTimingLine}</p><p id="exercise-warning" class="slot-text"></p></div>
      <button class="key" id="restart" type="button">restart</button>
    </div>
    <p class="foot-hints"><kbd>space</kbd> next<span class="wide-only"> passage</span> · <kbd>backspace</kbd> fix<span class="wide-only"> · <kbd>tab</kbd> restart</span></p>
    <p id="exercise-state" class="sr-only" role="status">Ready when you are.</p>
    <div id="completion" class="completion" hidden></div>
  </section>
  </div>`, {stage: true});
  const makeEngine = () => new TypingEngine({
    id: crypto.randomUUID(), prompts, mode, durationMs, inputMode: 'flow-v1', corpusVersion: CORPUS_VERSION,
    text: textKind(),
    ...(mode === 'practice' && practiceChoice.kind === 'manual' ? { manualDrill: { pair: practiceChoice.pair!, source: 'manual' as const } } : {}),
    ...(mode === 'practice' && practiceChoice.word ? { wordDrill: { word: practiceChoice.word, passageCount: prompts.length } } : {}),
    ...(suggestedPair ? { practiceFocus: { source: 'model' as const, pair: suggestedPair } } : {}),
    ...(sourceAssessmentId ? { sourceAssessmentId } : {}),
  });
  let engine = makeEngine();
  let prepAbort: AbortController | null = null;
  let coachFresh = false;
  let coachMessage = '';
  let fallbackForBlock = false;
  let frozen: { label: string } | null = null;

  // Predictions freeze once per sentence. Late evidence re-runs prepare() for labels; it refines
  // predictions from the next sentence and never re-freezes one already shown.
  const prepared = new WeakMap<TypingEngine, {sentenceIndex: number; preparation: ReturnType<typeof predictSentence> | null}>();
  function prepare(now = performance.now()) {
    const snapshot = engine.snapshot(now);
    const earlier = prepared.get(engine);
    const preparation = earlier?.sentenceIndex === snapshot.sentenceIndex ? earlier.preparation
      : !textKind() && engine.keyboardLayout !== 'unsupported' ? predictSentence(snapshot.prompt.text, buildHistory([...history, ...runHistory]), artifact) : null;
    if (earlier?.sentenceIndex !== snapshot.sentenceIndex) {
      if (preparation?.predictions) engine.setSentencePredictions(snapshot.sentenceIndex, preparation.predictions);
      prepared.set(engine, {sentenceIndex: snapshot.sentenceIndex, preparation});
    }
    $('#prediction-state').textContent = engine.keyboardLayout === 'unsupported' ? keyboardTimingLine : preparation?.status === 'candidate-and-baseline' ? 'Experimental model + historical baseline · predictions frozen before each sentence.' : `${preparation?.status === 'baseline-only' ? 'Historical baseline only' : 'Predictions unavailable'}: ${preparation?.reason ?? 'No supported observations yet.'}`;
    const focus = mode === 'assessment' ? 'Keep typing; a space after the last word brings the next passage.' : '';
    $('#focus-state').textContent = [lineageMessage, practiceChoice.reason, focus].filter(Boolean).join(' ');
    $('#timer-note').hidden = mode === 'practice' && practiceChoice.kind !== 'general';
    // Observed facts only: the current choice, never an invented target.
    const label = `${frozen?.label ?? blockIdentity()} · ${durationMs / 1000} s${repeated(snapshot.sentenceIndex) ? ' · repeated passage' : ''}`;
    const displayLabel = textKind() ? label.replace('real text', 'real text').replace('repeated passage', 'repeated passage')
      .replaceAll(' · ', ' · ') : practiceChoice.word ? label : label.replaceAll(' · ', ' · ');
    if ($('#block-identity').textContent !== displayLabel) $('#block-identity').textContent = displayLabel;
    if ($('#remaining').textContent !== String(Math.ceil(snapshot.remainingMs / 1000))) $('#remaining').textContent = String(Math.ceil(snapshot.remainingMs / 1000));
    const v2Passage = mode === 'assessment' || practiceChoice.kind === 'manual' || suggestedPair ||
      (practiceChoice.word && !snapshot.prompt.id.startsWith('practice-'));
    stage.dataset.bankVersion = v2Passage || textKind() ? '2' : '1';
    stage.dataset.longPair = String((practiceChoice.kind === 'manual' || !!practiceChoice.word || !!suggestedPair) && prompts.some(prompt => prompt.text.length > 49));
    stage.dataset.promptIds = prompts.map(prompt => prompt.id).join(' ');
  }
  const input = $<HTMLTextAreaElement>('#typing-input');
  const duration = $<UiSegmentedControlElement>('#duration');
  const practiceKind = mode === 'practice' ? $<UiSegmentedControlElement>('#practice-kind') : null;
  const manualPair = mode === 'practice' ? $<UiSelectElement>('#manual-pair') : null;
  const stage = $('#stage');
  const why = $<UiCollapsibleElement>('#why');
  const whyPanel = $('.why-panel');
  const surface = $('.surface-wrap');
  // A long explanation can be taller than the reserved passage area on a narrow screen.
  const whySize = new ResizeObserver(() => {
    const panel = whyPanel.getBoundingClientRect();
    if (panel.height) {
      loadJourneyWhy();
      const height = Math.max(0, panel.bottom - surface.getBoundingClientRect().top + 16);
      const firstGlyph = surface.querySelector('#prompt > span');
      surface.toggleAttribute('data-covered', !!firstGlyph && panel.bottom > firstGlyph.getBoundingClientRect().top);
      surface.style.setProperty('--why-space', `${height}px`);
    }
  });
  whySize.observe(whyPanel);
  let before: PendingEdit | null = null;
  let key: PhysicalKey | null = null;
  let composing = false;
  let allowTabExit = false;
  let finished = false;
  let restarting = false;
  let disposed = false;
  let restartGeneration = 0;
  let timer: ReturnType<typeof setInterval>;
  let lastState = '';
  let lastPromptKey = '';
  let previousPromptText = '';
  let previousResponse = '';
  let renderedSentence = -1;
  let markedLetters = new Set<number>();
  let undoUsed = false;
  let repeatRequested = false;

  function repeated(submitted: number) {
    return textKind() === 'custom' && savedText !== null && savedText.position + submitted >= prompts.length;
  }
  function blockIdentity() {
    if (textKind() === 'custom') return 'Your text';
    if (textKind() === 'real') return `${mode === 'assessment' ? 'Assessment' : 'General practice'} · real text`;
    if (mode === 'assessment') return sourceAssessmentId ? 'Fresh retest' : 'Assessment';
    if (practiceChoice.word) return wordDrillLabel({ word: practiceChoice.word, passageCount: prompts.length });
    if (practiceChoice.kind === 'manual') return `Pair practice · ${practiceChoice.pair}`;
    return suggestedPair ? `Suggested practice · ${suggestedPair}` : 'General practice';
  }
  function freezeRun() {
    if (wantsSuggested()) prepAbort?.abort();
    if (slotLevel === 1) clearSlot();
    return frozen = { label: blockIdentity() };
  }
  function blockTarget(): PassageTarget | null {
    if (practiceChoice.word) return { kind: 'word', text: practiceChoice.word };
    const pair = practiceChoice.pair ?? suggestedPair;
    return pair ? { kind: 'pair', text: pair } : null;
  }

  // ET-1: completed sources whose save is not confirmed stay recoverable on this page (src/unsaved.ts).
  // Same-page continuation adopts the current record; leaving the page holds once while any remain.
  let currentSave: SaveRecord | null = null;
  let leavingTo: string | null = null;
  let leaveConfirmed = false;
  const unsaved = new UnsavedResults({ save: saveSource, onChange: () => renderUnsaved() });
  function carryUnsaved() { const record = currentSave; currentSave = null; unsaved.adopt(record); }
  // One line in the reserved slot, above any other message (highest priority), fixed slot height.
  function renderUnsaved() {
    if (disposed) return;
    const line = $('#carried');
    const atRisk = unsaved.atRisk(currentSave);
    if (leavingTo && !atRisk.length) leavingTo = null; // everything saved while held: nothing to lose
    const list = leavingTo ? atRisk : unsaved.listed;
    const text = unsavedLine(list, unsaved.retrying, Boolean(leavingTo));
    const canRetry = !leavingTo && !unsaved.retrying && list.some(entry => entry.state === 'failed');
    const renderKey = `${leavingTo ?? ''}|${text}|${canRetry}`;
    // Static during a run (never focusable, never steals focus) unless the person asked to leave.
    line.inert = engine.state === 'running' && !leavingTo;
    line.toggleAttribute('data-leaving', Boolean(leavingTo));
    if (line.dataset.key === renderKey) return;
    line.dataset.key = renderKey;
    const hadFocus = line.contains(document.activeElement);
    line.hidden = !text;
    if (!text) {
      line.replaceChildren();
      if (hadFocus) returnFocus();
      return;
    }
    line.innerHTML = `<span class="carried-text"></span>${leavingTo ? '' : `<button type="button" class="key key-small" data-act="retry"${canRetry ? '' : ' disabled'}>retry save</button>`}`
      + `<button type="button" class="key key-small" data-act="export">export</button>`
      + `<button type="button" class="key key-small" data-act="${leavingTo ? 'leave' : 'discard'}">${leavingTo ? 'leave without saving' : 'discard'}</button>`;
    line.querySelector('.carried-text')!.textContent = text;
    if (hadFocus) line.querySelector<HTMLButtonElement>(leavingTo ? '[data-act="export"]' : '[data-act="retry"]:not(:disabled), [data-act="export"]')?.focus();
  }
  $('#carried').addEventListener('click', event => {
    const act = (event.target as Element | null)?.closest<HTMLButtonElement>('button[data-act]')?.dataset.act;
    if (!act || disposed) return;
    if (act === 'retry') void unsaved.retry();
    else if (act === 'export') {
      const list = leavingTo ? unsaved.atRisk(currentSave) : [...unsaved.listed];
      download(list.map(entry => entry.source), `typeforge-unsaved-${list.length}-results.json`);
      for (const entry of list) entry.exported = true;
      $('#carried').dataset.key = '';
      renderUnsaved();
    } else if (act === 'discard') unsaved.discard();
    else if (act === 'leave' && leavingTo) { const destination = leavingTo; leavingTo = null; leaveConfirmed = true; location.assign(destination); }
  });
  // Leaving the page loses the in-memory list, so while any result is unsaved the first in-app
  // navigation is held: the slot line explains, Export takes focus, and leaving is a second choice.
  document.addEventListener('click', event => {
    if (disposed || leaveConfirmed || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
    const destination = new URL(link.href, location.href);
    if (destination.origin !== location.origin || (destination.pathname === location.pathname && destination.search === location.search && destination.hash)) return;
    if (!unsaved.atRisk(currentSave).length) return;
    event.preventDefault();
    if (currentSave) currentSave.onSettled ??= () => renderUnsaved();
    leavingTo = destination.href;
    renderUnsaved();
    $<HTMLButtonElement>('#carried [data-act="export"]').focus();
  }, true);
  // Returning to the passage cancels a held departure; the line becomes static again during a run.
  input.addEventListener('focus', () => { if (leavingTo) { leavingTo = null; renderUnsaved(); } });
  function returnFocus() {
    if (document.activeElement && document.activeElement !== document.body) return;
    if (finished) document.querySelector<HTMLElement>('#result-actions .key-primary')?.focus();
    else if (!input.disabled) input.focus();
  }

  // Reserved feedback slot. Levels: 1 transient hint, 2 integrity/Undo notice, 3 safety stop.
  // Its height is fixed, so showing, replacing or clearing a message never moves the stage.
  function warning(message: string, level = 1) {
    const text = $('#exercise-warning');
    if (level < slotLevel && text.textContent) return;
    slotLevel = level;
    hintMark = '';
    text.hidden = false;
    text.className = `slot-text ${level === 1 ? 'is-hint' : 'is-notice'}`;
    // Unchanged text is never rewritten, so the polite region announces each message once.
    if (text.textContent !== message) text.textContent = message;
  }
  let slotLevel = 0;
  let hintMark = '';
  function clearSlot() {
    slotLevel = 0;
    hintMark = '';
    $('#exercise-warning').textContent = '';
  }
  function setRunState(state: string) {
    stage.dataset.state = state;
    document.body.dataset.run = stage.dataset.state;
    const running = state === 'running';
    updateTextControls(textKind(), textAvailable() && !running);
    if (textKind()) stage.dataset.text = textKind();
    else delete stage.dataset.text;
    // Why? is visibly unavailable while typing: not focusable, never an inert-looking active link.
    why.toggleAttribute('disabled', running);
    why.inert = running;
    if (running && why.open) why.api.close();
    $('#continue-typing').textContent = running ? 'continue typing ↵' : 'start typing ↵';
    $('#carried').inert = running && !leavingTo;
  }
  // Focus moves to the native input only from neutral focus or the control that asked for it.
  function mayFocusInput() {
    const active = document.activeElement;
    return !active || active === document.body || active === stage || active === input || ['restart', 'again', 'continue-typing'].includes(active.id);
  }
  function paint(now = performance.now()) {
    const snapshot = engine.tick(now);
    const layoutStatus = $('#layout-status');
    const hideLayout = engine.keyboardLayout !== 'unsupported' || ended(snapshot.state);
    if (layoutStatus.hidden !== hideLayout) {
      layoutStatus.hidden = hideLayout;
      if (!hideLayout) $('#prediction-state').textContent = keyboardTimingLine;
    }
    const remaining = String(Math.ceil(snapshot.remainingMs / 1000));
    if ($('#remaining').textContent !== remaining) $('#remaining').textContent = remaining;
    const start = input.selectionStart ?? snapshot.value.length;
    const end = input.selectionEnd ?? start;
    const caret = input.selectionDirection === 'backward' ? start : end;
    const promptKey = `${snapshot.sentenceIndex}:${snapshot.value}:${start}:${end}:${caret}`;
    if (lastPromptKey !== promptKey) {
      const prompt = $('#prompt');
      prompt.replaceChildren();
      if (!lastPromptKey || renderedSentence !== snapshot.sentenceIndex) {
        const target = blockTarget();
        markedLetters = targetPositions(snapshot.prompt.text, target);
        $('#target-description').textContent = `Passage to copy: ${snapshot.prompt.text}`;
        const description = target ? ` Practising ${target.text}.` : '';
        const targetHelp = $('#practice-target-help');
        if (targetHelp.textContent !== description) targetHelp.textContent = description;
        renderContext($('#previous-prompt'), previousPromptText, target, previousResponse);
        renderContext($('#next-prompt'), engine.nextPrompt.text, target);
        renderedSentence = snapshot.sentenceIndex;
      }
      const editHelp = $('#edit-help');
      const help = typingHelp(snapshot.prompt.text, snapshot.value);
      if (editHelp.textContent !== help) editHelp.textContent = help;
      // Mirror the actual response, not target offsets: extra letters and native
      // selections must wrap at exactly the same positions as the textarea.
      const displayed = snapshot.value + snapshot.prompt.text.slice(snapshot.value.length);
      let mismatch: HTMLElement | null = null;
      let expected = '';
      for (let index = 0; index <= displayed.length; index++) {
        const span = document.createElement('span');
        span.textContent = displayed[index] ?? '​';
        const wrong = index < snapshot.value.length && snapshot.value[index] !== snapshot.prompt.text[index];
        span.className = [index < snapshot.value.length ? (wrong ? 'wrong' : 'correct') : '',
          markedLetters.has(index) && !wrong ? 'practice-target' : '',
          index >= start && index < end ? 'selected' : '', index === caret ? 'cursor' : ''].filter(Boolean).join(' ');
        // A Space typed over a letter would draw a blank. The space stays (it is a wrap point in the
        // textarea too) and CSS draws the replaced letter over it, out of flow.
        const replaced = snapshot.prompt.text[index];
        if (wrong && displayed[index] === ' ' && replaced && replaced !== ' ') { span.classList.add('typed-space'); span.dataset.letter = replaced; }
        if (wrong && !mismatch) {
          // Lowest positional mismatch only; no edit-distance alignment is inferred.
          mismatch = span;
          expected = index >= snapshot.prompt.text.length ? 'extra' : snapshot.prompt.text[index] === ' ' ? '␣' : snapshot.prompt.text[index]!;
          span.classList.add('first-mismatch');
          span.dataset.expected = expected;
        }
        prompt.append(span);
      }
      lastPromptKey = promptKey;
      // A transient hint clears at the next accepted insertion or passage commit, not on caret moves.
      const mark = `${snapshot.sentenceIndex}:${snapshot.value.length}`;
      if (slotLevel === 1) {
        if (!hintMark) hintMark = mark;
        else {
          const [markSentence, markLength] = hintMark.split(':').map(Number);
          if (snapshot.sentenceIndex !== markSentence || snapshot.value.length > markLength!) clearSlot();
        }
      }
      const marker = prompt.querySelector<HTMLElement>('.cursor');
      const viewport = $('#typing-viewport');
      if (marker) {
        // One read batch inside the existing forced layout: caret, viewport and mismatch
        // rectangles are read before any write, so the cue adds no extra layout pass.
        const markerRect = marker.getBoundingClientRect();
        const viewRect = viewport.getBoundingClientRect();
        const mismatchRect = mismatch?.getBoundingClientRect();
        const scrolled = viewport.scrollTop;
        const viewHeight = viewport.clientHeight;
        const top = markerRect.top - viewRect.top + scrolled;
        const nextScroll = Math.max(0, top - viewHeight / 2);
        viewport.scrollTop = nextScroll;
        if (mismatch && mismatchRect && mismatch !== marker) {
          const mismatchTop = mismatchRect.top - viewRect.top + scrolled;
          const sameLine = Math.abs(mismatchRect.top - markerRect.top) < markerRect.height / 2;
          const visible = mismatchTop >= nextScroll && mismatchTop + mismatchRect.height <= nextScroll + viewHeight;
          if (!sameLine || !visible) {
            marker.dataset.pointer = `↶ earlier error · expected ${expected}`;
            marker.classList.add(markerRect.left - viewRect.left > viewRect.width / 2 ? 'pointer-left' : 'pointer-right');
          }
        }
      }
      input.scrollTop = 0;
    }
    if (snapshot.state !== lastState) {
      $('#exercise-state').textContent = snapshot.state === 'running' ? 'Timer running. Keep typing; Space advances the passage.' : snapshot.state === 'completed' ? 'Time is up. Your result is ready.' : 'Ready when you are.';
      lastState = snapshot.state;
      setRunState(snapshot.state);
    }
    if (snapshot.state !== 'stopped' && snapshot.qualityFlags.length) warning(integrityCopy(snapshot.qualityFlags, undoUsed), 2);
    if (snapshot.state === 'completed' && !finished) void finish();
    if (snapshot.state === 'stopped' && !finished) {
      finished = true;
      clearInterval(timer);
      before = null; key = null;
      input.value = snapshot.value;
      input.readOnly = true;
      const diagnostic = engine.stoppedSnapshot();
      $('#exercise-state').textContent = 'Session safety limit reached. Export the partial diagnostic or restart.';
      warning(`Stopped safely: ${diagnostic?.stopReason}. This partial run is not a completed result and will not be saved to progress.`, 3);
      const completion = $('#completion');
      completion.hidden = false;
      completion.innerHTML = '<button id="export-stopped" class="key">export partial diagnostic</button>';
      $('#export-stopped').onclick = () => download(diagnostic, `typeforge-stopped-${diagnostic?.id}.json`);
    }
    return snapshot;
  }

  function installPair(pair: string | null) {
    if (pair === suggestedPair) return;
    suggestedPair = pair;
    prompts = choosePrompts();
    engine = makeEngine();
    lastPromptKey = ''; previousPromptText = ''; previousResponse = '';
    prepare(); paint(); startTimer(); loadEvidence();
  }
  function loadJourneyWhy() {
    if (!wantsSuggested() || !coach?.focus || whyCoach === coach || whyPanel.hidden || !whyPanel.clientHeight) return;
    const reading = coach;
    whyCoach = reading;
    whyJourney = undefined;
    void readJourneys().then(journeys => {
      if (disposed || coach !== reading) return;
      whyJourney = journeys.find(j => !j.end && j.pair === reading.focus!.pair);
      showCoach(false);
    }, () => { /* Optional explanation; the coach reading and exercise are already available. */ });
  }
  function showCoach(showSlot = true) {
    if (mode !== 'practice') return;
    const pairLabel = coach?.focus ? ` · ${coach.focus.pair}` : '';
    const suffix = $('#suggested-pair');
    if (suffix.textContent !== pairLabel) suffix.textContent = pairLabel;
    const target = blockTarget();
    const hint = target ? targetHint(target) : '';
    let slot = hint;
    let reason: string;
    let labLink = '';
    if (wantsSuggested()) {
      loadJourneyWhy();
      const readiness = coach && !coachMessage ? suggestedReadiness(coach, latestNonQwerty, whyCoach === coach ? whyJourney : undefined) : null;
      reason = readiness?.why ?? coachMessage;
      slot = [readiness && hint, readiness?.slot ?? coachMessage].filter(Boolean).join('\n');
      if (readiness?.state === 'ready') labLink = ' <a href="./lab.html">See your timings in the Lab →</a>';
    } else if (target?.kind === 'pair') reason = manualReason(target.text, coach);
    else if (target?.kind === 'word') reason = `You're practising “${target.text}”. These passages contain it, underlined.`;
    else reason = textKind() ? '' : generalReason(coach);
    $('#coach-why').innerHTML = reason ? `<p>${esc(reason)}${labLink}</p>${coach?.outside ? `<p>${extrapolationNote}</p>` : ''}` : '';
    if (showSlot && slot && !finished && engine.state === 'idle' && slotLevel <= 1) warning(slot);
  }
  async function refreshSuggestion(waitForSelection = false) {
    prepAbort?.abort();
    const selecting = wantsSuggested() && !fallbackForBlock && !finished && !restarting && engine.state === 'idle';
    const controller = new AbortController();
    prepAbort = controller;
    if (selecting) {
      coachFresh = false;
      coachMessage = 'Checking your saved timings…';
      if (waitForSelection) input.disabled = true;
    }
    showCoach();
    const context = await savedCoachContext(controller.signal, mode === 'practice');
    const next = context.coach;
    if (controller.signal.aborted || disposed) return;
    $('#today-summary').toggleAttribute('data-first-visit', context.firstVisit);
    coach = next;
    latestNonQwerty = context.latestNonQwerty;
    if (selecting && engine.state === 'idle') {
      coachFresh = true;
      coachMessage = next ? '' : 'Saved timings are unavailable, so this block is General.';
      installPair(next?.focus?.pair ?? null);
      const restoreFocus = input.disabled && mayFocusInput();
      input.disabled = false;
      if (restoreFocus) input.focus();
    }
    showCoach(selecting);
  }

  function startTimer() {
    clearInterval(timer);
    const activeEngine = engine;
    timer = setInterval(() => { if (!disposed && !restarting && engine === activeEngine) paint(); }, 100);
  }
  const unsubscribe = subscribeStorageInvalidation(() => {
    if (disposed || restarting || (engine.state !== 'idle' && engine.state !== 'completed')) return;
    void refreshSuggestion();
  });

  // Completed results keep their own save and recovery state.

  function afterResultRendered() {
    const again = document.getElementById('again');
    if (again) again.onclick = () => { repeatRequested = true; void $('#restart').onclick?.(new PointerEvent('click')); };
    // The primary action takes focus only from neutral focus (the disabled input hands focus to body).
    if (mayFocusInput()) {
      const action = document.querySelector<HTMLElement>('#result-actions .key-primary');
      const focus = document.getElementById('drill-focus');
      action?.focus({ preventScroll: !!focus });
      if (focus && action && (focus.getBoundingClientRect().top < 0 || action.getBoundingClientRect().bottom > innerHeight)) {
        $('#completion .result-label').scrollIntoView({ block: 'start' });
      }
    }
  }
  function actionKeys(primary: { id: string; label: string; href?: string }, secondary: { id: string; label: string; href?: string } | null, note = '') {
    const key = (action: { id: string; label: string; href?: string }, className: string, enter: boolean) => action.href
      ? `<a class="${className}" id="${action.id}" href="${action.href}">${esc(action.label)}${enter ? ' ↵' : ''}</a>`
      : `<button class="${className}" id="${action.id}" type="button">${esc(action.label)}${enter ? ' ↵' : ''}</button>`;
    return `${key(primary, 'key key-primary', true)}${secondary ? key(secondary, 'key', false) : ''}${note ? `<span class="action-note">${esc(note)}</span>` : ''}`;
  }
  function paintResultActions(source: SessionResult) {
    const query = `duration=${durationMs / 1000}`;
    if (mode === 'assessment') {
      const retest = resolveRetest(source, source.settings, assessmentBank(source.settings.text));
      const fresh = retest.kind === 'retest';
      $('#result-actions').innerHTML = actionKeys({ id: 'practice-next', label: 'practise', href: `./index.html?mode=practice&${query}${source.eligibleForProgress && source.settings.qwerty ? `&from=${source.id}` : ''}` },
        { id: 'retest-next', label: fresh ? 'fresh retest' : 'new assessment', href: `./practice.html?${fresh ? `retest=${source.id}&` : ''}${query}${source.settings.text ? `&text=${source.settings.text}` : ''}` });
    } else {
      const target = drillTarget(source);
      const note = source.settings.text === 'custom' ? 'from your saved place' : target ? `keep practising ${target.kind === 'word' ? `“${target.word}”` : target.pair}` : 'same settings, new sentences';
      $('#result-actions').innerHTML = actionKeys({ id: 'again', label: 'again' }, null, note);
    }
  }

  // Today's bounded activity line: optional, never blocks the result or the next block.
  function refreshToday() {
    const generation = restartGeneration;
    delete $('#today-summary').dataset.firstVisit;
    void todayActivity().then(activity => {
      if (disposed || generation !== restartGeneration) return;
      $('#today-count').textContent = todayText(activity);
    }, () => { /* Unreadable history hides the line; typing is unaffected. */ });
  }

  async function finish() {
    finished = true;
    clearInterval(timer);
    before = null;
    key = null;
    input.value = engine.snapshot(performance.now()).value;
    input.disabled = true;
    $<HTMLButtonElement>('#restart').disabled = true;
    const source = engine.result(new Date().toISOString());
    if (!source) return;
    const identity = frozen ?? freezeRun();
    // The result replaces the passage in place and stays readable even if IndexedDB is unavailable.
    const completion = $('#completion');
    completion.hidden = false;
    const bookmark = source.settings.text === 'custom' && savedText;
    const submitted = bookmark ? source.sentences.filter(sentence => sentence.submitted).length : 0;
    completion.innerHTML = resultPanel(source, identity, Boolean(bookmark && repeated(submitted)));
    if (bookmark) advanceCustomText(bookmark, submitted);
    const refreshSavedContext = mountResultInsights(source, false);
    const generation = restartGeneration;
    const record = newSaveRecord(source);
    currentSave = record;
    let saving = false;
    let permanentlyRejected = false;
    const attemptSave = async () => {
      if (saving || permanentlyRejected || disposed || generation !== restartGeneration) return;
      saving = true;
      record.saving = true;
      record.state = 'pending';
      $<HTMLButtonElement>('#retry-save').disabled = true;
      let outcome: Persistence | null = null;
      try { outcome = await saveSource(source); } catch { outcome = null; }
      // Classify on the record before the stale-generation guard, so a carried entry is right at once.
      applyOutcome(record, outcome);
      const settled = record.state as SaveRecord['state']; // set by applyOutcome, not by this scope
      saving = false;
      record.saving = false;
      record.onSettled?.();
      if (disposed || generation !== restartGeneration) return;
      refreshSavedContext(settled === 'saved');
      if (settled === 'saved') {
        $('#save-state').className = 'micro save-state';
        $('#save-state').textContent = 'Saved in this browser.';
        $('#retry-save').hidden = true;
        $('#full-result').hidden = false;
        refreshToday();
      } else {
        permanentlyRejected = settled === 'rejected';
        $('#save-state').className = 'micro save-state is-failed'; // presentation only: the notice treatment
        $('#save-state').textContent = permanentlyRejected
          ? 'This result cannot be saved because it failed validation. Export it before leaving; retrying cannot repair this result.'
          : 'This result could not be saved. Export it before leaving, or retry when browser storage is available.';
        $('#retry-save').hidden = permanentlyRejected;
        $<HTMLButtonElement>('#retry-save').disabled = permanentlyRejected;
      }
    };
    paintResultActions(source);
    afterResultRendered();
    // Only while this block's result is still on screen (Again, a setting or disposal replace it).
    $('#retry-save').onclick = () => void attemptSave().then(() => {
      if (disposed || generation !== restartGeneration) return;
      if (($('#retry-save') as HTMLElement | null)?.hidden) afterResultRendered();
    });
    $('#export-current').onclick = () => { record.exported = true; download(source, `typeforge-${source.id}.json`); };
    await attemptSave();
  }

  input.addEventListener('keydown', (event) => {
    if (restarting || disposed || input.disabled) { event.preventDefault(); return; }
    const now = performance.now();
    if (!composing) engine.keydown(event, now);
    const snapshot = paint(now);
    if (ended(snapshot.state)) {
      // Keep native navigation, selection and copying available. beforeinput and
      // acceptInput guard mutations, and a stopped textarea is read-only.
      before = null; key = null;
      return;
    }
    if (event.key === 'Tab' && !allowTabExit && !composing && !event.isComposing
      && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      if (!event.repeat) {
        before = null; key = null;
        $('#restart').click();
      }
      return;
    }
    allowTabExit = event.key === 'Escape';
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      before = null;
      key = null;
      warning('Enter does not advance. Use Space after the last word; Backspace corrects this passage.');
      paint(now);
    } else {
      key = !composing && !event.isComposing && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey
        ? { key: event.key, time: now, repeat: event.repeat, start: input.selectionStart ?? 0, end: input.selectionEnd ?? 0 } : null;
    }
  });
  input.addEventListener('beforeinput', (event) => {
    if (restarting || disposed) { event.preventDefault(); return; }
    const snapshot = paint();
    if (ended(snapshot.state)) { event.preventDefault(); return; }
    if (event.inputType === 'insertLineBreak' || event.inputType === 'insertParagraph') { event.preventDefault(); before = null; key = null; return; }
    if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') undoUsed = true;
    before = { value: snapshot.value, start: input.selectionStart ?? 0, end: input.selectionEnd ?? 0, type: event.inputType, data: event.data };
  });
  const acceptInput = (event: Event) => {
    if (restarting || disposed) { input.value = ''; return; }
    const inputEvent = event as InputEvent;
    const now = performance.now();
    const snapshot = engine.tick(now);
    if (ended(snapshot.state)) {
      input.value = snapshot.value;
      paint(now);
      return;
    }
    if (snapshot.state === 'idle' && suggestedPair && !coachFresh) {
      // The key belonged to the old passage. Start General only on its own first key.
      prepAbort?.abort();
      fallbackForBlock = true;
      coach = null;
      coachMessage = 'Saved timings changed, so this block is General.';
      before = null; key = null; input.value = '';
      installPair(null);
      showCoach();
      return;
    }
    const previous = before ?? { value: snapshot.value, start: key?.start ?? 0, end: key?.end ?? 0, type: inputEvent.inputType || (key ? 'insertText' : ''), data: inputEvent.data ?? key?.key ?? null };
    const edit = reconstructEdit(previous, input.value);
    const matchedKey = key && edit.text === key.key && edit.text.length === 1;
    const starting = snapshot.state === 'idle';
    engine.edit({ ...edit, tracked: edit.tracked && (!edit.text || Boolean(matchedKey)), pressTime: matchedKey ? key!.time : undefined, repeat: matchedKey ? key!.repeat : false, composing: composing || inputEvent.isComposing }, now);
    // The run's identity freezes at its first accepted insertion.
    if (starting && engine.state !== 'idle' && !frozen) freezeRun();
    const accepted = engine.snapshot(now);
    const acceptedValue = accepted.value;
    if (accepted.sentenceIndex !== snapshot.sentenceIndex) {
      const submitted = engine.submittedSummaries.at(-1);
      previousPromptText = submitted?.promptText ?? snapshot.prompt.text;
      previousResponse = submitted?.response ?? snapshot.value;
      if (mode === 'assessment' && !textKind() && submitted?.eligible) runHistory = appendHistory(runHistory, submitted);
      prepare(now);
    }
    if (input.value !== acceptedValue) input.value = acceptedValue;
    before = null;
    key = null;
    paint(now);
  };
  input.addEventListener('input', acceptInput);
  input.addEventListener('keyup', () => { key = null; paint(); });
  input.addEventListener('select', () => { if (!disposed && !restarting) paint(); });
  input.addEventListener('click', () => { if (!disposed && !restarting) paint(); });
  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => {
    // Some browsers expose the committed value only at compositionend. Reconcile
    // once as a composing edit, never as a passage delimiter or timing evidence.
    if (!disposed && !restarting && input.value !== engine.snapshot(performance.now()).value) acceptInput(new Event('input'));
    composing = false; key = null; before = null;
  });
  for (const type of ['paste', 'drop']) input.addEventListener(type, (event) => { event.preventDefault(); warning('Please type the sentence. Pasted or dropped text does not count.'); });
  const interrupt = () => {
    allowTabExit = false;
    if (!finished && !restarting && !disposed) { engine.interrupt(performance.now()); key = null; before = null; paint(); }
  };
  input.addEventListener('blur', interrupt);
  window.addEventListener('blur', interrupt);
  document.addEventListener('visibilitychange', () => { if (document.hidden) interrupt(); });
  window.addEventListener('pagehide', () => { disposed = true; restartGeneration++; clearInterval(timer); prepAbort?.abort(); whySize.disconnect(); unsubscribe(); if (!finished) engine.abort(performance.now()); });
  window.addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
  input.addEventListener('focus', () => {
    stage.dataset.focus = 'in';
    if (why.open) why.api.close();
  });
  input.addEventListener('blur', () => { stage.dataset.focus = 'out'; });
  // Focus recovery is contextual: a real button, a click on blank stage space, and Enter only
  // from neutral focus. There is no global printable-key capture.
  $('#continue-typing').onclick = () => { if (!finished && !restarting && !input.disabled) input.focus(); };
  stage.addEventListener('click', (event) => {
    if ((event.target as HTMLElement).closest('button, a, input, textarea, ui-collapsible, .completion')) return;
    if (!finished && !restarting && !disposed && !input.disabled) input.focus();
  });
  document.addEventListener('keydown', (event) => {
    if ((event.key !== 'Enter' && event.key !== 'Tab') || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const active = document.activeElement;
    if (active && active !== document.body && active !== stage) return;
    if (disposed || finished) return;
    if (event.key === 'Tab') {
      // A second Tab during a restart or Suggested read must leave focus available to the passage.
      if (active && input.disabled && !composing && !event.defaultPrevented) event.preventDefault();
      return;
    }
    if (restarting || input.disabled) return;
    event.preventDefault();
    input.focus();
  });

  // Settings rail: SDK controls with one app-owned state. Values are validated here and a change
  // during a running block is refused (not disabled), so focus and layout never move.
  let settingsPending = false;
  const sourceName = (source: unknown) => source === 'agent' ? 'Agent' : source === 'keyboard' ? 'Keyboard' : source === 'programmatic' ? 'Programmatic' : 'Pointer';
  const settingsStatus = (message: string) => { $('#settings-status').textContent = message; };
  function guard(setting: string, valid: (value: unknown) => boolean) {
    return (event: Event) => {
      const {value, source} = (event as UiChangeEvent<unknown>).detail;
      const refused = disposed ? 'the page is closing.' : engine.state === 'running' && !restarting ? 'a block is running. Finish it or restart first.'
        : !valid(value) ? 'that value is not available.' : '';
      if (refused) {
        event.preventDefault();
        settingsStatus(`${sourceName(source)} change to ${setting} refused: ${refused}`);
        return;
      }
      settingsStatus(`${sourceName(source)} set ${setting} to ${String(value)}.`);
      queueMicrotask(changeSettings);
    };
  }
  // The pair list is the rarest control: its module loads on demand, never on first paint.
  let pairModule: Promise<void> | null = null;
  const pairReady = () => Boolean(customElements.get('ui-select'));
  const pairValue = () => manualPair ? (pairReady() ? String(manualPair.value ?? '') : manualPair.getAttribute('default-value') ?? '') : '';
  function loadPairs() {
    if (!manualPair) return Promise.resolve();
    return pairModule ??= (async () => {
      $('.pair-list').innerHTML = manualPairs.map(pair => `<ui-select-item value="${pair}">${pair}</ui-select-item>`).join('');
      await import('@ui-sdk/web/select');
      manualPair.addEventListener('valuechange', guard('pair', value => typeof value === 'string' && manualPairs.includes(value) && practiceKind?.value === 'manual'));
    })();
  }
  function showPair(visible: boolean, pair?: string) {
    if (!manualPair) return;
    manualPair.hidden = !visible;
    if (pair) {
      if (pairReady()) manualPair.value = pair; // Owner-to-view sync: emits no change event.
      else { manualPair.setAttribute('default-value', pair); manualPair.querySelector('ui-select-value')!.textContent = pair; }
    }
    if (visible) void loadPairs();
  }
  if (manualPair) {
    // A click that lands before the module upgrades the Select still opens the list.
    manualPair.addEventListener('click', () => {
      if (pairReady()) return;
      void loadPairs().then(() => { if (!disposed) manualPair.open = true; });
    });
    if (!manualPair.hidden) void loadPairs();
  }
  duration.addEventListener('valuechange', guard('duration', value => SUPPORTED_DURATIONS.some(supported => String(supported / 1000) === value)));
  practiceKind?.addEventListener('valuechange', guard('practice', value => value === 'general' || value === 'manual' || value === 'recommended' || (value === 'word' && !!initialWord)));
  const updateTextControls = mountRealTextControls(mode === 'assessment', readCustomText, custom => {
    useCustom = custom;
    changeSettings();
  });
  $('#real-text').onclick = () => {
    if (!textAvailable() || engine.state === 'running' || restarting || disposed) return;
    realText = !realText;
    changeSettings();
  };
  const changeSettings = () => {
    if (disposed || engine.state === 'running') return;
    if (restarting) { settingsPending = true; return; }
    savedText = realText && useCustom ? readCustomText() : null;
    durationMs = parseDuration(String(duration.value)).durationMs;
    if (sourceAssessmentId && origin && origin.settings.durationMs !== durationMs) {
      sourceAssessmentId = undefined; excluded = []; lineageMessage = 'The duration differs from the original assessment.';
    }
    const url = new URL(location.href);
    if (url.searchParams.has('text') || url.searchParams.has('retest')) {
      url.searchParams.set('text', realText ? useCustom ? 'custom' : 'real' : 'standard');
    }
    url.searchParams.set('duration', String(durationMs / 1000));
    url.searchParams.delete('qwerty');
    params.set('duration', String(durationMs / 1000));
    const kind = (practiceKind?.value ?? 'general') as PracticeKind;
    if (practiceKind && manualPair) {
      params.set('practice', kind);
      url.searchParams.set('practice', kind);
      if (kind === 'manual') { const pair = pairValue(); params.set('pair', pair); url.searchParams.set('pair', pair); }
      else { params.delete('pair'); url.searchParams.delete('pair'); }
      if (kind === 'word' && initialWord) { params.set('word', initialWord); url.searchParams.set('word', initialWord); }
      else { params.delete('word'); url.searchParams.delete('word'); }
    }
    // A deliberate choice is remembered locally; `/` keeps its clean URL.
    // A word target belongs to its exercise link. Keep the user's usual practice choice on returning home.
    const choice = kind === 'word' ? loadPreferences().practice : { ...(practiceKind ? {kind} : {}), ...(kind === 'manual' && manualPair ? {pair: pairValue()} : {}) };
    savePreferences(mode, {...choice, durationSeconds: durationMs / 1000, realText, customText: useCustom});
    if (!options.home) window.history.replaceState(null, '', url);
    repeatRequested = finished;
    void $('#restart').onclick?.call(stage, new PointerEvent('click'));
  };
  $('#restart').onclick = async () => {
    if (restarting || disposed || (finished && !repeatRequested && paint().state !== 'stopped')) return;
    repeatRequested = false;
    carryUnsaved(); // Again or a result-state setting: continue now, keep any unsaved result listed
    restarting = true;
    const generation = ++restartGeneration;
    coachFresh = false;
    clearInterval(timer);
    engine.abort(performance.now());
    prepAbort?.abort(); prepAbort = null;
    input.disabled = true;
    $<HTMLButtonElement>('#restart').disabled = true;
    before = null; key = null; composing = false;
    allowTabExit = false;
    frozen = null; coach = null; suggestedPair = null; coachMessage = ''; fallbackForBlock = false;
    // An unfinished block reuses its own starting bookmark, even if another tab has moved on.
    if (finished && realText && useCustom) savedText = readCustomText();
    practiceChoice = parsePracticeChoice(mode === 'practice' ? params.get('practice') : null, params.get('pair'), manualPairs, params.get('word'));
    if (originId) {
      let refreshedOrigin: SessionResult | null = null;
      try { refreshedOrigin = await getResult(originId) ?? null; }
      catch { /* Unreadable origin is unavailable evidence, not a replacement origin. */ }
      if (disposed || generation !== restartGeneration) return;
      origin = refreshedOrigin;
      if (params.has('retest')) {
        const resolved = resolveRetest(origin, settings(durationMs, textKind()), assessmentBank(textKind()));
        sourceAssessmentId = resolved.kind === 'retest' ? resolved.sourceAssessmentId : undefined;
        excluded = resolved.kind === 'retest' ? resolved.excludedPromptIds : [];
        lineageMessage = resolved.kind === 'retest' ? '' : `New assessment: ${resolved.reason}`;
        $('#exercise-intro').textContent = `English · lowercase · ${resolved.kind === 'retest' ? 'fresh assessment passages' : 'short sentences'}`;
      } else if (mode === 'practice') {
        sourceAssessmentId = origin?.mode === 'assessment' && origin.eligibleForProgress && compatible(origin, settings(durationMs, textKind())) ? origin.id : undefined;
        lineageMessage = sourceAssessmentId ? '' : 'Practice origin is unavailable or incompatible; a later assessment will start fresh.';
      }
    }
    if (practiceKind && manualPair) {
      practiceKind.value = practiceChoice.kind;
      showPair(practiceChoice.kind === 'manual', practiceChoice.pair);
    }
    if (historyKey !== durationMs) { history = []; historyKey = durationMs; }
    else if (engine.keyboardLayout === 'qwerty' && runHistory.length) history = [...history, ...runHistory].slice(-10);
    runHistory = [];
    prompts = choosePrompts();
    engine = makeEngine();
    input.value = '';
    previousPromptText = '';
    previousResponse = '';
    undoUsed = false;
    input.readOnly = false;
    finished = false;
    $('#completion').hidden = true;
    $('#completion').innerHTML = '';
    $('#today-count').textContent = '';
    lastPromptKey = '';
    lastState = '';
    clearSlot();
    prepare();
    restarting = false;
    paint();
    input.disabled = false;
    $<HTMLButtonElement>('#restart').disabled = false;
    startTimer();
    if (mayFocusInput()) input.focus();
    void refreshSuggestion(true);
    loadEvidence();
    if (settingsPending) { settingsPending = false; queueMicrotask(changeSettings); }
  };
  // Saved timing history arrives after the stage is ready. It may refine predictions, never the
  // prompts or predictions the person has already seen; a failure leaves practice untouched.
  function loadEvidence() {
    if (textKind()) return;
    const evidenceGeneration = restartGeneration;
    const evidenceEngine = engine;
    void calibration(settings(durationMs)).then(loaded => {
      if (disposed || restarting || evidenceGeneration !== restartGeneration || engine !== evidenceEngine) return;
      storageNotice(loaded.diagnostics);
      history = loaded.sentences;
      prepare();
    }).catch(() => {
      // Optional evidence only: General practice is unaffected; a quiet note in Why?, never a banner.
      if (disposed || restarting || evidenceGeneration !== restartGeneration || engine !== evidenceEngine) return;
      $('#prediction-state').textContent = engine.keyboardLayout === 'unsupported' ? keyboardTimingLine : 'Saved timing history could not be read; predictions are unavailable and practice is unaffected.';
    });
  }
  prepare();
  startTimer();
  paint();
  // Intentional entry: autofocus only if nobody moved focus while the stage was being prepared.
  if (!preparationFocusMoved && mayFocusInput()) input.focus();
  // General is ready immediately. Suggested waits for its initial choice.
  loadEvidence();
  void refreshSuggestion(true);
  if (parsedDuration.reason) warning(parsedDuration.reason);
  else if (mode === 'practice' && params.get('practice') === 'word' && practiceChoice.reason) warning(practiceChoice.reason);
}

function integrityCopy(flags: readonly string[], undoUsed: boolean) {
  // Newest flag wins (engine flags keep insertion order). Copy states today's behaviour exactly.
  const newest = flags.at(-1);
  if (newest === 'invalid-input' && undoUsed) return 'Undo isn’t scored: this run will be saved without accuracy and excluded from progress. Restart to keep scoring.';
  if (newest === 'invalid-input') return 'Unsupported edit: this run will be saved without accuracy and excluded from progress. Restart to keep scoring.';
  return 'Focus left the typing field: this run is flagged and excluded from headline progress. The timer kept running.';
}

const flaggedLine = 'Flagged: this run was interrupted or used unsupported input. It is saved with a label and excluded from headline progress.';
// The result replaces the passage in place: the frozen run label, figures, up to three findings and the actions.
// Inspecting opens the same ledger the saved result uses: keys, words, pairs, timing and the run's counts.
function resultSections(source: SavedSource, level: 2 | 3) {
  const h = `h${level}`;
  const submitted = source.sentences.filter(sentence => sentence.submitted).length;
  const timed = source.sentences.filter(sentence => sentence.submitted && sentence.eligible).length;
  const stats = `${source.metrics.correctCharacters} correct characters · ${source.metrics.deletedCharacters} deleted · ${submitted} ${submitted === 1 ? 'passage' : 'passages'} submitted, ${timed} timed`;
  return `<section id="result-keys" class="insight" aria-labelledby="letters-title"><${h} id="letters-title" class="insight-label">Keys</${h}><div class="insight-body" id="letter-inspector"></div></section>
    <div id="result-patterns"></div><div id="result-pairs"></div>
    <section class="insight" aria-labelledby="run-title"><${h} id="run-title" class="insight-label">Run</${h}><div class="insight-body" id="run-body"><p class="run-stats">${stats}</p>
      <details class="method"><summary>How these are counted</summary><p class="insight-note">${keysMethod} Accuracy includes mistakes you corrected; deleted characters are counted separately. A passage is timed only when it is submitted with no mistakes or edits.</p></details></div></section>`;
}

function mountResultInsights(source: SavedSource, saved = true, level: 2 | 3 = 3) {
  const target = drillTarget(source);
  if (target) mountDrillFocus($('#drill-focus'), source, target, level);
  else if (journeyBlock(source).sentences.length) {
    const findings = $('#key-observation');
    void readJourneys(source).then(journeys => {
      const completed = journeys.filter(j => j.end?.id === source.id);
      if (completed.length && findings.isConnected) {
        const line = document.createElement('div');
        line.className = 'graduation-line';
        for (const j of completed) {
          const text = document.createElement('p');
          text.textContent = graduationLine(j);
          line.append(text);
        }
        findings.before(line);
      }
    }, () => { /* A graduation needs its saved evidence. */ });
  }
  const keys = summarizeResultKeys(source);
  const patterns = mountPatternResult($('#result-patterns'), source, { practiceHref, level });
  mountResultKeys($('#letter-inspector'), source, { confusions: patterns.trackedPassages ? patterns.confusions : [] });
  renderFindings($('#key-observation'), keys, runFindings(keys, patterns, practiceHref, 3, target));
  return mountResultPairInsights($('#result-pairs'), source, saved, level);
}

const focusHost = '<section class="drill-focus" id="drill-focus" aria-labelledby="focus-glyph"></section>';
const figuresHtml = (source: SavedSource) => `${drillTarget(source) ? focusHost : ''}<dl class="result-figures"><div><dt>wpm</dt><dd>${format(source.metrics.wpm)}</dd></div><div><dt>accuracy</dt><dd>${accuracy(source.metrics.accuracy)}</dd></div></dl>`;

function resultPanel(source: SessionResult, identity: { label: string }, repeated = false) {
  const flagged = !source.eligibleForProgress;
  const label = completedLabel(source, identity.label, repeated);
  const timedFlag = flagged ? `<p class="result-flag">${source.metrics.accuracy === null ? 'Excluded from progress: Undo or an unsupported edit was used, so accuracy is unavailable.' : flaggedLine}</p>` : '';
  const body = `${figuresHtml(source)}<div class="findings" id="key-observation"></div>${source.settings.qwerty ? '' : `<p class="result-flag">${keyboardResultLine}</p>`}${timedFlag}`;
  return `<h2 class="micro result-label">${esc(label)}</h2>
    ${body}
    <div class="result-actions" id="result-actions"></div>
    <div class="save-row"><p id="save-state" class="micro save-state" role="status">Saving to this browser…</p><button id="retry-save" class="key key-small" type="button" hidden>retry saving</button><button id="export-current" class="key key-small" type="button">export</button></div>
    <ui-collapsible class="result-details"><ui-collapsible-trigger><button type="button" class="text-button">Inspect keys and words</button></ui-collapsible-trigger><ui-collapsible-panel keep-mounted hidden>
      ${resultSections(source, 3)}
      <a id="full-result" class="go" href="./results.html?id=${encodeURIComponent(source.id)}" hidden>full result, pace and export →</a></ui-collapsible-panel></ui-collapsible>`;
}

type Activity = { practice: number; practiceMs: number; flagged: number; flaggedMs: number; assessments: number; complete: boolean };
// Bounded: today's line reads at most five newest-first pages and says when it stopped early.
async function todayActivity(): Promise<Activity> {
  const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
  const activity: Activity = {practice: 0, practiceMs: 0, flagged: 0, flaggedMs: 0, assessments: 0, complete: true};
  let cursor: {completedAt: string; id: string} | null = null;
  for (let page = 0; page < 5; page++) {
    const batch = await listResultsPage(cursor, 100);
    for (const result of batch) {
      if (new Date(result.completedAt) < midnight) return activity;
      countActivity(activity, result);
    }
    if (batch.length < 100) return activity;
    const last = batch.at(-1)!; cursor = {completedAt: last.completedAt, id: last.id};
  }
  activity.complete = false;
  return activity;
}
function countActivity(activity: Activity, result: SessionResult) {
  if (result.mode === 'assessment') { activity.assessments++; return; }
  if (result.eligibleForProgress) { activity.practice++; activity.practiceMs += result.metrics.elapsedMs; }
  else { activity.flagged++; activity.flaggedMs += result.metrics.elapsedMs; }
}
function sessionTime(ms: number) {
  const seconds = Math.round(ms / 1000);
  return seconds >= 60 ? `${Math.floor(seconds / 60)} min${seconds % 60 ? ` ${seconds % 60} s` : ''}` : `${seconds} s`;
}
function todayText(activity: Activity) {
  const parts = [activity.practice ? `${activity.practice} practice block${activity.practice === 1 ? '' : 's'} · ${sessionTime(activity.practiceMs)} recorded` : 'no practice blocks yet'];
  if (activity.flagged) parts.push(`${activity.flagged} flagged (${sessionTime(activity.flaggedMs)}, excluded)`);
  if (activity.assessments) parts.push(`${activity.assessments} assessment${activity.assessments === 1 ? '' : 's'}`);
  return `Today: ${parts.join(' · ')}${activity.complete ? '' : ' · partial (500 newest checked)'}`;
}
// Observed practice activity by local calendar day. Flagged blocks are a separately labelled
// subtotal; assessments are counted, never pooled with practice.
function renderActivity(history: readonly SessionResult[]) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'this device’s time zone';
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const weekStart = new Date(today); weekStart.setDate(weekStart.getDate() - 6);
  const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
  const day: Activity = {practice: 0, practiceMs: 0, flagged: 0, flaggedMs: 0, assessments: 0, complete: true};
  const week: Activity = {...day};
  const days = new Set<string>();
  for (const result of history) {
    const completed = new Date(result.completedAt);
    if (completed >= tomorrow) continue;
    if (completed >= weekStart) { countActivity(week, result); if (result.mode === 'practice' && result.eligibleForProgress) days.add(completed.toDateString()); }
    if (completed >= today) countActivity(day, result);
  }
  const blocks = (n: number) => `${n} block${n === 1 ? '' : 's'}`;
  $('#activity-line').textContent = `Today: ${blocks(day.practice)}, ${sessionTime(day.practiceMs)} · last 7 days: ${blocks(week.practice)} on ${days.size} day${days.size === 1 ? '' : 's'}.`;
  return `Local days in ${zone}. Activity counts recorded practice time and excludes flagged practice blocks (${week.flagged} in the last 7 days).`;
}

function download(value: unknown, name: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const shortDate = (value: string) => new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
// The saved run's own name: mode first, then the stored practice metadata. Never inferred from the text.
function runTitle(result: SessionResult) {
  if (result.settings.text) return `${result.mode === 'assessment' ? 'Assessment' : 'General practice'} · ${result.settings.text === 'custom' ? 'your text' : 'real text'}`;
  if (result.mode === 'assessment') return 'Assessment';
  if (result.wordDrill) return wordDrillLabel(result.wordDrill);
  if (result.manualDrill) return `Pair practice · ${result.manualDrill.pair}`;
  if (result.practiceFocus?.source === 'model') return `Suggested practice · ${result.practiceFocus.pair}`;
  return result.practiceFocus ? 'Recommended practice' : 'General practice';
}

async function results() {
  const id = params.get('id');
  if (!id) {
    shell(`<section class="panel empty"><p class="eyebrow">A fresh start</p><h1>Your next result starts here.</h1><p class="lead">Take an assessment, or choose a saved result from your history.</p><div class="actions" style="justify-content:center"><a class="button" href="./practice.html">Start an assessment</a><a class="button secondary" href="./progress.html">View history</a></div></section>`);
    return;
  }
  const saved = await getSavedSource(id);
  if (!saved) throw new Error('This result is not saved in this browser. It may have been deleted or created on another device.');
  if (isFiniteSource(saved)) { finiteResultPage(saved); return; }
  const result = saved;
  const originId = result.mode === 'assessment' ? result.id : result.sourceAssessmentId;
  let origin: SessionResult | null = result.mode === 'assessment' ? result : null;
  if (result.mode === 'practice' && originId) {
    try { origin = await getResult(originId) ?? null; }
    catch { /* Optional origin cannot prevent exporting the valid current result. */ }
  }
  const retest = resolveRetest(origin ?? null, settings(result.settings.durationMs, result.settings.text), assessmentBank(result.settings.text));
  const seconds = result.settings.durationMs / 1000;
  const textQuery = result.settings.text ? `&text=${result.settings.text}` : '';
  const replayChoice = result.wordDrill ? `word&word=${encodeURIComponent(result.wordDrill.word)}` :
    result.manualDrill ? `manual&pair=${encodeURIComponent(result.manualDrill.pair)}` :
    result.practiceFocus?.source === 'model' ? 'recommended' : 'general';
  // Findings first, then the actions, then the same ledger as the in-place result, its pace and the model check.
  const target = drillTarget(result);
  shell(`<div class="page-heading${target ? ' saved-drill-heading' : ''}"><div><p class="eyebrow" id="result-date"></p><h1>${esc(target ? completedLabel(result, runTitle(result)) : runTitle(result))}</h1></div></div>
    ${result.eligibleForProgress ? '' : '<p class="notice">This run includes interrupted or unsupported input. It is saved here and excluded from headline progress.</p>'}
    ${result.settings.qwerty ? '' : `<p class="notice">${keyboardResultLine}</p>`}
    <div class="result-page-figures">${figuresHtml(result)}<div class="findings" id="key-observation"></div></div>
    <p id="origin-comparison" class="small"></p>
    <div class="actions result-page-actions"><a class="button" id="next-action" href="./practice.html?mode=practice&practice=${replayChoice}&duration=${seconds}${textQuery}${originId ? `&from=${encodeURIComponent(originId)}` : ''}">Keep practising</a><a class="button secondary" id="retest" href="./practice.html">Take an assessment</a>
      <span class="actions-end"><button class="key key-small" id="export-result" type="button">export</button><button class="key key-small danger" id="delete-result" type="button">delete</button></span></div>
    <p id="retest-note" class="small"></p>
    <p id="result-status" class="status" role="status"></p>
    ${resultSections(result, 2)}
    <section class="insight" aria-labelledby="pace-title"><h2 id="pace-title" class="insight-label">Pace</h2><div class="insight-body"><div id="pace-chart" class="trend"></div><p id="pace-summary" class="insight-note"></p></div></section>
    <section class="insight evidence" aria-labelledby="model-title"><h2 id="model-title" class="insight-label">Model check</h2><div class="insight-body">
      ${result.settings.text ? "<p class='insight-note'>Predictions aren't made for real text.</p>" : `<p class="insight-note">The Ridge model and its historical baseline predict each sentence before you type it. This compares them with the matching eligible timings.</p>
      <details><summary>Predictions against this run</summary><ul id="prediction-comparison" class="list"></ul><p class="insight-note">These are geometric mean intervals, not per-keystroke error or proof of learning. <a class="go" href="./lab.html">Inspect the held-out benchmark →</a></p></details>`}</div></section>`);
  $('#result-date').textContent = `${date(result.completedAt)}${target ? '' : ` · ${seconds} s`} · ${result.settings.inputMode === 'flow-v1' ? 'Space flow' : 'Legacy Enter'} · saved in this browser`;
  storageNotice(getStorageDiagnostics());
  const next = $<HTMLAnchorElement>('#next-action');
  const retestLink = $<HTMLAnchorElement>('#retest');
  retestLink.href = retest.kind === 'retest' ? `./practice.html?retest=${encodeURIComponent(retest.sourceAssessmentId)}&duration=${seconds}` : `./practice.html?duration=${seconds}`;
  if (result.mode === 'assessment' && textQuery) retestLink.href += textQuery;
  if (result.mode === 'assessment') {
    // Suggested explains its own focus on the practice page from saved typing; this page never re-selects one.
    next.textContent = 'Start practice';
    next.href = `./index.html?mode=practice&from=${encodeURIComponent(result.id)}&duration=${seconds}`;
    retestLink.textContent = retest.kind === 'retest' ? 'Retest with fresh passages' : 'New assessment';
  } else {
    retestLink.textContent = retest.kind === 'retest' ? 'Take a fresh retest' : 'Take an assessment';
    // Only practice that came from an assessment expects a fresh retest, so only it explains a missing one.
    if (originId && retest.kind !== 'retest') $('#retest-note').textContent = `Fresh retest unavailable: ${retest.reason}`;
  }
  if (result.mode === 'assessment' && result.sourceAssessmentId) {
    let comparisonOrigin: SessionResult | null = null;
    try { comparisonOrigin = await getResult(result.sourceAssessmentId) ?? null; }
    catch { /* Corrupt or unreadable lineage is unavailable comparison evidence. */ }
    const compatible = resolveRetest(comparisonOrigin ?? null, result.settings, assessmentBank(result.settings.text));
    $('#origin-comparison').textContent = compatible.kind === 'retest' && result.eligibleForProgress && comparisonOrigin ? `Compared with your originating assessment (${date(comparisonOrigin.completedAt)}): ${format(result.metrics.wpm - comparisonOrigin.metrics.wpm)} WPM change; ${accuracy(result.metrics.accuracy)} vs ${accuracy(comparisonOrigin.metrics.accuracy)} accuracy. Passage variation matters; this does not establish a practice effect.` : 'Origin comparison unavailable: the original assessment is missing, incompatible or this retest is flagged.';
  }
  if (!result.settings.text) renderPredictionComparison(result);
  renderResultDetails(result);
  $('#export-result').onclick = () => download(result, `typeforge-${result.id}.json`);
  $('#delete-result').onclick = async () => {
    if (!window.confirm('Delete this saved result from this browser? Export it first if you want a copy.')) return;
    try { await deleteResult(result.id); location.assign('./progress.html'); }
    catch { $('#result-status').textContent = 'Deletion failed. Your saved result has not been removed; try again.'; }
  };
}

// A saved early-ended Suggested block: readable and exportable as itself, never cast to a timed result.
function finiteResultPage(result: FinitePracticeResult) {
  const flagged = result.qualityFlags.length > 0;
  shell(`<div class="page-heading saved-drill-heading"><div><p class="eyebrow" id="result-date"></p><h1 id="finite-title"></h1></div></div>
    ${flagged ? `<p class="notice">${flaggedLine}</p>${focusHost}` : `<div class="result-page-figures">${figuresHtml(result)}<div class="findings" id="key-observation"></div></div><p class="small" id="finite-figures"></p>`}
    <div class="actions result-page-actions"><a class="button" href="./index.html?mode=practice&practice=recommended&duration=30">Suggested again</a><a class="button secondary" href="./index.html?mode=practice&practice=general">General practice</a>
      <span class="actions-end"><button class="key key-small" id="export-result" type="button">export</button><button class="key key-small danger" id="delete-result" type="button">delete</button></span></div>
    <p id="result-status" class="status" role="status"></p>
    <section class="insight" aria-labelledby="block-title"><h2 id="block-title" class="insight-label">Block</h2><div class="insight-body"><p class="insight-note" id="finite-explanation"></p><ul class="list" id="result-detail"></ul></div></section>
    ${flagged ? '<div class="findings" id="key-observation" hidden></div>' : ''}${resultSections(result, 2)}`);
  $('#finite-title').textContent = `Suggested practice · ${result.plan.pair}`;
  mountResultInsights(result, true, 2);
  $('#result-date').textContent = `${date(result.completedAt)} · saved in this browser · ended early`;
  if (!flagged) $('#finite-figures').textContent = `Figures cover the ${format(result.metrics.elapsedMs / 1000)} seconds typed.`;
  $('#finite-explanation').textContent = 'This earlier version ended the block when you finished its fixed set of sentences.';
  addListRow($('#result-detail'), 'Pair', result.plan.pair, true);
  addListRow($('#result-detail'), 'Sentences', `${result.sentences.filter(sentence => sentence.submitted).length} of ${result.plan.sentenceCount} submitted`);
  addListRow($('#result-detail'), 'Time typed', `${format(result.metrics.elapsedMs / 1000)} s of 30`);
  storageNotice(getStorageDiagnostics());
  $('#export-result').onclick = () => download(result, `typeforge-${result.id}.json`);
  $('#delete-result').onclick = async () => {
    if (!window.confirm('Delete this saved result from this browser? Export it first if you want a copy.')) return;
    try { await deleteResult(result.id); location.assign('./progress.html'); }
    catch { $('#result-status').textContent = 'Deletion failed. Your saved result has not been removed; try again.'; }
  };
}

function renderPredictionComparison(result: SessionResult) {
  const groups = new Map<string, {label: string; count: number; observed: number; baseline: number; candidate: number | null}>();
  let unavailable = 0;
  for (const sentence of result.sentences) {
    const prediction = sentence.prediction;
    if (!prediction) { unavailable++; continue; }
    const identity = `${prediction.baseline.kind}/${prediction.baseline.version}/${prediction.candidate?.modelVersion ?? 'none'}`;
    const group = groups.get(identity) ?? {label: `${prediction.baseline.kind} ${prediction.baseline.version} · ${prediction.candidate ? `experimental ${prediction.candidate.modelVersion}` : 'candidate unavailable'}`, count: 0, observed: 0, baseline: 0, candidate: prediction.candidate ? 0 : null};
    for (const pair of Object.values(prediction.pairs)) {
      group.count += pair.count; group.observed += pair.observedLogSum; group.baseline += pair.baselinePredictedLogSum;
      if (group.candidate !== null) group.candidate += pair.candidatePredictedLogSum!;
    }
    groups.set(identity, group);
  }
  const interval = (sum: number, count: number) => {
    const milliseconds = Math.exp(sum / count);
    return Number.isFinite(sum) && Number.isFinite(count) && count > 0 && Number.isFinite(milliseconds) && milliseconds > 0
      ? `${milliseconds < 0.1 ? milliseconds.toExponential(2) : format(milliseconds)} ms` : 'unavailable (unrepresentable timing evidence)';
  };
  for (const group of groups.values()) addListRow($('#prediction-comparison'), group.label,
    `${group.count} matched observations · observed ${interval(group.observed, group.count)} · baseline ${interval(group.baseline, group.count)}${group.candidate === null ? '' : ` · candidate ${interval(group.candidate, group.count)}`}`);
  addListRow($('#prediction-comparison'), 'Sentences without saved comparisons', String(unavailable));
  if (!groups.size) addListRow($('#prediction-comparison'), 'Not recorded', result.settings.qwerty
    ? 'No eligible frozen prediction observations. Legacy predictions are never reconstructed.' : keyboardTimingLine);
}

function addListRow(list: HTMLElement, label: string, value: string, code = false) {
  const row = document.createElement('li');
  const key = document.createElement(code ? 'code' : 'span');
  key.textContent = label;
  const detail = document.createElement('span');
  detail.textContent = value;
  row.append(key, detail);
  list.append(row);
}

function renderResultDetails(result: SessionResult) {
  // These summaries use the exact saved engine output, never sample statistics.
  mountResultInsights(result, true, 2);
  const detail = document.createElement('ul');
  detail.className = 'list';
  detail.id = 'result-detail';
  if (result.wordDrill) {
    const {word, passageCount} = result.wordDrill;
    addListRow(detail, 'Word practice', passageCount === 1 ? `“${word}” · one repeated passage` : `“${word}” · ${passageCount} matching passages selected`);
  }
  if (result.manualDrill) addListRow(detail, 'Manual pair', `${result.manualDrill.pair} · selected pair workout`);
  const focus = result.practiceFocus;
  if (focus) addListRow(detail, 'Practice focus', focus.source === 'model' ? `${focus.pair} · Suggested practice` :
    `${focus.pair} · ${focus.evidenceCount} observations · baseline ${focus.baselineVersion}`);
  addListRow(detail, 'Inserted characters', String(result.metrics.attemptedCharacters));
  addListRow(detail, 'Correct attempts', String(result.metrics.correctAttempts));
  const method = $('#run-body .method');
  method.before(detail);
  const scoring = document.createElement('p');
  scoring.className = 'insight-note';
  scoring.textContent = `WPM is the number of matching characters at their prompt positions, multiplied by 12000 and divided by the selected duration in milliseconds (${result.settings.durationMs} ms). It includes submitted sentences and your final partial response. ${result.settings.inputMode === 'flow-v1' ? 'Flow uses Space to advance; the terminal separator does not count.' : 'This legacy run used Enter to submit; it is not compared with flow runs.'} Accuracy is correct inserted characters divided by all inserted characters. A timing sample requires a complete, correct first pass, with an interval no longer than five seconds.`;
  method.append(scoring);
  const samples = result.chartSamples;
  if (samples.length) {
    drawLineChart($('#pace-chart'), samples.map(sample => ({ x: sample.elapsedMs / 1000, y: sample.wpm })), {
      label: `Cumulative speed through this ${result.settings.durationMs / 1000} second session; the summary follows.`,
      unit: 'wpm', xLabels: [`${format(samples[0]!.elapsedMs / 1000)} s`, `${format(samples.at(-1)!.elapsedMs / 1000)} s`],
    });
  }
  $('#pace-summary').textContent = `Cumulative speed through the run, finishing at ${format(result.metrics.wpm)} WPM. ${samples.length} recorded time point${samples.length === 1 ? '' : 's'}; gaps are not estimated.`;
}

// General practice speed at one block length: observed sessions only, no fitted line or improvement claim.
function median(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}
const isGeneralPractice = (result: SessionResult, text?: 'real') => result.mode === 'practice' && result.eligibleForProgress && result.settings.inputMode === 'flow-v1'
  && result.settings.text === text && !result.manualDrill && !result.wordDrill && !result.practiceFocus && result.settings.corpusVersion === CORPUS_VERSION;

function renderPracticeTrend(host: HTMLElement, history: readonly SessionResult[], text?: 'real') {
  const general = history.filter(run => isGeneralPractice(run, text));
  const label = text ? 'real-text General practice' : 'General practice';
  const chartId = text ? 'real-chart' : 'practice-chart';
  if (!general.length) {
    host.innerHTML = `<p class="insight-note">Complete an uninterrupted ${label} block to start this chart.${text ? '' : ' Pair, word and Suggested practice stay separate.'}</p>`;
    return;
  }
  const durations = [...new Set(general.map(result => result.settings.durationMs))].sort((a, b) => a - b);
  const draw = (durationMs: number) => {
    const matching = general.filter(result => result.settings.durationMs === durationMs);
    const runs = matching.slice(0, 30).reverse();
    const latest = runs.at(-1)!;
    const recent = runs.slice(-5);
    const accuracies = recent.map(result => result.metrics.accuracy).filter((value): value is number => value !== null);
    const chooser = durations.length > 1 ? `<div class="actions" role="group" aria-label="Block length">${durations.map(value =>
      `<button type="button" class="key key-small" data-duration="${value}" aria-pressed="${value === durationMs}">${value / 1000} s</button>`).join('')}</div>` : '';
    const middle = recent.length > 1 ? ` Median of the latest ${recent.length}: <strong>${format(median(recent.map(result => result.metrics.wpm)))} WPM</strong>${accuracies.length ? `, ${accuracy(median(accuracies))}` : ''}.` : '';
    host.innerHTML = `${chooser}<div class="trend" id="${chartId}"></div>
      <p class="trend-summary">Latest <strong>${format(latest.metrics.wpm)} WPM</strong>, ${accuracy(latest.metrics.accuracy)} accuracy.${middle} Best: ${format(Math.max(...matching.map(result => result.metrics.wpm)))} WPM.</p>
      <p class="insight-note">${matching.length} ${label} ${matching.length === 1 ? 'block' : 'blocks'} at ${durationMs / 1000} s${matching.length > runs.length ? `, latest ${runs.length} charted` : ''}.${text ? '' : ' Passages differ between blocks, so one block’s change is mostly noise. Pair, word and Suggested practice are not included.'}</p>`;
    drawLineChart($('#' + chartId), runs.map((result, index) => ({ x: index, y: result.metrics.wpm })), {
      label: `WPM for ${runs.length} ${label} blocks at ${durationMs / 1000} seconds, oldest to newest; the summary follows.`,
      unit: 'wpm', dots: true, xLabels: [shortDate(runs[0]!.completedAt), shortDate(latest.completedAt)],
    });
    host.querySelectorAll<HTMLButtonElement>('[data-duration]').forEach(button => {
      button.onclick = () => {
        const value = button.dataset.duration;
        draw(Number(value));
        host.querySelector<HTMLElement>(`[data-duration="${value}"]`)?.focus();
      };
    });
  };
  draw(general[0]!.settings.durationMs);
}

async function progress() {
  const rows = await listSavedSources();
  const history = rows.filter((source): source is SessionResult => !isFiniteSource(source));
  const real = history.some(r => r.mode === 'practice' && r.settings.text === 'real');
  shell(`<div class="page-heading progress-heading"><div><p class="eyebrow">Small steps, saved</p><h1>Your practice, over time.</h1><p class="small">History is saved in this browser. Export it to keep a separate copy.</p><p id="activity-line" class="activity-line"></p></div><div class="actions"><a class="button" href="./index.html">Practise</a><a class="button secondary" href="./practice.html">New assessment</a></div></div>
    <div id="pair-progress"></div>
    <section class="insight" aria-labelledby="speed-title"><h2 id="speed-title" class="insight-label">Speed</h2><div class="insight-body">
      <h3>General practice</h3><div id="practice-trend" class="insight-stack"></div>
      <h3>Assessments</h3><div id="trend-chart" class="trend"></div><p id="trend-summary" class="insight-note"></p>
      ${real ? '<h3>Real text</h3><div id="real-trend" class="insight-stack"></div><p class="insight-note">Capitals and punctuation make real text slower, so it has its own trend. Real-text assessments and your own text are listed under Sessions.</p>' : ''}</div></section>
    <div id="pattern-history"></div>
    <div id="history-content"></div><p id="history-status" class="status" role="status"></p>`);
  const activityScope = renderActivity(history);
  renderPracticeTrend($('#practice-trend'), history);
  if (real) renderPracticeTrend($('#real-trend'), history, 'real');
  const notices = getStorageDiagnostics();
  mountPatternHistory($('#pattern-history'), rows, { practiceHref, historyIncomplete: notices.length > 0 });
  const pairHost = $('#pair-progress');
  void mountPairProgress(pairHost, rows, new URLSearchParams(location.search))
    .catch(() => { pairHost.textContent = 'Letter-pair progress could not be loaded.'; });
  storageNotice(notices);
  const newest = history.find((result) => !result.settings.text && result.mode === 'assessment' && result.eligibleForProgress && result.settings.qwerty && result.settings.corpusVersion === CORPUS_VERSION);
  const valid = newest ? history.filter(result => result.mode === 'assessment' && result.eligibleForProgress && compatible(result, newest.settings)) : [];
  const recent = valid.slice(0, 5);
  $('#trend-summary').textContent = recent.length ? `${format(recent.reduce((sum, result) => sum + result.metrics.wpm, 0) / recent.length)} WPM average across your latest ${recent.length} eligible assessment${recent.length === 1 ? '' : 's'}. Best: ${format(Math.max(...valid.map((result) => result.metrics.wpm)))} WPM. Bucket: ${newest!.settings.durationMs / 1000}s · ${newest!.settings.inputMode === 'flow-v1' ? 'Space flow' : 'Legacy Enter'} · Physical QWERTY · ${newest!.settings.language} · ${newest!.settings.corpusVersion}. Only compatible settings are compared. Passage variation affects comparisons.` : 'Complete an uninterrupted assessment to start this trend. Practice sessions stay separate.';
  if (recent.length > 1) {
    const ordered = [...recent].reverse();
    drawLineChart($('#trend-chart'), ordered.map((result, index) => ({ x: index, y: result.metrics.wpm })), {
      label: `WPM for your latest ${ordered.length} eligible assessments, oldest to newest; the summary follows.`,
      unit: 'wpm', dots: true, xLabels: [shortDate(ordered[0]!.completedAt), shortDate(ordered.at(-1)!.completedAt)],
    });
  }
  if (!rows.length) {
    $('#history-content').innerHTML = `<section class="insight" aria-labelledby="sessions-title"><h2 id="sessions-title" class="insight-label">Sessions</h2><div class="insight-body"><p>Your completed practice blocks and assessments will appear here.</p><p class="insight-note">${esc(activityScope)}</p></div></section>`;
    return;
  }
  $('#history-content').innerHTML = `<section class="insight" aria-labelledby="sessions-title"><h2 id="sessions-title" class="insight-label">Sessions</h2><div class="insight-body">
    <p class="insight-note">${esc(activityScope)}</p>
    <div class="actions"><button id="export-history" class="key key-small" type="button">export history</button><button id="export-sources" class="key key-small" type="button">export all saved sources</button></div>
    <div class="table-scroll" tabindex="0" aria-label="Saved sessions; scroll horizontally for more columns"><table class="insight-table sessions-table"><caption class="sr-only">Your locally saved typing sessions, newest first</caption><thead><tr><th scope="col">Session</th><th scope="col">Mode</th><th scope="col">Length</th><th scope="col">WPM</th><th scope="col">Accuracy</th><th scope="col">Status</th></tr></thead><tbody id="history-rows"></tbody></table></div></div></section>`;
  for (const result of rows) {
    const row = document.createElement('tr');
    const first = document.createElement('td');
    const link = document.createElement('a');
    link.href = `./results.html?id=${encodeURIComponent(result.id)}`;
    link.textContent = date(result.completedAt);
    first.append(link);
    row.append(first);
    const flagged = isFiniteSource(result) && result.qualityFlags.length > 0;
    const values = isFiniteSource(result)
      ? [`Suggested practice · ${result.plan.pair}`, `${format(result.metrics.elapsedMs / 1000)} s of 30 · all ${result.plan.sentenceCount} sentences`,
        flagged ? '—' : format(result.metrics.wpm), flagged ? '—' : accuracy(result.metrics.accuracy), flagged ? 'Flagged' : 'Ended early · practice only']
      : [runTitle(result), `${result.settings.durationMs / 1000}s · ${result.settings.inputMode === 'flow-v1' ? 'Space flow' : 'Legacy Enter'}`, format(result.metrics.wpm), accuracy(result.metrics.accuracy), result.eligibleForProgress ? 'Complete' : 'Flagged'];
    for (const value of values) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    $('#history-rows').append(row);
  }
  // Keep the timed export format for people who already use it.
  $('#export-history').onclick = () => download({ exportedAt: new Date().toISOString(), scope: 'this browser only', results: history }, 'typeforge-history.json');
  $('#export-sources').onclick = async () => {
    try { download({ schemaId: 'typeforge-saved-sources-export-v1', sources: await listSavedSources() }, 'typeforge-saved-sources.json'); }
    catch { $('#history-status').textContent = 'Saved sources could not be exported just now. Your history is unchanged; try again.'; }
  };
}

async function renderCoachReadout() {
  const target = $('#coach-readout');
  try {
    const { coach, latestNonQwerty } = await savedCoachContext();
    $('#last-keyboard').hidden = !latestNonQwerty;
    if (!coach) { target.textContent = 'Saved typings or the coach model could not be read.'; return; }
    const { speed, outside, fit, gaps } = coach;
    const speedText = speed === null ? 'No saved letter-pair timings yet.' :
      `<strong>${speedWpm(speed)} WPM</strong> · ${outside ? 'outside the training range. ' + speedNote : 'inside the training range of about 32 to 150 WPM.'}`;
    let fitText = fit.coverage === null ? 'No pair checks yet' :
      `<strong>${Math.round(100 * fit.coverage)}%</strong> inside the model’s 80% ranges · ${fit.inside} of ${fit.checks} pair checks across ${fit.sentences} ${fit.sentences === 1 ? 'sentence' : 'sentences'}`;
    if (fit.sentences < FIT_MIN_SENTENCES) fitText += ` · the check starts at ${FIT_MIN_SENTENCES} sentences`;
    let gapsText = 'No saved timings yet.';
    if (gaps.length) {
      const amounts = gaps.map(g => `<strong>${g.pair}</strong> ${gapAmount(g.gap)}`).join(' · ');
      gapsText = `${amounts} ${amounts.endsWith('as long') ? 'as' : 'than'} expected at your speed.`;
    } else if (coach.hasEvidence) {
      gapsText = 'No pair is slower than expected at your speed.';
    }
    target.innerHTML = `<dl class="coach-readout"><div><dt>Letter-pair speed</dt><dd>${speedText}</dd></div>
      <div><dt>Recent fit</dt><dd>${fitText}.</dd></div><div><dt>Largest pair gaps</dt><dd>${gapsText}</dd></div></dl>`;
  } catch { target.textContent = 'Saved typings or the coach model could not be read.'; }
}

function lab() {
  shell(`<div class="page-heading"><div><p class="eyebrow">Under the surface</p><h1>Machine learning. Open to inspection.</h1><p class="lead">How TypeForge estimates letter-pair timings on physical QWERTY keyboards.</p></div><span class="tag">EXPERIMENTAL · LOCAL INFERENCE</span></div>
    <section class="panel" aria-labelledby="coach-heading"><h2 id="coach-heading">Your typing</h2>
      <p class="small">What Suggested reads from your saved assessments and General practice.</p>
      <p id="last-keyboard" class="small" hidden>${keyboardLabLine}</p>
      <div id="coach-readout" aria-live="polite">Reading saved timings…</div></section>
    <div id="lab-report"></div>
    <section class="panel evidence"><h2>A small, inspectable architecture</h2><ol class="architecture"><li>Public data → bounded acquisition, checksums and exclusion audit</li><li>Python → participant/text holdouts, chronological history and baseline comparison</li><li>Versioned JSON → linear model evaluated locally in TypeScript</li><li>Native typing → frozen predictions, later observations, local IndexedDB results</li></ol><p class="small">No inference service. No guest keystrokes uploaded. No accounts or cloud synchronization in this local release.</p></section>
    <div class="actions"><a class="button" href="./practice.html">Try an assessment</a><a class="button secondary" href="./index.html">Back to TypeForge</a></div>`);
  void renderCoachReadout();
  const report = generated['./generated/benchmark.json'] as Record<string, unknown> | undefined;
  const target = $('#lab-report');
  if (!artifact || !report || report.modelVersion !== artifact.modelVersion || report.reportVersion !== artifact.provenance.reportVersion) {
    target.innerHTML = '<p class="notice">Benchmark unavailable: a valid, matching model and report are not bundled. Ordinary typing still works; no substitute metrics are shown.</p>'; return;
  }
  // Read optional report fields defensively; every displayed value comes from this paired report.
  const object = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
  const number = (value: unknown) => finite(value) ? format(value) : 'Unavailable';
  const milliseconds = (value: unknown) => finite(value) ? `${format(value)} ms` : 'Unavailable';
  const words = (value: unknown) => typeof value === 'string' ? value : 'Unavailable';
  const interval = (value: unknown) => Array.isArray(value) && value.length === 2 && value.every(finite) && value[0] <= value[1] ? `[${format(value[0])}, ${format(value[1])}] ms` : 'Unavailable';
  function section(title: string, description?: string) {
    const panel = document.createElement('section'); panel.className = 'panel evidence';
    const heading = document.createElement('h2'); heading.textContent = title; panel.append(heading);
    if (description) { const p = document.createElement('p'); p.className = 'small'; p.textContent = description; panel.append(p); }
    target.append(panel); return panel;
  }
  function rows(panel: HTMLElement, values: [string, string][]) {
    const list = document.createElement('ul'); list.className = 'list';
    for (const [label, value] of values) addListRow(list, label, value);
    panel.append(list);
  }
  const evaluation = object(report.evaluation);
  const slices = object(evaluation.slices);
  const primary = object(slices.primary);
  const primaryAvailable = primary.status === 'available';
  const metric = (slice: Record<string, unknown>, name: string) => slice.status === 'available' ? object(object(slice.metrics)[name]).maeMs : undefined;
  const summary = section('Held-out timing prediction error', 'Primary test: held-out participants, nonreserved text, warm chronological history. Lower participant-macro mean absolute error (MAE) is better. This measures timing prediction, not typing improvement.');
  summary.classList.add('benchmark-summary');
  rows(summary, [
    ['Experimental Ridge', milliseconds(metric(primary, 'ridge'))],
    ['Selected historical baseline', milliseconds(metric(primary, 'selected-baseline'))],
    ['Ridge minus baseline', milliseconds(primaryAvailable ? primary.differenceMs : undefined)],
    ['Paired participant-bootstrap 95% interval', interval(primaryAvailable ? primary.differenceCi95Ms : undefined)],
    ['Primary evidence', primaryAvailable ? `${number(primary.participants)} participants · ${number(primary.observations)} observed transitions` : words(primary.reason)],
  ]);
  summary.querySelector('ul')!.id = 'benchmark-metrics';
  const source = object(report.source);
  const provenance = section('Real data. Explicit boundaries.', `${words(source.name)} · ${words(source.license)}`);
  const links = document.createElement('p'); links.className = 'actions';
  for (const [label, field] of [['Official source data', 'url'], ['Source project & terms', 'termsUrl']]) {
    const value = source[field];
    if (typeof value !== 'string') continue;
    try {
      const url = new URL(value); if (url.protocol !== 'https:') continue;
      const link = document.createElement('a'); link.href = url.href; link.textContent = label; link.className = 'text-link'; links.append(link);
    } catch { /* Invalid source URLs are not presented as clickable evidence. */ }
  }
  provenance.append(links);
  const audit = object(report.audit);
  rows(provenance, [
    ['Acquired participants', number(audit.acquiredParticipants)],
    ['Eligible participants', number(audit.eligibleParticipants)],
    ['Eligible trials / transitions', `${number(audit.eligibleTrials)} / ${number(audit.eligibleObservations)}`],
    ['Shipped model · experimental', artifact.modelVersion],
    ['Paired report', artifact.provenance.reportVersion],
  ]);
  const partitions = section('Who is held out?', 'Participants are separated before model fitting. Reserved prompt fingerprints are excluded from fitting, tuning and every calibration history. Eligible counts below are the nonreserved partition; reserved-text tests are reported separately.');
  const acquiredSplits = object(audit.acquisitionSplits);
  const eligibleSplits = object(audit.splits);
  rows(partitions, ['train', 'validation', 'test'].map(name => {
    const eligible = object(eligibleSplits[name]);
    return [name[0].toUpperCase() + name.slice(1), `${number(acquiredSplits[name])} acquired · ${number(eligible.participants)} eligible participants · ${number(eligible.observations)} transitions`];
  }));
  const exclusions = section('What was excluded?', 'Participant exclusions and trial exclusions use different denominators; they must not be added together. Eligibility is conservative and creates correct-copy selection bias.');
  const units = object(audit.exclusionUnits);
  rows(exclusions, Object.entries(object(audit.exclusions)).filter(([key]) => key !== 'eligible_trial').map(([key, count]) => [key.replaceAll('_', ' '), `${number(count)} ${words(units[key] ?? units.all_other_reasons)}`]));
  const secondary = section('Secondary checks, not a new headline', 'Observation slices are disjoint; a participant can appear in more than one slice. Warm means earlier eligible nonreserved history exists; cold means none. Reserved text never enters calibration history.');
  for (const [name, label] of [['nonreserved-cold', 'Nonreserved text · cold'], ['reserved-warm', 'Unseen reserved text · warm'], ['reserved-cold', 'Unseen reserved text · cold']]) {
    const slice = object(slices[name]);
    rows(secondary, [[label, slice.status === 'available' ? `Ridge ${milliseconds(metric(slice, 'ridge'))} vs baseline ${milliseconds(metric(slice, 'selected-baseline'))} MAE · ${number(slice.participants)} participants / ${number(slice.observations)} transitions · difference 95% interval ${interval(slice.differenceCi95Ms)}` : `Unavailable: ${words(slice.reason)}`]]);
  }
  const ranking = object(evaluation.ranking);
  rows(secondary, [['Pair ranking', ranking.status === 'available' && finite(ranking.meanSpearman) ? `Mean Spearman ${number(ranking.meanSpearman)} · ${number(ranking.participants)} participants` : `Unavailable: requires at least ${number(ranking.minPairObservations)} observations per pair and ${number(ranking.minPairs)} qualifying pairs. ${number(ranking.participants)} participants qualified; ${number(ranking.excludedParticipants)} excluded.`]]);
  const selection = section('Validation chooses. Test data checks.', 'Baseline and regularization are selected only on validation participant-macro MAE. These results compare the Ridge sentence predictions with their historical baseline.');
  const baseline = object(report.selectedBaseline);
  rows(selection, [['Historical baseline', `${words(baseline.kind)} · k=${number(baseline.k)}`], ['Baseline version', words(baseline.version)], ['Ridge regularization α', number(report.selectedAlpha)]]);
  const limits = section('What this does not establish');
  const bullets = document.createElement('ul'); bullets.className = 'lab-bullets';
  for (const limitation of Array.isArray(report.limitations) ? report.limitations : []) {
    if (typeof limitation !== 'string') continue;
    const li = document.createElement('li'); li.textContent = limitation; bullets.append(li);
  }
  limits.append(bullets);
  const reproduction = section('Reproduce the experiment', 'Install the pinned Python environment in ml/requirements.txt first; see ml/README.md for setup, licensing and acquisition bounds. Full training is manual, not part of CI.');
  const commands = document.createElement('pre'); commands.className = 'report-data'; commands.tabIndex = 0; commands.setAttribute('aria-label', 'Experiment reproduction commands');
  commands.textContent = Array.isArray(report.reproduction) ? report.reproduction.filter(value => typeof value === 'string').join('\n') : 'Reproduction commands unavailable.';
  reproduction.append(commands);
  const details = document.createElement('details'); details.className = 'panel evidence';
  const toggle = document.createElement('summary'); toggle.textContent = 'Full generated evidence: baselines, strata, split design, environment and hashes';
  const raw = document.createElement('pre'); raw.className = 'report-data'; raw.tabIndex = 0; raw.setAttribute('aria-label', 'Complete paired benchmark JSON'); raw.textContent = JSON.stringify(report, null, 2);
  details.append(toggle, raw); target.append(details);
}

try {
  if (page === 'practice') await practice();
  else if (page === 'results') await results();
  else if (page === 'progress') await progress();
  else if (page === 'lab') lab();
  else await home();
} catch (error) {
  showError(error instanceof Error ? error.message : 'Browser storage is unavailable. Try again in a browser with local storage enabled.');
}
