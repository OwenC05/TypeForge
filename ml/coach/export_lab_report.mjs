// Rebuild with: node ml/coach/export_lab_report.mjs
// Only the committed aggregates are needed. The participant data stays sealed.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

const generated = new URL('../../typing-app/client/src/generated/', import.meta.url);
const json = url => JSON.parse(readFileSync(url, 'utf8'));
const fresh = json(new URL('fresh.json', import.meta.url));
const { training } = json(new URL('validation.json', import.meta.url));
const model = json(new URL('coach-model.json', generated));
const report = readFileSync(new URL('REPORT.md', import.meta.url), 'utf8');
assert.equal(fresh.primary_decision, 'pass');
assert.equal(fresh.training.model_sha256, model.modelSha256);
assert.deepEqual(fresh.training, training);
assert.deepEqual(training.center_low_high_log_ms, [model.center, model.low, model.high]);

// The interval count is published in the report, outside the aggregate JSON.
const counts = report.match(/Train supplied ([\d,]+) clean intervals across ([\d,]+) assignments\./);
assert.ok(counts, 'Missing training interval count in REPORT.md');
const count = text => Number(text.replaceAll(',', ''));
assert.equal(count(counts[2]), training.assigned);
// Five characters per word, milliseconds per minute. Report the limits to two significant figures.
const supportedWpm = logMs => Number((60_000 / (5 * Math.exp(logMs))).toPrecision(2));

const { all, ...bands } = fresh.bands;
const rangeKey = 'coverage80';
const intervalKey = 'ci95';
function timing(band) {
  assert.equal(band.mae_L1.typists, band.mae_L5.typists);
  assert.equal(band[rangeKey].typists, band.mae_L5.typists);
  return {
    scored: band.mae_L5.typists,
    l1Mae: band.mae_L1.mean,
    l5Mae: band.mae_L5.mean,
    coverage: band[rangeKey].mean,
  };
}
const output = {
  rangePercent: Number(rangeKey.slice('coverage'.length)),
  confidencePercent: Number(intervalKey.slice('ci'.length)),
  fresh: {
    assigned: all.assigned, ...timing(all),
    reduction: all.gain_L1_L5.mean,
    interval: all.gain_L1_L5[intervalKey],
  },
  bands: Object.entries(bands).map(([wpm, band]) => ({ wpm, ...timing(band) })),
  training: {
    assigned: training.assigned,
    typistsWithCleanSentence: training.with_clean_sentence,
    cleanSentences: training.clean_sentences,
    cleanIntervals: count(counts[1]),
    minWpm: supportedWpm(model.high),
    maxWpm: supportedWpm(model.low),
  },
};
const contents = JSON.stringify(output, null, 2) + '\n';
if (process.argv.includes('--check')) {
  assert.equal(readFileSync(new URL('coach-report.json', generated), 'utf8').replaceAll('\r\n', '\n'), contents,
    'The Lab report has drifted. Run node ml/coach/export_lab_report.mjs');
} else {
  writeFileSync(new URL('coach-report.json', generated), contents);
}
