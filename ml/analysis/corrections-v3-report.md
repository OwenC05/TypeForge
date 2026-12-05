# Can corrected sentences get Suggested ready sooner?

## Decision protocol

U5 tests one candidate against the shipped clean-copy evidence and the shipped L5 model. All three gates must pass for the candidate to advance. The design below was committed before fitting the candidate or scoring validation.

### Pre-set criteria (verbatim)

- **C1 · Unbiased.** Compare adjusted corrected-sentence intervals with the same typist's clean intervals for the same intended pair, using A2's matched-residual design (opposite folds, typists weighted equally, 2,000 seeded bootstrap resamples). The 95% interval of the mean effect must lie within **±2%** overall, and within **±3%** in each speed band that has at least 100 typists (<40, 40–<80, 80–<120 WPM).
- **C2 · No worse coaching.** On validation typists, using the later-timing protocol of `ml/coach/validation.py`, L5's mean absolute error for later pair timing with augmented evidence may exceed clean-only evidence by at most **0.005 log ms** (upper 95% bound of the paired difference).
- **C3 · Meaningfully sooner.** Replay validation typists' sentences in order, clean or not. Either the median number of sentences typed before the first suggestion drops by **at least 25%**, or the share of typists with a suggestion within their first 40 sentences rises by **at least 20% relative**. Use L5's own decision rule (`suggestion()`: at least 2 timings, more than a 95% chance of being over 10% slower). Apply the fit check exactly as the browser does.

**Go** only if C1, C2 and C3 all pass. Otherwise **no-go**: clean copy stays. Either outcome is a successful task. Report it plainly, with the numbers.

### Candidate and populations

Keep v2 clean sentences as they are. For an additional sentence, require a valid A2 replay and an exact final copy after an edit. Both letters must be correct first attempts at adjacent lowercase ASCII positions. Require more than two A2 strokes both after the previous Backspace and before the next error or Backspace. A missing neighbour is infinitely far away. Every remaining interval inherits its nearer distance band (3–4, 5–9 or 10+) and its sentence's transcription speed (below 40, 40–<80 or 80+ WPM). Compute speed as target characters divided by five, divided by minutes from first to last recorded keydown, including Shift and edits. This is available at submission. The study's 15-sentence average WPM is used only for reporting.

Within each cell fit the mean corrected-minus-clean log timing for the same typist and pair in opposite sentence folds. Weight typists equally. Shrink each cell towards its distance band's equally weighted mean using the weight of 50 typists. Subtract the frozen offset in log milliseconds, including when it is negative. An empty distance band falls back to the equally weighted pooled mean. Corrected sentences with zero retained intervals supply no evidence. Clean sentences with empty pair maps follow existing browser behaviour.

Use the original acquisition's 1,400 train assignments and the additional full-archive train assignments. Count originals once and exclude the original 300 validation assignments from the correction fit, even though L5's full-archive train includes them. Validate all gates on the separate full-archive validation assignment. The sole clean sentence may reference disjoint corrected trials, as in A2. Use seed 42 for A2 folds and C1. C2 uses the locked L5 parameters, the chronological half split over all trials, the identical clean-supported early/later pairs in both arms and the existing paired-typist percentile bootstrap.

Count the issuing sentence, starting at one. Use every assigned validation typist for readiness, including zero usable histories. Check after each sentence as if its submitted evidence were available immediately. For C3, handle right-censoring by allowing a missing first issue anywhere from the next sentence to indefinitely late. Compare population medians and 40-sentence shares only where those bounds establish the pre-set gain. Report observed issuance separately. For today's clean-only timing include both population bounds and quartiles among observed recipients, then bound the share still waiting at 200. Never stitch typists together, repeat a history or turn a 15-sentence non-issue into a 200-sentence non-issue.
