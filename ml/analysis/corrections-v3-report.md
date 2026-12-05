# Can corrected sentences get Suggested ready sooner?

**No-go. Keep clean-copy evidence for Suggested.** The candidate made a first suggestion available for 4,591 validation typists, up from 1,579, and improved later timing predictions. It missed the bias limit for typists at 80–<120 WPM. The records end at 15 sentences, before either population median or the 40-sentence comparison could be determined. [Aggregate results and input digests](corrections_v3.json)

| Pre-set gate | Validation result | Decision |
| --- | --- | --- |
| C1 · Unbiased timing | Overall +0.16% [−0.17%, +0.48%]. At 80–<120 WPM, +2.80% [+2.00%, +3.57%] against a ±3% limit. | **Fail** |
| C2 · Later pair timing | MAE fell from 0.20602 to 0.20166 log ms. Paired change −0.00436 [−0.00548, −0.00324], below the +0.005 upper limit. | **Pass** |
| C3 · Earlier first suggestion | Both population medians are at least 16 typed sentences. Nobody reached sentence 40. The available histories cannot establish either required improvement. | **Not established** |

## How long a first suggestion takes today

Of 16,659 assigned validation typists, 16,465 had 15 recorded sentences and 194 had none. Clean-only L5 issued within the available records for **1,579 typists (9.5%)**. Among those recipients the median was **4 clean sentences or 10 sentences typed**, including the issuing sentence. For the whole assigned cohort, the median typed wait is at least 16. Follow-up supplies no finite upper bound.

| Typist WPM | Assigned | Observed clean-only recipients | Clean sentences among recipients, Q1 / median / Q3 | All typed among recipients, Q1 / median / Q3 | Share still waiting at 200, possible range |
| --- | ---: | --- | --- | --- | --- |
| All | 16,659 | 1,579 (9.5%, 95% CI 9.0%–9.9%) | 3 / 4 / 5 | 6 / 10 / 13 | 0–90.5% |
| <40 | 5,630 | 460 (8.2%, 95% CI 7.5%–8.9%) | 2 / 3 / 5 | 6 / 10 / 12 | 0–91.8% |
| 40–<80 | 9,520 | 874 (9.2%, 95% CI 8.6%–9.8%) | 3 / 4 / 6 | 7 / 10 / 13 | 0–90.8% |
| 80–<120 | 1,491 | 244 (16.4%, 95% CI 14.5%–18.3%) | 3 / 5 / 6 | 6 / 9 / 12 | 0–83.6% |
| 120+ | 18 | 1 (5.6%, 95% CI 0.1%–27.3%) | 3 / 3 / 3 | 9 / 9 / 9 | 0–94.4% |

The 200-sentence column gives bounds across all assigned typists. Zero had 200 observed sentences. All 15,080 without a recorded clean-only suggestion could still have received one before 200, or could all have continued waiting. Only one person at 120+ WPM received a clean-only suggestion in the records.

**Population quartiles, including those still waiting.** Each entry is a lower bound with an unbounded upper endpoint. The number of observed clean sentences varied by typist, so the bounds differ on the clean-sentence clock even though the typed-sentence follow-up was capped at 15.

| Typist WPM | Clean sentences, Q1 / median / Q3 | All sentences typed, Q1 / median / Q3 |
| --- | --- | --- |
| All | ≥1 / ≥3 / ≥5 | ≥16 / ≥16 / ≥16 |
| <40 | ≥1 / ≥2 / ≥4 | ≥16 / ≥16 / ≥16 |
| 40–<80 | ≥1 / ≥3 / ≥6 | ≥16 / ≥16 / ≥16 |
| 80–<120 | ≥3 / ≥5 / ≥8 | ≥16 / ≥16 / ≥16 |
| 120+ | ≥3 / ≥6 / ≥10 | ≥16 / ≥16 / ≥16 |

## Timing bias and later predictions

**C1.** The 299,466 matched validation intervals cover 24.6% of the 1,218,151 added timings. The rest had no eligible clean, same-pair reference in the opposite fold. The correction brought the pooled effect close to zero. In the 80–<120 WPM band, it raised the mean effect from +1.50% to +2.80%. All three pre-set speed bands had at least 100 matched typists. Brackets give 95% typist-bootstrap intervals.

| Typist WPM | Matched typists | Matched intervals | Before adjustment | After adjustment | C1 check |
| --- | ---: | ---: | --- | --- | --- |
| All | 11,051 | 299,466 | +1.43% [+1.09%, +1.76%] | +0.16% [−0.17%, +0.48%] | Pass, ±2% |
| <40 | 3,162 | 74,792 | +1.64% [+0.96%, +2.38%] | −1.22% [−1.87%, −0.50%] | Pass, ±3% |
| 40–<80 | 6,715 | 190,033 | +1.34% [+0.94%, +1.76%] | +0.38% [−0.02%, +0.80%] | Pass, ±3% |
| 80–<120 | 1,161 | 34,400 | +1.50% [+0.73%, +2.27%] | +2.80% [+2.00%, +3.57%] | **Fail, ±3%** |
| 120+ | 13 | 241 | −7.36% [−13.66%, −0.67%] | −4.98% [−11.37%, +1.84%] | Descriptive |

