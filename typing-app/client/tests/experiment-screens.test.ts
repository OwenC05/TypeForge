import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkDeadline, checkMinutes, dayText, minuteText, progressLine, type CheckReady, type ExperimentState } from '../src/experiment-context.ts';
import { axisLimit, describeRange, percentRange, rangeBar, roundDotStrip, slopeChart } from '../src/experiment-chart.ts';
import { unavailableReason } from '../src/experiment-page.ts';
import { checkProgress } from '../src/experiment.ts';
import { TypingEngine } from '../src/engine.ts';

test('likely ranges name both directions when they include zero', () => {
  assert.equal(describeRange([13,18]),'13–18% quicker');
  assert.equal(describeRange([-18,-13]),'13–18% slower');
  assert.equal(describeRange([-4,2]),'4% slower to 2% quicker');
  assert.equal(describeRange([-1.3,-.7]),'1% slower');
  assert.equal(describeRange([0,0]),'no difference');
  assert.equal(describeRange([-.2,.2]),'less than 1% slower to less than 1% quicker');
});

test('check duration uses remaining passages, counted opportunities and the active-time cap', () => {
  const plan = { role: 'baseline' as const, pairs: ['ou','ed'] as const, passages: [
    { id:'a', text: 'ou ed '.repeat(20).trim() }, { id:'b', text:'ou ed '.repeat(20).trim() }] };
  const ready: CheckReady = {kind:'ready',plan,progress:checkProgress(plan,[])};
  assert.equal(checkMinutes(plan.pairs,20,ready),2);
  assert.equal(checkMinutes(plan.pairs,1,ready),15);
  assert.equal(checkMinutes(plan.pairs,0,ready),null);
  assert.equal(minuteText(null),'up to 15 active minutes');
  assert.equal(minuteText(1),'about 1 minute');
  assert.ok(checkMinutes(['ou','ed'],50)! >= 1);
});

test('day labels use local calendar keys including across a clock change', () => {
  assert.equal(dayText('2026-03-29','2026-03-28'),'tomorrow');
  assert.equal(dayText('2026-12-05','2026-12-05'),'today');
  assert.equal(dayText('2026-12-12','2026-12-05'),'Sat 12 Dec');
});

test('a midnight closing time names the last full local day and other deadlines keep their time', () => {
  const local = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
  assert.equal(checkDeadline(local(11, 0), '2026-12-11', '2026-12-01'), 'Thu 10 Dec');
  assert.equal(checkDeadline(local(11, 15, 40), '2026-12-11', '2026-12-10'), 'tomorrow 15:40');
  assert.equal(checkDeadline(local(11, 0, 1), '2026-12-11', '2026-12-11'), 'today 00:01');
});

test('the progress card is quiet when unavailable and has one stage-specific step', () => {
  const testCases = [
    [{kind:'unavailable'},''], [{kind:'ready-to-start',pairs:[{pair:'ou'},{pair:'ed'}]},'ou and ed, before and after five practice days'],
    [{kind:'baseline-due',canReveal:false},'First check'],[{kind:'baseline-due',canReveal:true},'flip the coin'],
    [{kind:'practice',today:3,todayBlocks:1,allocation:{practised:'ou'}},'1 of 2 blocks'],
    [{kind:'practice',today:3,todayBlocks:3,allocation:{practised:'ou'}},'practice is done'],
    [{kind:'follow-up-pending',opensAt:'2026-12-08T15:40Z',opensDay:'2026-12-08',localDay:'2026-12-07'},'opens tomorrow'],
    [{kind:'follow-up-open',closesAt:'2026-12-10T15:40Z',closesDay:'2026-12-10',localDay:'2026-12-08'},'open until'],
    [{kind:'follow-up-late'},'still available'],[{kind:'result',roundNumber:2,outcome:{verdict:'unclear'}},'no clear difference'],
  ] as const;
  for (const [state,copy] of testCases) assert.ok(progressLine(state as ExperimentState)!.includes(copy));
});
test('availability describes the one limiting reason and real counts', () => {
  const s = {kind:'unavailable' as const,qwerty:true,fitPaused:false,counts:{flagged:1,withMeasurement:1,withDrill:0,alreadyUsed:1,qualifying:0}};
  for (const [reason, copy] of Object.entries({'too-few-flagged':'has 1','measurement-unavailable':'Only 1','drill-unavailable':'Only 0','pairs-used':'used 1','no-disjoint-pairs':'share letters','coach-not-ready':'physical QWERTY'})) {
    assert.ok(unavailableReason({...s,reason}).includes(copy));
  }
});
test('ranges reverse log endpoints into ordered shortening percentages; the dot and zero remain accessible', () => {
  const [low,high]=percentRange([Math.log(.8),Math.log(1.1)]);
  assert.ok(Math.abs(low+10)<1e-10 && Math.abs(high-20)<1e-10);
  assert.match(rangeBar(4,[low,high],'Likely range'),/10% slower to 20% quicker/);
  assert.match(rangeBar(0,[0,0],'Likely range'),/no difference/);
  assert.match(rangeBar(5,null,'Likely range'),/Range unavailable/);
});
test('pooled dots use the same scale as the round range, stack ties and name every round', () => {
  const limit = axisLimit([-15, 30]);
  const rounds = [{number: 2, estimate: 10}, {number: 4, estimate: -15}, {number: 5, estimate: 10}];
  const strip = roundDotStrip(rounds, 1.2, limit);
  const point = rangeBar(10, [-15, 30], 'Likely range', limit).match(/class="exp-point" style="left:([^"]+)"/)![1];
  assert.ok(strip.includes('left:' + point + ';bottom:12px') && strip.includes('left:' + point + ';bottom:22px'));
  assert.equal((strip.match(/class="exp-round-dot"/g) ?? []).length, 3);
  assert.match(strip, /diamond marks the average · <strong>1% quicker/);
  assert.match(strip, /Round 2, 10% quicker. Round 4, 15% slower. Round 5, 10% quicker/);
  assert.match(strip, /scope="row">Round 4<\/th><td>15% slower/);
});
test('the slope chart labels both checks and gives each pair a table row', () => {
  const visit = {qwerty:true,qualityFlags:[],activeMs:5000,correctCharacters:80,
    sentences:[{passageId:'a',clean:true,pairs:{ou:{count:20,logSum:100},ed:{count:20,logSum:100}}}]};
  const chart = slopeChart({ allocation:{practised:'ou',heldBack:'ed'},baseline:visit,followUp:visit });
  assert.match(chart,/148 ms/); assert.match(chart,/First check/); assert.match(chart,/scope="row">ed · held back/);
});
test('checks expose the actual unfinished sentence and preserve real input intervals after time away', () => {
  const e=new TypingEngine({id:'test',prompts:[{id:'p',text:'ou ed'}],experimentCheck:true,inputMode:'flow-v1',mode:'assessment'});
  e.keydown({key:'o',code:'KeyO'},2);e.edit({start:0,end:0,text:'o',pressTime:2},2);
  assert.equal(e.unfinishedSummary?.submitted,false);
  assert.equal(e.snapshot(910000).state,'running');
  e.keydown({key:'u',code:'KeyU'},910100);e.edit({start:1,end:1,text:'u',pressTime:910100},910100);
  assert.equal(e.unfinishedSummary?.response,'ou');
});
