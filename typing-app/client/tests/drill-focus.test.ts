import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readCoach } from '../src/coach.ts';
import { foldCoachHistory, loadCoachModel, update } from '../src/coach-model.ts';
import { completedLabel, drillTarget, pairReadings, previousWordBlock, rulerTicks, wordReading } from '../src/drill-focus.ts';
import type { SessionResult } from '../src/engine.ts';
import { passage, word } from './fixtures/patterns.ts';
import { timedPractice } from './fixtures/timed-practice.ts';

const general = timedPractice(['001']);
const cutoff = { completedAt: general.completedAt, id: 'm' };
const stats = (ms: number, count: number) => ({ count, logSum: count * Math.log(ms) });

test('coach comparison starts exclusively before completedAt and id and uses the latest 200 clean ordinary sentences', async () => {
  const earlier = { ...general, id: 'a', mode: 'assessment' as const, sentences: Array.from({ length: 201 }, (_, i) =>
    ({ ...general.sentences[0]!, pairs: { th: stats(i === 0 ? 999 : 240, 1) } })) };
  const rows: SessionResult[] = [
    { ...general, id: 'later', completedAt: '2026-12-01T00:00:00.000Z' }, { ...general, id: 'z' }, { ...general, ...cutoff },
    { ...general, id: 'c', manualDrill: { pair: 'th', source: 'manual' } }, { ...general, id: 'b', qualityFlags: ['interrupted'] }, earlier,
  ];
  const read = await readCoach(undefined, cutoff, async before => {
    assert.deepEqual(before, cutoff);
    return rows.filter(r => r.completedAt < before!.completedAt || (r.completedAt === before!.completedAt && r.id < before!.id));
  });
  const pair = read.pairTiming('th')!;
  assert.equal(pair.usual!.count, 200);
  assert.equal(pair.usual!.from, 'assessments');
  assert.ok(Math.abs(pair.usual!.logSum / 200 - Math.log(240)) < 1e-12);
  const model = await loadCoachModel();
  const state = update(model, foldCoachHistory(earlier.sentences.slice(-200)));
  assert.equal(pair.typicalMs, Math.exp(state.expected[19 * 26 + 7]!));
  assert.equal(read.pairTiming('ou')!.usual, null);
  assert.equal((await readCoach(undefined, cutoff, async () => [])).pairTiming('th'), null);
});

test('pair panels show observed and estimated rows, the same marker shapes, and a ruler only for two or more readings', () => {
  const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  const drill = stats(290, 8);
  const all = pairReadings(drill, { usual: { ...stats(403, 42), from: 'General practice' }, typicalMs: 179.7, outside: true });
  assert.match(text(all), /in this drill 290 ms 8 timings .*your usual 403 ms in General practice · 42 timings .*typical about 180 ms for typists at your speed \(extrapolated\)/);
  for (const marker of ['drill', 'usual', 'typical']) assert.equal(all.split(`class="focus-mark mark-${marker}"`).length - 1, 2);
  const fresh = pairReadings(drill, null);
  assert.match(fresh, /not enough ordinary typing yet/);
  assert.doesNotMatch(fresh, /focus-ruler|typical/);
  const missing = pairReadings(undefined, { usual: { ...stats(403, 1), from: 'assessments' }, typicalMs: 180, outside: false });
  assert.match(missing, /no clean timing this block/);
  assert.match(missing, /1 timing</);
  assert.match(missing, /focus-ruler/);
  assert.doesNotMatch(missing, /mark-drill/);
  assert.doesNotMatch(missing, /extrapolated/);
  const otherPairs = pairReadings(drill, { usual: null, typicalMs: 180, outside: false });
  assert.match(otherPairs, /not enough ordinary typing yet/);
  assert.match(otherPairs, /focus-ruler/);
  assert.match(pairReadings(undefined, 'loading'), /Reading earlier typing/);
  assert.match(pairReadings(drill, 'unavailable'), /Earlier typing could not be read/);
});

test('the ruler spans readings with three to five distinct round ticks, even for equal or sub-millisecond values', () => {
  assert.deepEqual(rulerTicks([200]), []);
  for (const values of [[290, 403, 180], [40, 40], [0.1, 0.9], [0, 5000], [190, 191], [170, 200]]) {
    const ticks = rulerTicks(values);
    assert.ok(ticks.length >= 3 && ticks.length <= 5);
    assert.ok(ticks[0]! >= 0 && ticks[0]! <= Math.min(...values) && ticks.at(-1)! >= Math.max(...values));
    assert.ok(ticks.every((t, i) => Number.isInteger(t) && (i === 0 || t > ticks[i - 1]!)));
  }
});

test('word readings count completed repairs, distinguish unfinished attempts, and disclose missing tracking', () => {
  const sentences = [passage('because the because because because', [
    word(0), word(1), word(2, { firstPass: 'missed', repairCount: 2 }),
    word(3, { firstPass: 'missed', repairCount: 1, outcome: 'incorrect' }),
    word(4, { firstPass: 'unknown', repairCount: 1, outcome: 'unfinished' }),
  ])];
  assert.equal(wordReading({ sentences }, 'because'), 'right first time 1 of 3 · repaired 1 · left wrong 1 · 1 unfinished');
  assert.equal(wordReading({ sentences }, 'because', true), 'right first time 1 of 3');
  assert.equal(wordReading({ sentences }, 'cat'), 'no recorded first tries');
  const untracked = { promptText: 'because', diagnosticsAvailable: false };
  assert.match(wordReading({ sentences: [untracked] }, 'because'), /tracking was unavailable/);
  assert.match(wordReading({ sentences: [...sentences, untracked] }, 'because'), /tracked 1 of 2 passages/);
});

test('word comparisons choose the first older block for that exact word across page boundaries', async () => {
  const other = { ...general, wordDrill: { word: 'cat', passageCount: 1 } };
  const match = { ...general, id: 'earlier', wordDrill: { word: 'because', passageCount: 2 } };
  const full = Array.from({ length: 100 }, (_, i) => ({ ...other, id: String(100 - i) }));
  const previous = await previousWordBlock(cutoff, 'because', async before => {
    if (before === cutoff) return full;
    assert.equal(before, full.at(-1));
    return [match, { ...match, id: 'oldest' }];
  });
  assert.equal(previous, match);
  assert.equal(await previousWordBlock(cutoff, 'because', async () => [other, general]), undefined);
  assert.deepEqual(drillTarget(match), { kind: 'word', word: 'because' });
  assert.equal(completedLabel(match, ''), 'Word practice · “because” · 30 s · complete');
  assert.equal(drillTarget(general), undefined);
});
