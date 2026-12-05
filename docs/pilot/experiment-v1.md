# Does practising my slow pair help?

Progress offers the optional experiment when it can match two of your slow pairs. Its invitation names the pairs and explains the time commitment. Opening the invitation leaves the decision to you. **Start the experiment** opts you in.

Both pairs must meet Suggested’s confidence threshold, have a Pair drill and have fresh text for both checks. The measurement bank covers 25 pairs. Each has two separate forms with at least 30 target occurrences per form. TypeForge chooses the unused pairs with the closest estimated gaps among combinations that share no letter. For example, practising `th` in “the” also practises `he`, so those two pairs cannot form a round. Alphabetical order settles ties. A paused fit check or an undetected physical QWERTY keyboard prevents entry. Speeds outside the model’s training range carry an extrapolation note.

The typist measures both pairs on fresh text. Only after a complete baseline can they reveal the fair coin flip that assigns practice. Each practice day takes two 30-second Pair blocks including the warm-up. Five days can be spread across eight local calendar days, counting the baseline day as day one. Suggested sets both pairs aside during the round. The result counts ordinary typing for each pair and separately counts measured timings of the held-back pair that occurred during assigned practice, including warm-ups and extra blocks. A drill aimed directly at the held-back pair is recorded as a deviation.

Follow-up uses the opposite form for each pair. It opens 24 hours after the last block on the fifth completed practice day and stays open for 48 hours. With missed days it opens at local midnight on day nine for the same 48 hours. Later checks remain available and carry a late flag. Dates use the device’s local calendar. The 24- and 48-hour waits use elapsed hours.

Each check alternates passages. Previously typed text is removed across the whole saved history, including unfinished and cancelled checks. Clean, submitted sentences supply timings. Each pair includes the whole sentence that takes it to 20, then stops accumulating. The run ends when both reach 20, active typing reaches 15 minutes or the passages run out. A flagged or non-QWERTY check contributes zero timings. A short or invalid baseline closes the round with an incomplete result and keeps the allocation concealed.

## What the result measures

The first check uses unmarked sentences and a single progress bar for the whole check. You can pause and resume. **Flip the coin** reveals the assignment after your first check is saved. The practice screen shows today’s two blocks, completed days and the deadline. Practice offers a notice when there is an assigned block or second check due. Sessions identifies experiment checks by round and before or after. They stay out of ordinary speed trends and the coach’s evidence.

The result leads with how much the practised pair changed compared with the held-back pair. A zero-centred bar shows the estimate and its likely range. The two-line chart and **Time values** compare first and second check timings. **Round details** gives the counts, practice days, ordinary and incidental exposures, overall WPM and recorded deviations. An incomplete check explains what was missing and omits the headline estimate and range.

**One round is a hint.** From two completed rounds you can see individual estimates and their average. A pooled verdict requires at least six completed rounds and can still be unclear. The comparison applies to these pairs and this typist.

The primary contrast is the change in mean log interval for the practised pair minus the change for the held-back pair. A negative value favours practice. Convert it to percentage shortening with `100 × (1 − exp(D))`. The round interval resamples whole sentences independently within each of the four cells 10,000 times. A two-sided exact sign-flip test combines the unweighted contrasts from completed rounds. Six rounds is the earliest this test can reach 0.05. Missed practice and late follow-up remain visible alongside the original allocation.

Compared with the draft preregistration, the app adds the shared-letter exclusion to gap matching, enrols one matched set at a time, allows flexible practice days and uses whole-sentence aggregates including the crossing sentence. The exact count can exceed 20. The app adds a sentence-bootstrap interval for each round. The preregistration’s untreated extra visit and volunteer group analysis belong to the study design. Overall WPM change is descriptive. Saved first-attempt pair evidence covers attributable contiguous attempts and can be trimmed. It cannot recover the denominator of all attempted occurrences after ambiguous edits, so the app omits the pair accuracy contrast. [Draft preregistration](preregistration.md)

## Storage and replay

**Your experiment data** offers a local JSON export and deletion. You can cancel an open round. The pairs can be matched again if you have yet to type any check text. Once typing starts they stay used. Deleting all experiment data removes the rounds and checks and keeps completed practice blocks as ordinary practice records.

