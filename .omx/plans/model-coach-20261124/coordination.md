# Coordination record: model-coach phase

Run `run_0e7c9914d0b7`. Integration branch `feature/daily-practice`, fast-forwarded to `origin/main` (`9b2a660`), plan commit `6ce7e02`. Every worker: Codex `gpt-6.2-astra`, effort `max` (as Owen asked), Orca child worktree based on `6ce7e02`.

| Task | Orca task | Dispatch | Worktree | Port | Status |
| --- | --- | --- | --- | --- | --- |
| A1 ML package | task_a31573af295b | ctx_29f9c1290eec | tf-ml-package | none | merged `4647361`, released |
| A2 Eligibility v2 | task_8ad8a0ad1416 | ctx_f01ea5522e93 | tf-eligibility-v2 | none | merged `dd8f511`, released |
| A3 Banks v2 | task_21e3896acb82 | ctx_7d2ef6c21875 | tf-corpus-v2 | none | merged `e368808`, released |
| A4 P3 fixes | task_e4aa32b4ad6c (+ follow-up task_d4038d3a8a2d) | ctx_c715b5f40c42, ctx_e4392aed43d8 | tf-p3-fixes | 5341 | merged `38ef2e7` and `48e605c`, released |
| A5 Docs and archive | task_ea9056268472 | ctx_97d6b3cf822b | tf-docs-archive | 5342 | merged `45d287b`, released |
| A6 Lab monitoring | task_c9541edd1a94 | ctx_147176221fa3 | tf-lab-monitoring | 5343 | stopped under D9, released |
| A7 Pilot design | task_40d788fa6bad | ctx_4568829433ef | tf-pilot-design | none | merged `0a90c53`, released |
| A8 Full archive | task_fcab7828747b | ctx_2a767ea5a907 | tf-full-archive | none | merged `60637d1`, released |
| A9 Cross-browser | task_aa1e5a4caecd | ctx_8a087a9119cb | tf-cross-browser | 5344 | merged `86eaa0e`, released |
| B3 Datasets | task_42fe9e205137 | ctx_fe1a1418d232 | tf-dataset-v2 | none | merged `adde405`, released |
| B4 Coach model | task_29999e85584d (+ amendments task_9fcea6edb22a) | ctx_d6b50b445b79, ctx_5c99c705d037 | tf-coach-model | none | merged `f0c03e4`; amendments merged `2932a6a`; released |
| B5 Review | task_b2ac7dccfa91 (+ re-check task_abfa65f91ab6) | ctx_fabcc23c2631, ctx_305a74c624df (duplicate), ctx_323a6ba3fd5d | tf-coach-review | none | merged `6727295`; re-check APPROVE merged `613b4c6`; released |
| B7 Banks in app | task_be02b4a60a14 (+ cap task_42b924e407f4) | ctx_ab049b665909, ctx_6e791ca0a4b1 | tf-banks-v2 | 5345 | merged `fcac88f`, released |
| B6 Fresh test | task_19f360de9685 | ctx_c5537bb4ee88 | tf-fresh-test | none | PASS; merged `9817d02`; released |
| C1a Coach model in browser | task_8623714a5833 | ctx_43b8a35c56d3 | tf-coach-browser | none | merged `3e7cdcc` (report dropped `b407182`); released |
| C1b Coach in the app | task_03ad76eb648c | ctx_910d5440cbd9 | tf-coach-app | 5346 | merged `aa86bb6` (`d099b52`) and follow-up `8cfc98a` (`9c216f4`); released |
| D Docs, verification, PR draft | task_d59daa3f7000 | ctx_274dcaf802a6 | tf-final | 5347 | merged `7c80458` (`7700d92`, `ecdcfd1`); released |
| E1 Old timed-out Suggested blocks | task_66487fc2e081 | ctx_aafcba852e0d | tf-e1 | 5348 | merged `6da24bf` (`e73557c`); released |
| E2 Detect QWERTY | task_5646b5352103 | ctx_0fddce5cc04a | tf-e2 | 5349 | merged `017bcec` (`297a115`, `af41398`, `f747350`, `ff71e2b`); released |
| C1c Fit-check calibration | task_8ff87f1e628b | ctx_729ffefb22e7 | tf-fit-check | none | merged `0acb9d5`; released |

## Integration order

A4 first (A9 depends on it), then A6 (both touch `app.ts`), A1, A2, A3, A7, A8 in arrival order, A5 last among docs changes because it deletes the receipts and rewrites links. Each branch is reviewed before merging: diff scope against the brief's owned paths, the worker's checks rerun where cheap, UI screenshots reviewed by the coordinator.

## Log

