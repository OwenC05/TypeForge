import assert from 'node:assert/strict';
import test from 'node:test';
import { selectPairPrompts } from '../src/corpus-v2.ts';
import type { SessionResult } from '../src/engine.ts';
import { exampleWords, exerciseWords, intervalLabel, observedPairTimes, ordinaryPairHistory, pairTrend } from '../src/pair-insights-data.ts';
import { timedPractice } from './fixtures/timed-practice.ts';

test('pair intervals pool clean observations by count and preserve a single observation', () => {
  const sentence = { eligible: true, submitted: true, pairs: { th: { count: 1, logSum: Math.log(100) } } };
  const observed = observedPairTimes([
    sentence, { ...sentence, eligible: false }, { ...sentence, submitted: false },
    { ...sentence, pairs: { th: { count: 3, logSum: 3 * Math.log(400) }, he: { count: 1, logSum: Math.log(0.25) } } },
  ]);
  assert.deepEqual([...observed.keys()], ['th', 'he']);
  assert.equal(observed.get('th')!.count, 4);
  assert.equal(intervalLabel(observed.get('th')!), '283 ms');
  assert.equal(intervalLabel(observed.get('he')!), '<1 ms');
  assert.equal(sentence.pairs.th.count, 1);
  assert.equal(observedPairTimes([]).size, 0);
});

test('only ordinary eligible evidence reaches the session trend, including for legacy timeouts', () => {
  const general = timedPractice(['001', '005']);
  const assessment = { ...general, id: crypto.randomUUID(), mode: 'assessment' as const };
  const legacy = timedPractice(['003', '019', '048'], true);
  assert.ok(observedPairTimes(legacy.sentences).has('th'), 'legacy result retains its own clean timings');
  const excluded: SessionResult[] = [
    legacy, { ...general, practiceFocus: { source: 'model', pair: 'th' } },
    { ...general, practiceFocus: { source: 'baseline', pair: 'th', score: 1, baselineVersion: '1', evidenceCount: 8 } },
    { ...general, manualDrill: { source: 'manual', pair: 'th' } },
    { ...general, qualityFlags: ['interrupted'], eligibleForProgress: false },
    { ...general, settings: { ...general.settings, qwerty: false } },
  ];
  const history = ordinaryPairHistory([general, assessment, ...excluded]);
  assert.deepEqual(new Set(history.map(run => run.id)), new Set([general.id, assessment.id]));
  assert.ok(history.every(run => run.pairs.get('th')?.count === 3));
});

test('follow-up has only strictly later matching sessions, retaining missing and sparse pairs', () => {
  const run = (date: string, prompts: string[]) => ({ ...timedPractice(prompts), completedAt: `2026-11-${date}T12:00:00.000Z` });
  const anchor = run('10', ['001']);
  const otherCorpus = run('20', ['001']);
  otherCorpus.settings.corpusVersion = 'other';
  const later = run('16', ['001']), single = run('15', ['005']), missing = run('14', ['016']);
  const simultaneous = run('10', ['001']), earlier = run('09', ['001']);
  const history = ordinaryPairHistory([anchor, later, single, missing, simultaneous, earlier, otherCorpus]);
  const trend = pairTrend(history, 'th', anchor);
  assert.deepEqual(trend.sessions.map(s => [s.id, s.timing?.count]), [[later.id, 2], [single.id, 1], [missing.id, undefined]]);
  assert.deepEqual(pairTrend(history, 'th').sessions.map(s => s.id), [otherCorpus.id], 'default bucket follows most recent observation');
  assert.equal(pairTrend(history, 'th', undefined, anchor.settings).sessions.length, 6);
  assert.equal(pairTrend(ordinaryPairHistory([anchor]), 'th', anchor).sessions.length, 0);
});

test('example words are distinct within-word matches and a drill requires actual matching bank text', () => {
  assert.deepEqual(exampleWords(['t he kettle', 'the other path', 'the thin path'], 'th'), ['the', 'other', 'path']);
  const offered = exerciseWords('th');
  const bank = new Set(selectPairPrompts('th').flatMap(p => p.text.split(' ')));
  assert.ok(offered.length > 0 && offered.every(word => word.includes('th') && bank.has(word)));
  assert.deepEqual(exerciseWords('zz'), []);
});