**C2.** Both histories were scored on the same 14,065 later pair targets from 4,195 typists. The clean-only mean and denominator reproduced the published L5 validation result. The paired column is augmented minus clean. Negative values favour augmented evidence. Units are natural-log milliseconds.

| Typist WPM | Scored typists | Typist–pair targets | Clean MAE [95% CI] | Augmented MAE [95% CI] | Paired change [95% CI] |
| --- | ---: | ---: | --- | --- | --- |
| All | 4,195 | 14,065 | 0.20602 [0.20219, 0.21041] | 0.20166 [0.19787, 0.20597] | −0.00436 [−0.00548, −0.00324] |
| <40 | 842 | 2,381 | 0.22013 [0.20946, 0.23099] | 0.21612 [0.20579, 0.22641] | −0.00400 [−0.00711, −0.00087] |
| 40–<80 | 2,573 | 8,521 | 0.20408 [0.19897, 0.20963] | 0.19967 [0.19461, 0.20511] | −0.00441 [−0.00580, −0.00294] |
| 80–<120 | 770 | 3,108 | 0.19724 [0.18822, 0.20658] | 0.19261 [0.18345, 0.20187] | −0.00463 [−0.00662, −0.00262] |
| 120+ | 10 | 55 | 0.19622 [0.14952, 0.24755] | 0.19382 [0.14474, 0.24538] | −0.00240 [−0.00948, +0.00444] |

## How much sooner the candidate issued

| First-issue measure, all assigned | Clean only | With corrected sentences |
| --- | --- | --- |
| Issued in available records, exact 95% CI | 1,579 / 16,659 · 9.5% [9.0%, 9.9%] | 4,591 / 16,659 · 27.6% [26.9%, 28.2%] |
| All typed among observed recipients, Q1 / median / Q3 | 6 / 10 / 13 | 6 / 9 / 12 |
| Population median, all typed | At least 16, no upper bound | At least 16, no upper bound |
| Share issued by 40, possible range | 9.5%–100% | 27.6%–100% |
| Still unresolved at 40 | 15,080 | 12,068 |

Within the available records the paired increase was **18.1 percentage points** [17.5, 18.7], a **190.8% relative increase** in observed issuance. Extending to 40 allows relative changes from −72.4% to +955.0%, including zero. The conditional medians of 10 and 9 describe different recipient groups. Neither the pre-set 25% population-median drop nor the 20% relative rise at sentence 40 can be established.

## Sources and learned offsets

| Source | Assigned | With replayed trials | Trials | Clean sentences / intervals | Exact corrected / contributing sentences | Added intervals |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Original acquisition, train | 1,400 | 1,332 | 19,980 | 4,154 / 83,841 | 5,100 / 5,098 | 101,468 |
| Additional archive train | 133,275 | 131,903 | 1,978,545 | 387,814 / 7,850,046 | 497,635 / 497,438 | 9,857,981 |
| Archive validation | 16,659 | 16,465 | 246,975 | 48,503 / 984,094 | 61,509 / 61,490 | 1,218,151 |

The original train roster had 50 unsupported keyboards or layouts, screened before opening keystroke files. Of the 1,350 files opened, 18 were unreadable. The archive supplied 528 train shards and 66 validation shards. The 1,400 original train assignments were counted once, and the 300 original validation assignments were excluded from offset fitting. The 16,659-person validation roster was disjoint from the original acquisition and every fitting typist. The study opened zero test rosters, shards or keystroke files. L5 used its shipped table from the full archive's 134,975 train assignments.

A total of 89,282 training typists supplied 2,448,746 matched intervals for the offsets. The table gives log milliseconds to subtract from a retained interval. All three offsets for sentences typed at 80+ WPM are negative, so those timings were adjusted upwards. The JSON carries full precision and cell counts.

| Completed sentence WPM | 3–4 strokes | 5–9 strokes | 10+ strokes |
| --- | ---: | ---: | ---: |
| <40 | +0.036771 | +0.024426 | +0.035077 |
| 40–<80 | +0.020867 | +0.001768 | +0.011941 |
| 80+ | −0.003296 | −0.028487 | −0.026022 |

## Limitations

- Aalto is a short transcription study. It records no sustained General-practice behaviour, later visits or practice benefit. Replay measures when evidence could first support a suggestion after a submission. In the app the history is read from saved blocks.
- Physical QWERTY comes from Aalto keyboard and layout metadata. The event log cannot verify the browser's physical-key detection, run quality flags, composition, selection or hardware repeat. C1 measures typists with a clean reference and C2 measures typists with clean repeats in both halves. These results have limited reach for people with little clean evidence.

## Docs notes