- 24 Nov: run, tasks and eight workers started.
- 24 Nov: Owen questioned DVC. Dropped from A1 (`msg_2ff62e4f119c` to `ctx_29f9c1290eec`): no DVC files or references; the module split, data-dir parameter, tests and byte-identity proof stay. The A1 brief file keeps its original text as the dispatched record; this message supersedes its DVC items.
- 24 Nov: found A2, A3, A4, A5, A6, A7 and A8 idle at an empty Codex prompt with zero tokens: their task text never reached the agent despite `ready` receipts (`input_accepted`, activity idle). Only A1 had started. Resent each task once as a self-contained message pointing at its brief, with its task, dispatch and terminal IDs and the lean changes (A2 `msg_8418d28ce6dd`, A3 `msg_83ca9bf86d91`, A4 `msg_aaee0205579a`, A5 `msg_8c64c87de80f`, A7 `msg_d95ee8c9e946`, A8 `msg_74d3b8f46355`). All six then showed activity `working`.
- 24 Nov: Owen asked to keep the project lean (plan D9). A6 stopped before it started (`worker-stop`, terminal closed); monitoring moves into C1. Scope trims for A3, A5 and A7 are in their messages. Lesson for later starts: check `worker-read` shortly after `worker-start`, because a `ready` receipt does not prove the agent received its task.
- 24 Nov, A1 question `msg_ff58ed39c1c4`: refactored and original trainers match at one OpenBLAS thread (config a06e6eec...), but the published 83f562c4... depends on thread count. Approved one `train` at 16 threads with affinity capped to six cores, then the published evaluation only if the hash matches; otherwise stop, since the one-thread equality proves the refactor. Fresh timings may differ. Record the thread-count dependence in the README.
- 24 Nov, A5 question `msg_fbfa86dd6e83`: `tests/coach-plan.test.ts` and `tests/coach-policy.test.ts` read archived receipts at runtime. Approved moving only the asserted data into `tests/fixtures/` with unchanged assertions, plus a repo-wide grep for other runtime references.
- 24 Nov, merged after review: A5 `45d287b` (screenshots reviewed), A1 `4647361` (all published hashes reproduce at 16 OpenBLAS threads), A7 `0a90c53`, A4 `38ef2e7` (fix traced: the fallback selects General for the current block only; the next block re-reads the Suggested choice from the URL), A2 `dd8f511`, A8 `60637d1` (split manifest holds hashes and counts only, no IDs), A3 `e368808` (tone reviewed from random samples of both banks), A4 follow-up `48e605c` (dispatch `ctx_e4392aed43d8`: race and fallback phases now assert the new first-key contract). Checks on the merged branch: client 236/236 with typecheck and build; `ml/tests` 42/42; `ml.full_archive.test_ingest` passes.
- 24 Nov: A9 started from `38ef2e7` (dispatch `ctx_8a087a9119cb`, terminal `term_ccc22c45-972e-413f-a9b6-19e262c4d4f8`, worktree `tf-cross-browser`). Self-contained additions sent (`msg_8ba128480660`): configurable port, leave race/fallback alone, matching browser builds. `worker-read` confirmed it working.
- 24 Nov: A2 kept the clean-copy rule (D2 revised), which the browser engine already applies (`engine.ts`: any wrong character flags `incorrect`, any Backspace or non-tail edit flags `edited`, and either discards the sentence's pairs). B1 merged into B3, B2 dropped, engine parity moved to C2 (D11). A8's coverage ends near 150 WPM, against Owen's 190 (D10).
- 24 Nov: `ml/corpus/test_banks.py` raises `SystemExit` without the cached source export, aborting the runner instead of skipping; fix assigned to B7. B7 starts after A9 merges, because both edit `tests/browser/coach-app.mjs` and B7 is off the critical path.
- 24 Nov: released A1, A2, A3, A4, A5, A6, A7 and A8 workers. Phase A worktrees remain on disk until Owen's review.
- 24 Nov: B3 and B4 started from `245c9fb`. Both sat at a blank prompt with zero tokens again. Resent as self-contained messages (B3 `msg_4d23be258f91`, B4 `msg_16f91e376a93`). B4 picked its message up; B3 needed a typed nudge (`orca terminal send ... --enter`) before it read its mail. Both working.
- 24 Nov: B3 merged (`adde405`) after review: only train and validation shards are read; two builds byte-identical; the 1,700 historical typists reproduce 100,906 intervals; 44/44 Python tests. Train 7.95M intervals over 93,478 typists (median 42), validation 0.98M over 11,500; fastest typist with a clean interval 152.6 WPM; 120+ WPM band has 120 train and 17 validation typists. Paths and SHA256s sent to B4 (`msg_a49c3eea1153`); B3 released.
- 24 Nov: A9 merged (`86eaa0e`) after review. The native flow, the real coach suite and the P3 cases pass in Chromium 157 (Windows), Firefox 156 and WebKit 26.6. Firefox and WebKit ran as Linux builds under WSL because Windows Application Control blocks their Windows builds. Two fixes, each red then green: the baseline count stays readable if its progress widget fails to load, and cancelling an IndexedDB read that has already finished no longer throws. Open observation: Firefox's first coach run failed at 84/86. After a flagged Suggested block, opening Suggested with `duration=60&qwerty=1` showed General without the "use 30 s" action. It did not recur in a diagnostic replay or an uninstrumented rerun, both 120/120, so the cause is unconfirmed. Real Safari, iOS, screen readers and IMEs remain unverified. Checks on the merge: client 236/236 with typecheck and build; Chromium coach suite 120/120.
- 24 Nov: B4 merged (`f0c03e4`). It selected L5. On 4,195 scored validation typists, L5 MAE is 0.206 log ms, against 0.290 for L1, 0.227 for L2 and 0.225 for L3. Its paired gain over L1 is 0.0841 [0.0799, 0.0883] and over L2 0.0206 [0.0184, 0.0229]; nominal 80% ranges cover 82.3%. The coach issued 478 suggestions with 100 checkable and 76 hits; only 13 of 1,007 typists got the same pair in both halves. D10: restricting the speed fit below 100 WPM costs 0.0011 log ms for 100+ typists. D2: corrected-sentence intervals gain 0.0036, below the 0.020 threshold, so the fresh test keeps clean copy. `ml/coach/PREREG.md` is frozen (SHA256 `b02c11ba...`, verified). The scorer reads only `ml/corpus/pair_frequencies.json` from the corpus (LF SHA256 `73053fe7...`, verified, including `candidate_pairs`). Python 55/55 on the merge. The B4 worker stays open until B5's verdict, since B4 is best placed to make any required change.
- 24 Nov: B7 decision. v2 sentences are capped at 49 characters, because the active line wraps at any character (`style.css:129`). In the 960px column, SF Mono and DejaVu Sans Mono fit about 49 characters, Cascadia Mono 50 and Consolas 54. A longer sentence splits a word, which puts the reading pause inside a letter pair. v2 had 71 of 292 practice and 79 of 600 assessment sentences over 49 characters. B7 rebuilds the banks with A3's builder and keeps `pair_frequencies.json` byte-identical. A pair that loses coverage may go up to 53 characters, and anything beyond that is my decision. v1 stays as it is: 4 of 120 prompts exceed 50 characters, and the coach pins v1.
- 24 Nov: B5 and B7 started from `b57976e`. Each got a self-contained task message right after `worker-start` (B5 `msg_7365a780e0eb`; B7 `msg_643efd620c27`, which carries the B7 additions), and both began without a nudge. Released A9. Kept B4 open with `worker-keep-open`, since Orca can auto-release a finished worker.
- 24 Nov, B7 status `msg_2c61b532aa98`, before layout changes: the existing pair picker reaches all 100 pairs, but at 320 px its six-column popup runs 10 px past the right edge. Approved (`msg_e3ab1aae5a7b`): keep the control and use five columns only when six do not fit. B7's geometry shows Chromium on this machine fits 54 characters per line at 1440 (Consolas), not 50 as I had assumed for Cascadia Mono. The 49 cap stays for Menlo, SF Mono and DejaVu Sans Mono (about 49). v1's longest prompts (53) therefore fit on one line in Chrome on Windows. At 390 px the 68-character sentence took three lines with a clipped glyph; B7 reruns the check after the rebuild.
- 24 Nov: lesson about messages. When a worker's start text does arrive, a follow-up `send --to dispatch:<id> --type dispatch` does not reach it mid-task. Orca delivers mail only when the agent's turn ends, and a settled dispatch receives it as a follow-up task. B5 received my duplicate task message after its `worker_done` and closed it as a duplicate (`ctx_305a74c624df`). B7 finished its first pass before receiving the 49-character cap (`msg_643efd620c27`), which now runs as follow-up `ctx_6e791ca0a4b1`. Orca's two escalations about that follow-up (start unconfirmed) were false: B7's screen showed it working on the cap. From now on, everything a worker needs goes in its spec file before `worker-start`. A backup message goes only to a worker that `worker-read` shows still sitting at a blank prompt.
- 24 Nov: B5 merged (`6727295`). It reproduced L1, L5 and the paired gain with independent code (0.084076 [0.079928, 0.088314]), matched all 33,318 picks, and found no leakage. Verdict APPROVE WITH CHANGES: keep the fresh set sealed. Decisions in plan D12. All four changes are accepted. I decline one part: B5's call for a head-to-head trial against the current rule before C1 replaces it. Change 1, the driver, goes to B4 as a follow-up, with changes 2–4 in the same message. B5 re-checks before B6.
- 24 Nov: B7 first pass (`9fb0201`). v2 assessments draw from 600 shuffled sentences, and a retest excludes the earlier assessment's passages. Pair mode offers the 100 `candidate_pairs`; 86 retired pairs open General with the existing explanation. General and the current Suggested coach still run v1. The coach looks prompts up in both banks, which it needs to count v2 assessments. Checks: client 239/239, coach suite 120/120, typing flow 49/49, P3 9/9, corpus suite 8/8 with the cache, Python 55/55. Review notes: `corpusVersion` stays "1" and the prompt ID tells the banks apart, so assessment WPM may step once when the bank changes (an open risk, recorded). B7 raised the typing-area height for v2 (`--surface-lines` 5 and 7.25), which the capped banks may no longer need. I'll decide after the follow-up's screenshots.
- 25 Nov: B7's capped banks merged (`fcac88f`) after review. All assessment sentences are 49 characters or fewer. The practice bank (406 sentences) has two pair-only exceptions, `ec` at 51 and `ie` at 50 characters; the 49-character pool fell just short of three 480-character plans for those pairs. Desktop drills that contain them use 30px text. `pair_frequencies.json` is unchanged, and the builder now refuses to write a different one. Screenshots reviewed: in WSL Firefox with DejaVu Sans Mono, the `ec` sentence sits on one line; in Chromium, the 49-character assessment does too. The 320px picker shows five columns inside the screen, and at 390px passages take two lines. B7 dropped its larger v2 typing area; narrow v2 screens get 1ch of end padding so a trailing space cannot hang out of view. Checks on the merge: client 239/239 with typecheck and build, `ml/tests` OK, `ml/corpus` OK (7 skipped without the cache). Released.
- 25 Nov: B4's amendments merged (`2932a6a`). `ml/coach/PREREG.md` Git LF SHA256 `8acabf31...` (verified); driver and scorer at `493aee5`. The validation dry run reproduced B3's arrays byte for byte, every non-D2 metric and the fitted digest. The matched comparator scored 76/100 against 46/72 checkable hits. Tests 61/61. B5's re-check was sent and reopened as `ctx_323a6ba3fd5d`. B4's follow-up had already auto-released; messaging it again would reopen it.
- 25 Nov: C1 split (plan, phase C). C1a started from `d1b79e7`. It sat at a blank prompt with "0 in · 0 out" and stage `input_accepted`, and the backup message `msg_7e68a12e217e` got it working. B6's brief is written; B6 starts only after B5 approves.
- 25 Nov: B5's re-check approved (merged `613b4c6`). It reran the driver in validation mode: B3's arrays byte for byte, every non-D2 metric, the fitted digest and B4's output SHA256 `96ffdd2c...`. It also reproduced the comparator (46/72, 6/61) and the exact intervals, and confirmed that the decision text matches D12. Full `ml/tests` on the merge: 63/63. B6 started from `613b4c6` and picked up its task without a backup message.
- 25 Nov, C1a question `msg_713b40f97c4a`. (1) `app.ts:26` eagerly imports every generated JSON, so the 52,510-byte coach table landed in the General bundle. Approved: narrow that glob to `model.json` and `benchmark.json`, the only two files it reads. (2) Eligibility parity: 23/32 cases match, 7 are outside the engine interface, and 2 disagree. The engine keeps a sentence after a Backspace on an empty buffer (su/un) and after a Delete at the end of the text (sa/an/nd); A2 drops both. Decided: record them as explicit known-difference tests, not TODO tests, and leave `engine.ts` alone for now. Whether the engine should flag such no-op deletions is a C1b item. It is cheap only if the browser delivers them as edits. Model parity is 20/20.
- 25 Nov: B6 blocked before running (`msg_4b50961881eb`). Both WSL launches failed with `Wsl/Service/0x8007274c` before Python started, so the registered command ran zero times and the fresh set is unopened. The worktree check had passed: clean, registration hash matched, `493aee5` an ancestor. My own `wsl -e true` timed out the same way, though `wsl --list --running` shows Ubuntu up. Many `wsl.exe` sessions from 24 Nov are still open. A background probe is retrying for about 12 minutes. I will not run `wsl --shutdown` without Owen's agreement, because it would close every WSL session on the machine. B6 stays idle until WSL answers.
- 25 Nov: C1a done (`8a348d8`) and reviewed. The browser table (52,510 bytes, identical across two exports) carries the fitted digest `c813005b...`; its center and support match PREREG. `coach-model.ts` mirrors `update` and `suggestion` line for line. Parity: 20/20 decisions and 98/98 ranges match Python. The eligibility parity has 23 matched cases, 2 explicit known differences (a C1b decision) and 7 skipped as outside the engine interface. `app.ts` change: only the approved glob narrowing; General no longer bundles the table. Checks: client 288 passed and 7 skipped; Python 66/66. Its report sits in `artifacts/C1a.md`, which git does not ignore, so it was committed; I will drop it at merge so the branch keeps no worker reports. As said to Owen, the merge waits for B6. Released.
- 25 Nov: WSL is intermittent, not down. The probe failed seven times, then succeeded at 12:32:24, and my next check timed out again. The long-lived WSL sessions belong to Owen's agentmemory servers (started by Claude Code on 24 Nov) and to an unknown `/bin/bash` script under `/home/owenc` running since 14:00 on 24 Nov. None are my workers' leftovers, so I terminated nothing and did not restart WSL. B6 was told to go (`msg_f9cdcec6fa7a`) with up to 10 launch attempts 30 s apart, since a startup timeout never reaches Python. Once Python starts it must finish; a crash before the results JSON exists means report and wait, never rerun. Owen has been asked whether WSL may be restarted if this fails.
- 25 Nov: B6 passed (`msg_e592ab109185`, branch `ee22e2a`). It made one registered run, and 4,240 of 16,659 typists were scored. L1 minus L5 MAE was 0.08346 log ms (95% interval 0.07916 to 0.08775); the gate needed at least 800 typists and a lower bound above 0.020. L5's MAE was 0.2042, against 0.2877 for L1, 0.2258 for L2 and 0.2219 for Ridge. 80% coverage was 82.5%. On the descriptive coaching measure, L5 hit 79/111 and the matched reference 60/92. The fastest scored typist was 130 WPM.
  - `fresh.json` holds aggregates only. Every 5+ digit run is a hash or a decimal fraction, and the keys hold no IDs.
  - Merged `9817d02`. C1a was merged after it (`3e7cdcc`), and its committed `artifacts/C1a.md` was removed (`b407182`).
  - Checks after the merges: client 295 tests (288 passed, 7 skipped); Python 66/66 OK. B6 was released.
- 25 Nov: checked the facts C1b's brief depends on.
  - L5's 100 nonzero-frequency pairs are exactly `generated/manual-pairs-v2.json`'s 100, so every suggestion has a Pair-mode bank.
  - Training kept only QWERTY typists on full-size and laptop keyboards (`ml/dataset.py:101`), so C1b uses only results saved with `settings.qwerty` true.
  - IndexedDB `typeforge` is at version 3. The old coach's stores (`coachMembership`, `coachMetadata`) stay, unused.
  - Pair mode and old Suggested blocks are marked by `manualDrill` and `practiceFocus`, so the drill exclusion is a filter.
  - The `T` threshold is calibrated per D13; C1c also writes a parity fixture that C1b gets once C1c is done.
- 25 Nov: started C1b and C1c from `3e978de`.
  - C1b started blank (0 in · 0 out, 6 warnings), so I sent the backup dispatch `msg_63ef664da212`.
  - C1c stopped at Codex's "Hooks need review" screen (`msg_rest_aaf44aa9e1cd6dec15915030`), with a start deadline of 13:04:42Z. The two changed hooks belong to the understand-anything Codex plugin, which auto-updated to 2.9.8 at 12:54 when the workers started. Owen already has both hooks at `enabled = false` in `~/.codex/config.toml`, and only their recorded content hash changed.
  - Any answer on that screen may write to Owen's global Codex config, so I asked Owen instead of answering it. My recommendation is "Continue without trusting", which keeps them off. If the start times out, restart C1c once that is settled.
- 25 Nov 12:57Z: C1c's hooks screen was answered outside this session, and C1c then received its brief and started work. The understand-anything hooks are still `enabled = false` with unchanged hashes, so they stay off. C1b received the backup message and is surveying the code.
- 25 Nov: answered C1b's survey ask (`msg_fb25c882073b`) with an approval and changes (`msg_b3c77dbe9f3a`).
  - **Plan.** Remove about 810 lines outright and trim about 1,300 to 1,600 more in app.ts and the coach modules. Replace roughly 2,500 to 3,000 lines of superseded tests, and add 200 to 300 lines.
  - **Facts the decisions rest on.** The old finite Suggested never reached production: main (last commit 5 Oct) has no finite, policy or plan files and is still on IndexedDB version 2. Production records already carry per-sentence `{count, logSum}` pairs and `settings.qwerty`.
  - **Dropped:** C1b's proposed legacy timeout prefix rule, since unmarked old drills exist only in dev and preview browsers.
  - **Kept:** minimal reading of old finite results.
  - **Required:** a compatibility test with a main-shaped record.
  - **Screenshot review.**
    - The pair is shown in bold.
    - There is a separate line for the case with no evidence at all.
    - The fit line states its reference: "inside the model's 80% ranges".
    - The Lab lists only slower-than-expected gaps, and "Estimated speed" is renamed "Letter-pair speed".
    - A one-line source note sits under "Your typing".
    - At 390 the label no longer wraps onto a line starting with "·".
  - **Out of scope (C1b lists it as a risk).** At narrow widths the active line breaks inside words, so a reading pause can land inside a letter pair. This predates C1b.
  - **Rule 9.** Chromium fires `beforeinput` for both no-op deletions, but neither reaches `engine.edit`, so the engine stays as it is.
- 25 Nov: C1c done (`msg_6e99c1ecd068`, `a9633df`), reviewed and merged (`0acb9d5`).
  - **Code.** `sentence_checks` follows the brief: the first sentence is unchecked, the state comes from earlier clean sentences, `prediction` = expected + gap, and a check is inside when `|mean − prediction| ≤ RANGE_Z·sqrt(variance + sigma2/m)`. It read only pinned train and validation.
  - **Coverage.** Pooled coverage was 84.07% (585,221 of 696,076 checks, 9,851 typists).
  - **T = 0.70.** It is the 2nd percentile of coverage among the 803 typists with at least 8 checked sentences (P2 70.38%). It gates 15 of them (1.87%): 12 under 40 WPM, 3 at 40–80, none at 80+.
  - **Fast typists fit well.** Coverage was 86% at 100+ WPM, but only 7 typists at 120+ have at least 8 sentences, so Owen's fit is still unmeasured.
  - **Checks.** WSL was down again for the post-merge Python run. The merged `ml/` tree is byte-identical to C1c's tested branch (71/71), and client code is unchanged since the last client check.
  - **Next.** Sent C1b the confirmed T, the fixture merge and the parity test (`msg_9e8e8aa9ab14`, queued until its turn ends). Released C1c.
- 25 Nov: C1b done (`msg_798296288918`, `d099b52`). I reviewed it and merged it (`aa86bb6`).
  - **Shape of the change.** It is one commit on top of `0acb9d5`, touching only `typing-app/client/**`: 913 lines added and 7,143 deleted.
  - **Engine and corpus.** These changes only remove the finite-plan paths. Eligibility and pair recording are untouched.
  - **Schema.** It accepts `practiceFocus {pair, source: 'model'}` alongside the old baseline shape.
  - **`coach.ts` (89 lines) matches D13.**
    - Evidence is QWERTY results only. Any flagged result is skipped, `practiceFocus` and `manualDrill` are excluded, and pairs must have the `{count, logSum}` shape.
    - Decisions use the last 200 sentences.
    - The fit check covers the 20 latest sentences that have pairs. Each is predicted from up to 200 strictly earlier sentences, with a strict `< 0.70` cut-off once 8 have been checked.
    - The Lab lists only positive gaps with at least 2 timings.
  - **Reads.** `listResultsPage` reads both result partitions in merged order and skips finite records (`schemaId`).
  - **Screenshots.** All requested changes are present: the pair in bold, the label wrap fixed, a line for no saved timings, the QWERTY-required state, "inside the model's 80% ranges", "Letter-pair speed", the source note, and "why?" with the extrapolation note.
  - **My checks on integration.** `npm run check`: 208 tests, 201 passed, 7 skipped, build OK. Chromium coach real phase 34/34 (port 5361). P3 11/11 (port 5362).
  - **Follow-up sent** (`ctx_c5a3bb457b5e`). Below 8 checked sentences the Lab fit line reads as if the check were active, so it should say the check starts at 8 sentences.
  - **Still open, not in C1b's scope.** Below about 400 px the active line breaks inside words (break-all predates C1b), so a reading pause lands inside a letter pair. This affects evidence from narrow windows. It's a candidate follow-up for Owen to decide.
- 25 Nov: C1b follow-up done (`msg_89407b007426`, `9c216f4`; `ctx_c5a3bb457b5e`). Below 8 checked sentences the Lab adds "the check starts at 8 sentences"; tests cover 0, 7 and 8. Merged `8cfc98a`. On integration: 209 tests (202 passed, 7 skipped) and P3 11/11 (port 5362). P3's upgrade test opens a version-2 database with main-format assessment and General records, upgrades it to version 3, and asserts the Lab coach readout counts them ("of 2 pair checks across 1 sentence"). Old stores, history and exports survive. Released both C1b dispatches.
- 25 Nov: phase D brief (`D-docs-verify-pr.md`) covers plan D2 and D3 in one docs-only task.
  - **Docs.** Fix README line 3 (the "ten qualifying assessments" wording), add the coach model's result line, rewrite `docs/product.md`'s coach section, and add a model card section to `ml/README.md`.
  - **Verification.** Full runs in Chromium, Firefox and WebKit, plus Python.
  - **PR draft.** It goes in `artifacts/PR.md`; nothing is pushed.
  - **Untouched.** `docs/pilot/**` waits for Owen's trial choice (phase D1); D only lists stale statements there.
- 25 Nov: D done (`msg_0b4bb2aa0bf0`, docs `7700d92`; artifacts not committed). Reviewed and approved.
  - **Docs.**
    - The README describes Suggested as it now works and adds an L5 result line, with the interval and the trial caveat.
    - The `ml/README.md` model card covers data, filters, the registered result, fit-check calibration, use and limits.
    - The `docs/product.md` coach section is rewritten.
    - The Lab screenshot is retaken from the production build, with 12 natively typed General sentences.
  - **Verification on `8e92a86`.**
    - `npm ci` and `npm run check`: 202 passed, 7 skipped.
    - Python 71/71.
    - Coach real phase 34/34 in Chromium, Firefox and WebKit.
    - typing-flow 46/46 (49/49 with harness checks) in Chromium.
    - P3: 11/11 in Chromium; 10 passed and 1 skipped (a Chromium-only deletion-event case) in Firefox and WebKit.
  - **Stale Lab text found.** The Ridge limitations still say "historical baseline remains the coach" (`ml/export.py:29` → `benchmark.json:365`). `reportVersion` derives from `evaluation.json` and `artifactSha256` from `model.json`, so the text can be edited in both files without touching any hash.
  - **Follow-up sent** (reopened as `ctx_b82195e407fa`). Replace the text in both files with "these Ridge predictions do not choose practice pairs". Fix the stale comment at `app.ts:1128`. Drop the PR draft's obsolete risk sentence and restore the emoji its attribution line lost.
  - **Stale pilot docs** (`preregistration.md:9`, `power.md:54–55`) wait for Owen's trial decision.
- 25 Nov: D follow-up done (`msg_8fff3e872cc0`, `ecdcfd1`): the Ridge limitation now reads "these Ridge predictions do not choose practice pairs" in `ml/export.py` and `benchmark.json`, the stale comment is fixed, and the PR draft's obsolete risk sentence is removed with its footer emoji restored (bytes F0 9F A4 96). The first Python run had two `dataset_v2` commit-resolution errors (WSL interop); the agreed rerun passed 71/71, with both logs kept. Merged `7c80458`; the code tree is identical to D's tested tree; final `npm run check` on integration gave 202 passed and 7 skipped. Released D.
- **State, 25 Nov evening.** Phases B, C and D2/D3 are complete on `feature/daily-practice` (`7c80458`), and nothing is pushed. The PR draft is at `C:/Users/Owenc/orca/workspaces/TypeForge/tf-final/artifacts/PR.md` (uncommitted). Waiting on Owen:
  1. **Ship.** Push, open the PR and merge; merging to `main` deploys production.
  2. **Trial (phase D1).** Owen to pick a design; `docs/pilot/preregistration.md:9` and `power.md:54–55` are stale until then.
  3. **Narrow screens.** Whether to fix the active line breaking inside words before or after shipping.
  4. **`.omx` on `main`.** The branch tracks 83 `.omx/` process files; `main` has none and `origin/feature/daily-practice` has 62. By the D1 precedent (process receipts went to `archive/process-receipts-2026-11`), the recommendation is to untrack `.omx/` in a final commit before the push, keeping it on disk and in the archive branch. It stays tracked until then, because worker worktrees read briefs from it.
- 25 Nov: **Shipped.** Owen said "ship it now".
  - **`main` was already ahead of my local ref.** `git fetch` showed `origin/main` at `9b2a660` (PR #1, merged 19 Nov), not the stale local `main` (5 Oct). So production had run PR #1's finite-plan Suggested coach for six days, and the note "the old finite coach never shipped" was wrong.
  - **Release.** Pushed `7fbe31b` and opened PR #2, using a fresh description written against the real `main`. CI (`client` and `ml`, on both runs) and the Vercel preview passed. Merged as `6f9f117` (14:22Z). The production deployment `8060213166` succeeded, as did CI on `main`. `main`'s tree is identical to the tested `7fbe31b`.
  - **Live site checked.** It serves `app-D6ZICmxY.js`, which contains the new Ridge limitation and the fit-check text and no retired wording. All 8 asset references return 200, and every app page loads.
  - **`.omx` on `main`.** It already held 62 `.omx` files from PR #1; PR #2 added the 21 in this plan folder, for 83.
- 25 Nov: **Old Suggested blocks need excluding.** PR #1's Suggested ran a 12-prompt General plan with a 30 s cap. A block that timed out returned `engine.result()` with no marker, and `finish()` saved it, so today's coach counts it as General evidence. PR #1's plans used General's own prompts (`coach-plan.ts:109`), so prompt IDs alone cannot identify them. The fix is a prefix rule over the four plans (he, in, le, th; 12 IDs each). Started E1 for it.
- 25 Nov: E1 started (`ctx_aafcba852e0d`) and came up blank again ("0 in · 0 out", 3 warnings); sent the backup dispatch `msg_1b3b2788bb5b`.
- 25 Nov: Owen: "qwerty keyboard should be automatically detected or default ... having to select that is bad".
  - **What the declaration currently gates.** It defaults off, and an undeclared run is flagged `unsupported-layout`. The flag keeps the run out of Progress trends, Ridge predictions and coach evidence.
  - **Decision (D14).** Detect the keyboard per run from `event.code` versus `event.key` on letter keystrokes, instead of defaulting to QWERTY.
  - **Brief.** E2 is survey-first, owns the UI and docs, and must merge E1 before its final verification.
- 25 Nov: The E1 backup worked and E1 is working. E2 started (`ctx_0fddce5cc04a`) blank too; sent backup `msg_300f8910911f`. Every start this phase (C1b, D, E1, E2) has needed the backup.
- 25 Nov: E2 survey (`msg_6fe2fb787ed7`) approved with changes (`msg_1eeab90df1e8`).
  - **Plan.** The engine owns detection state. A mismatch partway through a run invalidates the timings, pairs and predictions of earlier sentences. A disqualified run cannot feed provisional history to the next run.
  - **Bug it found.** An undeclared assessment could anchor a Progress trend (`app.ts:1267`); fixing it is approved.
  - **Copy changed.** Old qwerty:false records are mostly QWERTY typists who never found the toggle, so the copy says "didn't count ... which TypeForge detects as you type" and never "wasn't on a physical QWERTY keyboard".
  - **Scope added:** `style.css` and `DESIGN.md`.
  - **Tooling note.** The first reply failed because PowerShell 5.1 splits a native argument at embedded double quotes. Use `--body-file` for any message that contains quotes.
- 25 Nov: E1 done (`msg_4e7ddbcb6a01`, `e73557c`).
  - **Exclusion.** An unmarked practice result whose saved prompt order is a prefix of a PR #1 plan yields no evidence.
  - **Gaps from the history reader.** The reader drops rows with obsolete pair formats, which could leave gaps. The coach therefore records each result's saved sentence array through the reader's predicate (the third argument of `every` and `filter`) and matches against that. P3 guards this coupling with a mixed-format PR #1 block.
  - **Effect.** Seeded old `in` blocks had moved the Lab from 63 pair checks across 3 sentences to 110 across 5. After the fix they are excluded.
  - **Results.** Unit tests 207 passed, 7 skipped. Coach real phase 35/35 in Chromium, Firefox and WebKit. P3 11/11 in Chromium.
  - **Merged** as `6da24bf`; `typing-app` is identical to E1's tested tree. Integration `npm run check`: 207 passed, 7 skipped. Released E1.
- 26 Nov: E2 done (`msg_2515ad2f6573`, `297a115`, on `107fbab`, so it includes E1).
  - **Results.**
    - Unit tests: 222 passed, 7 skipped.
    - Coach real phase: 54/54 in Chromium (Windows) and in Firefox and WebKit (Ubuntu, because Windows Code Integrity blocked the cached Firefox and WebKit DLLs).
    - P3: 11, 10 and 10 applicable cases.
    - typing-flow 49/49; SDK rail 45/45.
  - **Detection matches D14.** Every inserted letter must follow its own keydown with a matching code. Autocorrect, insertText and composition reject the run, as does a run with no letters. A late mismatch strips earlier sentences' timings and predictions.
  - **Screenshots reviewed.** The toggle is gone, the copy is present and nothing clips (E2 fixed a Firefox 390 px clip by letting ready-state hints grow).
  - **Follow-up sent.**
    - Curly apostrophes in the three new lines.
    - Lab with no evidence: "No pair checks yet" and "No saved timings yet." (D13: say only what was measured).
    - Non-QWERTY result predictions row: "Timing predictions need a physical QWERTY keyboard.".
    - Tighter README and product.md wording.
    - Dev-server fix: the dynamic JSON import with a `type` attribute in `coach-model.ts` failed under `npm run dev` since C1a. Fix with a lazy `coach-table.ts` wrapper that imports statically, as `corpus-v2.ts` does.
- 26 Nov: E2 follow-up done (`msg_f7600fb60149`).
  - **Commits.**
    - `af41398`: curly apostrophes; the Lab with no evidence reads "No pair checks yet" and "No saved timings yet."; the non-QWERTY predictions row reads "Timing predictions need a physical QWERTY keyboard.".
    - `f747350`: the exact doc replacements.
    - `ff71e2b`: `coach-table.ts` lazy wrapper for the dev server.
  - **Results.**
    - Unit tests: 222 passed, 7 skipped.
    - Coach real phase: 58/58 in all three browsers.
    - P3: 11/11 in Chromium.
    - Dev-server SDK: 46/46, with 676 model entries loaded.
    - The table is only in `coach-table-XNkoPn5S.js`, not in `app-RPy-0BfQ.js`.
  - **Merge.** Screenshots reviewed. Merged as `017bcec`; product files are identical to `ff71e2b`. The integration `npm run check` gave 222 passed and 7 skipped, and the build reproduced the same chunk hashes. Released E2.
- **State, 26 Nov.** E1 and E2 are on `feature/daily-practice` and not pushed. The next release needs Owen's OK; the PR #3 draft is in the coordinator scratchpad. Still open: narrow-screen word breaks, the `.omx` untrack, and the trial design.
