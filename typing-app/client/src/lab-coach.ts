import { FIT_MIN_SENTENCES, FIT_THRESHOLD, FIT_WINDOW, HISTORY_LIMIT, type CoachReadout } from './coach.ts';
import { gapAmount } from './gap-wording.ts';
import report from './generated/coach-report.json' with { type: 'json' };

const count = (n: number) => n.toLocaleString('en-GB');
const percent = (fraction: number) => `${Math.round(100 * fraction)}%`;
const { fresh, training, rangePercent } = report;
const speedRange = `${training.minWpm}–${training.maxWpm} WPM`;

export function personalLabReadout(coach: CoachReadout | null) {
  if (!coach) return {
    html: 'Saved typings or the coach model could not be read.',
    coverage: 'Your coverage is unavailable.',
  };
  const { speed, outside, fit, gaps, cleanPassages } = coach;
  const speedText = speed === null ? 'No saved letter-pair timings yet.' :
    `<strong>${Math.round(12000 / Math.exp(speed))} WPM</strong> · ${outside ? `outside the training range of about ${speedRange}. At this speed the model extrapolates.` : `inside the training range of about ${speedRange}.`}`;
  const coverage = fit.coverage === null ? null : fit.coverage < FIT_THRESHOLD && percent(fit.coverage) === percent(FIT_THRESHOLD)
    ? `just under ${percent(FIT_THRESHOLD)}` : percent(fit.coverage);
  let fitText = coverage === null ? 'No pair checks yet' :
    `<strong>${coverage}</strong> inside the model’s ${rangePercent}% ranges · ${fit.inside} of ${fit.checks} pair checks across ${fit.sentences} ${fit.sentences === 1 ? 'sentence' : 'sentences'}`;
  if (fit.sentences < FIT_MIN_SENTENCES) fitText += ` · the check starts at ${FIT_MIN_SENTENCES} sentences`;
  let gapsText = coach.hasEvidence ? 'No pair takes 10% longer than expected yet.' : 'No saved timings yet.';
  const visibleGaps = gaps.filter(g => g.gap >= Math.log(1.1));
  if (visibleGaps.length) {
    const amounts = visibleGaps.map(g => `<strong>${g.pair}</strong> ${gapAmount(g.gap)}`).join(' · ');
    gapsText = `${amounts} ${amounts.endsWith('as long') ? 'as' : 'than'} expected at your speed.`;
  }
  return {
    html: `<dl class="coach-readout"><div><dt>Clean passages read</dt><dd>${cleanPassages >= HISTORY_LIMIT ? `${HISTORY_LIMIT}+` : cleanPassages}</dd></div>
      <div><dt>Letter-pair speed</dt><dd>${speedText}</dd></div>
      <div><dt>Recent fit</dt><dd>${fitText}.</dd></div><div><dt>Largest pair gaps</dt><dd>${gapsText}</dd></div></dl>`,
    coverage: coverage === null ? 'There are no pair checks for you yet.' : `Your current coverage is ${coverage}.`,
  };
}

export function coachEvidence() {
  const bands = report.bands.map(band => `<tr>
    <th scope="row">${band.wpm.replaceAll('<', '&lt;')}</th><td>${count(band.scored)}</td>
    <td>${band.l1Mae.toFixed(4)}</td><td>${band.l5Mae.toFixed(4)}</td><td>${percent(band.coverage)}</td></tr>`).join('');
  return `<section class="insight lab-coach" aria-labelledby="lab-coach-title">
    <h2 class="insight-label" id="lab-coach-title">The coach (L5)</h2>
    <div class="insight-body">
      <figure class="lab-headline">
        <p><strong>${percent(1 - fresh.l5Mae / fresh.l1Mae)}</strong> less error</p>
        <figcaption>predicting a typist’s later pair timings, compared with using their own earlier average. Tested once on typists the model had never seen.</figcaption>
      </figure>
      <p class="insight-note">Suggested uses L5. It estimates how long each letter pair usually takes typists at your speed, then how far your own timings differ, leaning on the population pattern when your evidence is thin.</p>
      <dl class="lab-metrics">
        <div><dt>Fresh test typists</dt><dd>${count(fresh.assigned)} assigned · ${count(fresh.scored)} scored</dd></div>
        <div><dt>Mean absolute error (MAE)</dt><dd>L5 ${fresh.l5Mae.toFixed(4)} log ms · Earlier average (L1) ${fresh.l1Mae.toFixed(4)} log ms</dd></div>
        <div><dt>Reduction in error</dt><dd>${fresh.reduction.toFixed(5)} log ms (${report.confidencePercent}% interval ${fresh.interval.map(n => n.toFixed(5)).join('–')})</dd></div>
        <div><dt>${rangePercent}% range coverage</dt><dd>${percent(fresh.coverage)} of later pair timings fell inside the predicted range.</dd></div>
      </dl>
      <div class="lab-speed-bands">
        <h3 id="lab-bands-title">Fresh test by speed band</h3>
        <p class="insight-note">Lower MAE is better. <span class="lab-scroll-hint">Scroll across for all columns.</span></p>
        <div class="table-scroll" tabindex="0" role="region" aria-labelledby="lab-bands-title">
          <table class="insight-table lab-bands"><caption class="sr-only">Fresh test by speed band. Mean absolute error in log milliseconds.</caption>
            <thead><tr><th scope="col">Speed (WPM)</th><th scope="col">Typists</th><th scope="col">L1 MAE<br>(log ms)</th><th scope="col">L5 MAE<br>(log ms)</th><th scope="col">${rangePercent}% range coverage</th></tr></thead>
            <tbody>${bands}</tbody></table>
        </div>
      </div>
      <div class="lab-method"><h3>Training data</h3>
        <p>Of ${count(training.assigned)} typists assigned to training from the full Aalto archive, ${count(training.typistsWithCleanSentence)} supplied ${count(training.cleanSentences)} clean sentences and ${count(training.cleanIntervals)} letter-pair timings. The supported speed range is about ${speedRange}. Outside it, expectations are extrapolated.</p></div>
      <div class="lab-method"><h3>Fit check</h3>
        <p>After a warm-up of ${FIT_MIN_SENTENCES} checked sentences, Suggested pauses if fewer than ${percent(FIT_THRESHOLD)} of pair timings fall inside their predicted ranges. It uses the latest ${FIT_WINDOW} checked sentences. <span id="lab-coverage">Reading your coverage…</span></p></div>
      <div class="lab-method"><h3>What this doesn't show</h3>
        <p>This test measured timing predictions. When two of your slow pairs qualify, the experiment in Progress lets you test whether practice helps you.</p></div>
      <a class="text-link lab-report-link" href="https://github.com/OwenC05/TypeForge/blob/main/ml/coach/REPORT.md#fresh-test">Read the full coach report</a>
    </div></section>`;
}
