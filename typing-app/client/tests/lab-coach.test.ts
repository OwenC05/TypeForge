import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadCoachModel } from '../src/coach-model.ts';
import { evaluateCoach, FIT_MIN_SENTENCES, FIT_THRESHOLD, FIT_WINDOW, HISTORY_LIMIT } from '../src/coach.ts';
import { coachEvidence, personalLabReadout } from '../src/lab-coach.ts';
import fresh from '../../../ml/coach/fresh.json' with { type: 'json' };

const empty = evaluateCoach(await loadCoachModel(), []);

test('the committed Lab report reproduces from the published test, training report and shipped model', () => {
  const script = fileURLToPath(new URL('../../../ml/coach/export_lab_report.mjs', import.meta.url));
  execFileSync(process.execPath, [script, '--check'], { windowsHide: true });
});

test('the Lab presents the fresh error, paired interval and each speed band in the right units', () => {
  const html = coachEvidence();
  const all = fresh.bands.all;
  const text = html.replace(/<[^>]+>/g, ' ').replaceAll('&lt;', '<').replace(/\s+/g, ' ');
  assert.ok(text.includes(`${Math.round(100 * (1 - all.mae_L5.mean / all.mae_L1.mean))}% less error`));
  assert.ok(text.includes(`${all.assigned.toLocaleString('en-GB')} assigned · ${all.mae_L5.typists.toLocaleString('en-GB')} scored`));
  assert.ok(text.includes(`L5 ${all.mae_L5.mean.toFixed(4)} log ms · Earlier average (L1) ${all.mae_L1.mean.toFixed(4)} log ms`));
  assert.ok(text.includes(`${all.gain_L1_L5.mean.toFixed(5)} log ms (95% interval ${all.gain_L1_L5.ci95.map(n => n.toFixed(5)).join('–')})`));
  for (const [wpm, band] of Object.entries(fresh.bands).filter(([label]) => label !== 'all')) {
    assert.ok(text.includes([wpm, band.mae_L5.typists.toLocaleString('en-GB'),
      band.mae_L1.mean.toFixed(4), band.mae_L5.mean.toFixed(4), `${Math.round(100 * band.coverage80.mean)}%`].join(' ')));
  }
  assert.ok(text.includes(`${FIT_WINDOW} checked sentences`));
  assert.ok(text.includes(`warm-up of ${FIT_MIN_SENTENCES} checked sentences`));
  assert.ok(text.includes(`${Math.round(100 * FIT_THRESHOLD)}% of pair timings`));
});

test('the Lab distinguishes unreadable history from zero and labels the full clean-passage window', () => {
  assert.match(personalLabReadout(null).html, /could not be read/);
  assert.match(personalLabReadout(null).coverage, /unavailable/);
  for (const [cleanPassages, label] of [[0, '0'], [1, '1'], [24, '24'], [HISTORY_LIMIT, `${HISTORY_LIMIT}+`]] as const) {
    const {html} = personalLabReadout({...empty, cleanPassages});
    assert.ok(html.includes(`<dt>Clean passages read</dt><dd>${label}</dd>`));
  }
});

test('the Lab distinguishes missing evidence from measured gaps and explains when the fit check starts', () => {
  const coverage = '<strong>97%</strong> inside the model’s 80% ranges · 61 of 63 pair checks across ';
  const note = ` · the check starts at ${FIT_MIN_SENTENCES} sentences.`;
  for (const [sentences, hasEvidence, expected] of [
    [0, false, 'No pair checks yet' + note],
    [0, true, 'No pair checks yet' + note],
    [7, true, coverage + '7 sentences' + note],
    [8, true, coverage + '8 sentences.'],
  ] as const) {
    const fit = {...empty.fit, sentences, coverage: sentences ? 61 / 63 : null, inside: sentences ? 61 : 0, checks: sentences ? 63 : 0};
    const readout = personalLabReadout({...empty, fit, hasEvidence});
    assert.equal(readout.html.match(/<dt>Recent fit<\/dt><dd>(.*?)<\/dd>/)?.[1], expected);
    assert.equal(readout.html.match(/<dt>Largest pair gaps<\/dt><dd>(.*?)<\/dd>/)?.[1],
      hasEvidence ? 'No pair takes 10% longer than expected yet.' : 'No saved timings yet.');
    assert.equal(readout.coverage, sentences ? 'Your current coverage is 97%.' : 'There are no pair checks for you yet.');
  }
});

test('measured coverage never rounds a below-threshold fit up to a passing threshold', () => {
  for (const [fraction, label] of [[0, '0%'], [0.699, 'just under 70%'], [0.7, '70%'], [1, '100%']] as const) {
    const readout = personalLabReadout({...empty, fit: {...empty.fit, coverage: fraction}});
    assert.equal(readout.coverage, `Your current coverage is ${label}.`);
    assert.ok(readout.html.includes(`<strong>${label}</strong> inside`));
  }
});

test('the Lab joins pair gaps with one grammatical comparison at the end', () => {
  for (const [ratios, expected] of [
    [[2.21, 1.7, 1.4], '<strong>ou</strong> about 2.2× as long · <strong>re</strong> about 1.7× as long · <strong>th</strong> about 40% longer than expected at your speed.'],
    [[2.21], '<strong>ou</strong> about 2.2× as long as expected at your speed.'],
    [[1.1, 1.0999, 1.02], '<strong>ou</strong> about 10% longer than expected at your speed.'],
    [[1.0999, 1.02], 'No pair takes 10% longer than expected yet.'],
  ] as const) {
    const gaps = ratios.map((ratio, i) => ({pair: ['ou', 're', 'th'][i], gap: Math.log(ratio), count: 2}));
    const {html} = personalLabReadout({...empty, gaps, hasEvidence: true});
    assert.equal(html.match(/<dt>Largest pair gaps<\/dt><dd>(.*?)<\/dd>/)?.[1], expected);
  }
});