- **README and product docs.** Keep the existing clean-submitted General/assessment rule. The observed four-clean-sentence median describes early recipients only. The evidence does not support telling most typists at a given speed to expect a suggestion within that many passages.
- **Design guidance.** U5 requires no interaction, layout or visual-language update. The research decision ends at this report.

## Decision protocol

U5 tests one candidate against the shipped clean-copy evidence and the shipped L5 model. All three gates must pass for the candidate to advance. Commit `fc21a21` froze the design before fitting or scoring validation. Commit `c2eb83a` records the analysis implementation and `d28bde1` adds the direct TypeScript parity check.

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

## Measurement

The analysis ranks measurable clean and fully corrected sections separately by SHA-256 of `42:fold:{participant}:{section}` and alternates each group between two folds. Each retained interval uses the opposite fold's mean log time for its intended pair and typist. With just one clean section, all corrected sections can use that disjoint reference. The C1 effect is `100 × expm1(mean typist residual)`. Its percentile interval resamples matched typists 2,000 times at seed 42. Every retained interval can inform coaching, including intervals without a clean reference for C1. [A2 design](eligibility-v2-report.md)

For C2, split each person's complete trial sequence at `floor(trial count / 2)`. Fit both personal histories on the earlier half. Score each against the later clean pair mean wherever both halves have at least two **clean** timings for the pair. Average absolute errors over common pairs, then equally over typists. Resample paired within-typist differences 2,000 times at B4's seed 20261124. The upper endpoint uses the 97.5th percentile. [L5 later-timing replay](../coach/replay.py)

For readiness, L5 evaluates the corpus pair frequencies, minimum count and posterior gap at each eligible prefix. Each fit check predicts a sentence from up to 200 earlier eligible sentences and compares each observed pair mean with its inclusive 80% prediction interval. The first evidence sentence has no fit check. Only the last 20 checked sentences contribute, with one check per distinct pair. Once eight sentences have checks, coverage below 70% suspends suggestions. A clean sentence with an empty pair map can occupy history but contributes zero checks. Each arm checks its own evidence stream. [Browser implementation](../../typing-app/client/src/coach.ts)

The time-to-issue tables use the inverse empirical distribution (nearest-rank quartiles). An observed event fixes both endpoints. For anyone still waiting, the earliest possible issue is the next typed sentence, or the next clean sentence on the clean-only clock. The latest possible issue is unbounded. The quartiles of those endpoints bound the population quartiles. At each horizon, the share still waiting lies between known non-issuers and everyone except known issuers. These bounds describe missing follow-up. The 95% intervals for observed proportions describe sampling uncertainty.

## Reproduction

From this worktree in Ubuntu WSL, use the original checkout's pinned environment. Run the two stages in order. Both data directories are inputs. Only the worktree receives output.

```sh
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
py=/mnt/c/Users/Owenc/Documents/GitHub/TypeForge/.venv/bin/python
subset=/mnt/c/Users/Owenc/Documents/GitHub/TypeForge/ml/data
archive=/home/owenc/typeforge-data/aalto-136m
mkdir -p artifacts/U5
"$py" -B -m ml.analysis.corrections_v3 "$subset" "$archive" artifacts/U5/train-fit.json --processes 2
"$py" -B -m ml.analysis.corrections_v3_validation "$subset" "$archive" artifacts/U5/train-fit.json ml/analysis/corrections_v3.json
"$py" -B -m unittest discover -s ml/tests
```

The JSON records the SHA-256 of each input manifest, both development rosters, the byte-verified shard lists, the opened historical members, the WPM metadata, the validation table and the shipped model. List hashes cover sorted lines of `name<TAB>sha256<LF>`. Each manifest pins the individual files. The offset digest covers the nine little-endian binary64 values in speed-row order. Elapsed times and the digest of the timed training receipt are specific to a run. [Full-archive inventory and data attribution](../full_archive/REPORT.md)

## Verification

The full `ml/tests` suite passed all 82 tests, including 11 U5 tests. One runs the existing TypeScript `evaluateCoach` under Node and compares all 225 synthetic prefixes with Python. The selected pair, checked sentences, pair checks, checks inside range and fit suspension agree at every prefix, including warm-up, suspension, recovery, empty evidence and eviction past 200 sentences. A second test compares clean and augmented later-timing errors with the original Python L5 replay. An initial run had three synthetic source-pin errors when the research code shared a helper with the registered scorer. Restoring the original scorer resolved them. Both the scorer and dataset builder match their original Git contents.

The two-process training run took 442.95 seconds and validation took 101.15 seconds, totalling 9 minutes 4.10 seconds. A separate serial pass took 980.68 seconds and reproduced every fitted offset, source digest and count exactly. The pinned environment reported Python 3.14.4, NumPy 2.5.3 and scikit-learn 1.9.1.

In `typing-app/client`, `npm ci --no-audit --no-fund` and `npm run check` completed. The client suite reported 275 passed, seven skipped and zero failed, followed by successful typecheck and production build. U5 changes no browser code or visual states, so it has no browser suite or screenshot manifest. The ML suite's registered-scorer tests use temporary synthetic files.