The screen constructs `createExperiment` with the shipped `measurementForms(pair)` and `measurementBankVersion` in `experiment-context.ts`. The default drill provider uses the Pair bank. `CoachInput` takes the current `readCoach()` readout, its `loadCoachModel()` table and detected physical-QWERTY status.

Availability counts start with all currently flagged pairs. `withMeasurement` counts those with both forms, and `withDrill` counts those that also have a Pair bank. `alreadyUsed` counts all flagged pairs used earlier. `qualifying` counts the unused pairs with both kinds of text. With at least two such pairs, `no-disjoint-pairs` means every possible combination shares a letter.

| Call | Use |
| --- | --- |
| `experimentState(coach, now)` | Read availability and its counts, the due stage, practice totals, window, or the latest and pooled results. The result’s `next` describes re-entry. |
| `startRound(coach, {optIn: true, now})` | On explicit opt-in, capture the match, versions, forms and a cryptographically generated seed. Keep the returned round ID. |
| `planCheck(id, role, at)` | Get the stable ordered plan and next passage, or the remaining opportunity count for each pair when coverage is short. |
| `savePassage(id, role, checkpoint, at, previous?)` | Save the first accepted key as unfinished. Replace that exact checkpoint as the passage advances. After a reload, continue at the returned next passage. Committed passages are immutable. |
| `checkProgress(plan, savedPassages, liveMs?)` | Report counts, active time, next passage and stop reason. Each checkpoint’s active milliseconds and attempt counters cover that passage only. Keep time spent away from the keyboard out of the clock. |
| `recordCheck(id, role, at, finish?)` | Save one tagged assessment and its round transition atomically. Supply any final layout or quality flags, and any trailing active time when the clock stops on an empty passage. |
| `revealAllocation(id, at)` | After a complete baseline, return the assignment and reveal time. Reloads and retries retain both. |
| `recordPractice(id, result)` | Save or tag the ordinary completed manual Pair result. Its day number is the baseline-relative calendar day, 1–8. Repeating the same result ID counts once. |
| `suggestedExclusions(now)` | Return both reserved pairs throughout the open round. |
| `cancelRound(id, at)` | Save the cancellation stage and time. A cancelled round releases its pair names only if no passage was typed. Withdrawing a completed round also removes it from pooling. |
| `exportExperiment(at)`, `deleteExperiment()` | Export relative times and pseudonymous evidence locally, or remove all rounds and checks and strip the tags from ordinary practice blocks. |

Pass UTC ISO timestamps for events and use the returned local-day keys for wording. For a checkpoint, `startedAt` is the first input time and `at` is the save time. Read completed sentences from `TypingEngine.submittedSummaries`, layout from `keyboardLayout`, and run flags and attempt counters from `snapshot()`. Save partial input as an unfinished sentence. It consumes its passage even when it supplies zero clean timings. A failed write leaves the previous transaction intact. The existing storage invalidation subscription tells an open tab to reread state.

`roundOutcome(exportedRound)` and `pooledOutcome(roundOutcomes)` are pure. `replayExperiment(JSON.parse(json))` recomputes both from the exported evidence. A missing or unusable cell produces null estimates. With four nonempty cells and fewer than 20 timings in any cell, descriptive estimates are retained with an incomplete verdict and omitted from pooling. The 64-bit SplitMix64 streams independently choose forms, passage order, assignment and bootstrap draws. The seed enters the public export only after allocation is revealed.

The exported round and its outcome expose ordinary counts by pair in `exposures.timings` and the total measured during assigned practice in `exposures.incidentalHeldBackTimings`. Each exported practice block also has its own `heldBackTimings`. These counts use the saved aggregates of clean, submitted sentences. An earlier v1 block can recover its figure from its saved Pair result. If that result is unavailable, its count and the round total are null. A measured zero is preserved. Exposure is descriptive and leaves the primary contrast and its interval unchanged.

## Verification

From `typing-app/client`, run `npm run check`. The `experiment.mjs` browser suite exercises isolated IndexedDB, migrations, concurrent tabs, interrupted writes, the schedule, export replay and deletion. The `experiment-screens.mjs` suite drives the invitation, checks, coin reveal, practice, recovery and results. Set `U9_SCREENS` to a directory to save its screen matrix. [Browser commands](../verification.md#run-the-browser-suites) · [Original storage checks](U8-check.txt)
