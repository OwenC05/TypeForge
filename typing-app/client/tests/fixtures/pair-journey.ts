import assert from 'node:assert/strict';
import { loadCoachModel } from '../../src/coach-model.ts';
import { practicePrompts } from '../../src/corpus.ts';
import { TypingEngine, type EngineOptions, type SessionResult } from '../../src/engine.ts';
import { selectPairPrompts } from '../../src/pair-corpus.ts';
import { selectRealPrompts } from '../../src/real-text.ts';
import { validateResult } from '../../src/storage.ts';
import { qwertyKeydown } from '../physical-key.ts';

export const model = await loadCoachModel();
const promptsWithOu = practicePrompts.filter(p => p.text.split('ou').length === 2);
export const date = (day: number) => new Date(Date.UTC(2026, 11, day, 12)).toISOString();
export function interval(pair: string, ratios: Record<string, number> = {}) {
  if (!/^[a-z]{2}$/.test(pair)) return 100;
  const index = (pair.charCodeAt(0) - 97) * 26 + pair.charCodeAt(1) - 97;
  return Math.round(Math.exp(model.a[index]) * (ratios[pair] ?? 1));
}

function cleanBlock(day: number, options: EngineOptions & { durationMs: number }, ratios: Record<string, number> = {}) {
  const engine = new TypingEngine(options);
  let time = 0;
  for (const { text } of options.prompts) for (const [i, ch] of [...(text + ' ')].entries()) {
    time += interval(text.slice(i - 1, i + 1), ratios);
    qwertyKeydown(engine, ch, time);
    const start = engine.value.length;
    assert.ok(engine.edit({ start, end: start, text: ch, pressTime: time }, time));
  }
  engine.tick(time + options.durationMs);
  const row = engine.result(date(day))!;
  validateResult(row);
  return row;
}

/** Real General prompts with one 'ou' each. The clock and physical-key events are synthetic. */
export function ordinary(day: number, count: number, ou = 1, mode: SessionResult['mode'] = 'practice', th = 1) {
  const prompts = Array.from({ length: count }, (_, i) => promptsWithOu[i % promptsWithOu.length]);
  const row = cleanBlock(day, { id: crypto.randomUUID(), prompts, mode, durationMs: 120000, inputMode: 'flow-v1', corpusVersion: '1' }, { ou, th });
  assert.equal(row.sentences.reduce((n, s) => n + (s.pairs.ou?.count ?? 0), 0), count);
  return row;
}

export function drill(day: number, pair = 'ou', manual = false) {
  return cleanBlock(day, { id: crypto.randomUUID(), prompts: selectPairPrompts(pair, () => 0.99).slice(0, 2), mode: 'practice',
    durationMs: 30000, inputMode: 'flow-v1', corpusVersion: '1',
    ...(manual ? { manualDrill: { source: 'manual', pair } } : { practiceFocus: { source: 'model', pair } }) });
}

export function earlyJourneyHistory() {
  return [ordinary(2, 6, 2.3), ordinary(3, 6, 2.3), drill(5), ordinary(6, 10, 1.70),
    drill(7, 'ou', true), ordinary(8, 8, 1.54, 'assessment'), ordinary(9, 8, 1.50)]
    .map((row, i) => ({ ...row, id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}` }));
}

export function improvingHistory() {
  return [...earlyJourneyHistory(), ordinary(10, 10, 1.35)];
}

/** 49 clean post-start timings means withdrawing ten still leaves only 39. */
export function almostCaughtUp() {
  return [ordinary(2, 6, 2.25), drill(5), ordinary(6, 10), ordinary(7, 10), ordinary(8, 10),
    ordinary(9, 10), ordinary(10, 9)];
}

export function exampleBlock(day: number, durationMs: 30000 | 120000, text?: 'real' | 'custom', mode: SessionResult['mode'] = 'practice', passages = 1) {
  const prompts = text === 'real' ? selectRealPrompts(mode, [], () => 0.99).slice(0, passages)
    : text === 'custom' ? [{ id: 'custom-example', text: 'Here is my own passage.' }] : [practicePrompts[0]];
  const engine = new TypingEngine({ id: crypto.randomUUID(), mode, prompts, durationMs,
    corpusVersion: '1', inputMode: 'flow-v1', ...(text ? { text } : {}) });
  let time = 0;
  for (const prompt of prompts) for (const [i, ch] of [...(prompt.text + ' ')].entries()) {
    // The standard sample misses the start of each word, giving the Mistakes tables more than five entries.
    const input = !text && (i === 0 || prompt.text[i - 1] === ' ') ? 'x' : ch;
    time += 90;
    qwertyKeydown(engine, input, time);
    const start = engine.value.length;
    assert.ok(engine.edit({ start, end: start, text: input, pressTime: time }, time));
  }
  engine.tick(time + durationMs);
  const row = engine.result(date(day))!;
  validateResult(row);
  return row;
}
