# Local verification

## Run the browser suites

Use Node.js 24 or newer in `typing-app/client`. Run `npm ci` and `npm run check` first. This runs the Node unit tests, checks TypeScript and builds the app into `dist`. The browser suites run separately. They start and stop their own loopback servers, create isolated browser contexts and use synthetic typing history. Some exercise the production preview. The component and experiment fixtures also use the Vite development server.

Set `PLAYWRIGHT_MODULE` to the absolute path of a local `playwright-core/index.mjs`. Use the matching Playwright Core CLI to install the binaries for Firefox and WebKit on a supported host. On Windows the Chromium runner selects installed Google Chrome when present. Set `BROWSER_PORT` to an available assigned port. Run the suites sequentially when sharing it. Give each engine its own output directory.

The following PowerShell commands run one engine. Set `BROWSER_ENGINE` to `chromium`, `firefox` or `webkit` for the corresponding run. On Linux use the same environment variables and Node entry points.

```powershell
$env:BROWSER_ENGINE = 'chromium'
$env:BROWSER_PORT = '5611'
$env:PLAYWRIGHT_MODULE = '<absolute path to playwright-core/index.mjs>'
$receipts = Join-Path $PWD ".playwright-mcp/$env:BROWSER_ENGINE"
foreach ($phase in 'real', 'stage', 'typing-flow') {
    $env:COACH_PHASE = $phase
    $env:COACH_OUT = Join-Path $receipts $phase
    node tests/browser/coach-app.mjs
    if ($LASTEXITCODE) { throw "Failed coach phase $phase" }
}
$env:COACH_OUT = Join-Path $receipts 'p3'
$suites = 'p3-regressions', 'drill-focus', 'real-text', 'focused-practice',
    'historical-pair-scope', 'observed-repairs', 'pair-insights', 'pattern-insights',
    'pair-journey', 'experiment', 'experiment-screens'
foreach ($suite in $suites) {
    node "tests/browser/$suite.mjs"
    if ($LASTEXITCODE) { throw "Failed suite $suite" }
}
```

`typing-flow.js` runs through the `typing-flow` phase and `practice-stage.mjs` through `stage`. The empty-delete regression and the real Chrome profile zoom checks are engine-specific. Record each suite’s passes, skips and failures alongside the engine, browser version and revision. Set `U9_SCREENS` to save the experiment’s 320, 390, 1280 and 1440px captures.

The supplemental Windows settings-rail proof uses installed Chrome. Set `SDK_PORT` and `SDK_SCRATCHPAD` (an existing writable directory) and run `node tests/browser/ui-sdk-agent.mjs`. Its companion `ui-sdk-cost.mjs` measures bundle sizes. Physical devices, manual screen readers and operating-system IMEs need separate evidence. [Browser fixtures](../typing-app/client/tests/browser/) · [Earlier dated checks below](#focused-practice-integration--30-november-2026)

## Daily practice integration · 5 December 2026

On `ab9205f`, `npm run check` passed 359 client tests, with the seven existing eligibility skips, then the TypeScript check and the production build. Every browser suite then ran in three engines against the same build:

- Chrome on Windows.
- Firefox and Playwright WebKit on WSL Ubuntu, from a copy of the client.

| Suite | Chrome 158.0.8127.108 | Firefox 156.0 | Playwright WebKit 26.6 |
| --- | ---: | ---: | ---: |
| Suggested coach in the production preview | 71/71 | 71/71 | 71/71 |
| Practice stage and responsiveness | 123/123 | 123/123 | 123/123 |
| Native typing flow | 106/106 | 91/91 | 91/91 |
| P3 regressions | 15/15 | 14 passed, 1 skipped | 14 passed, 1 skipped |
| Drill focus | 9/9 | 9/9 | 9/9 |
| Real and personal text | 1/1 | 1/1 | 1/1 |
| Focused practice | 3/3 | 3/3 | 3/3 |
| Historical pair scope | 1/1 | 1/1 | 1/1 |
| Observed repairs | 1/1 | 1/1 | 1/1 |
| Pair insights | 3/3 | 3/3 | 3/3 |
| Pattern insights | passed | passed | passed |
| Pair journeys | 12/12 | 11 passed, 1 skipped | 11 passed, 1 skipped |
| Experiment storage and rules | 11/11 | 11/11 | 11/11 |
| Experiment screens | 13/13 | 12 passed, 1 skipped | 12 passed, 1 skipped |
| Supplemental SDK proof (installed Chrome) | passed | — | — |

Firefox and WebKit run fewer checks because some checks are Chrome-only:
- the native typing flow's 15 Chrome-only checks;
- the Backspace and Delete input regression;
- the two 200% browser-zoom checks at 1440px.

The integration found three cross-browser defects, all fixed before this run:
1. **Experiment invalidation.** A tab that saved experiment data without listening for changes did not tell other open tabs. WebKit delivers no storage event in that case, so the save now always posts on the broadcast channel (`2215512`).
2. **Experiment card load.** Leaving Progress while the optional experiment card was loading left an unhandled rejection in Firefox. The rejection is now handled (`2dad61d`).
3. **Test navigation.** The experiment test navigated again before a link's own navigation had started. The test now waits for each followed link's page to load (`2dad61d`).

Physical devices, Safari on Apple hardware, operating-system input methods and manual screen-reader use still need separate evidence.

## Focused practice integration · 30 November 2026

On Windows at `c069073`, `npm run check` passed 269 client tests with seven existing skips, followed by TypeScript checking and the production build. Unit tests checked word exercises against the permitted practice banks and validated the saved target and passage count. Even clean, fully typed word drills supplied no coach evidence, ordinary pair timings or assessment calibration.

On Chrome 158.0.8127.38, all three focused-practice cases and all 104 native-flow checks passed against the production build on port 5366. Native keyboard input under an accelerated clock produced recurring mistakes in two General runs. The result and Progress links opened exercises for the words “the” and “kitchen” and the pair “he”. After each exercise, the reopened result and exported JSON matched the target and the text typed. **Keep practising** retained the target and duration. Progress showed two ordinary sessions and three targeted runs, and its pair timing table contained only the two General sessions.

“Kitchen” had a single matching passage. The app labelled the repetition and served the same passage on replay. The unsupported word “because” opened General with an explanation. Switching from word practice to General cleared the word target from the next saved result. The suite exercised the practice controls at a 320-pixel viewport. To repeat it after building, set `PLAYWRIGHT_MODULE` and `BROWSER_PORT` and run `node tests/browser/focused-practice.mjs` from `typing-app/client`. [Focused browser checks](../typing-app/client/tests/browser/focused-practice.mjs)

## Typing analytics integration · 30 November 2026

On Windows, the combined capture, letter, pair and correction changes at `5e297fc` passed `npm run check` with Node 24.21.0. The client suite passed 265 tests, skipped seven existing eligibility fixtures, and completed TypeScript checking and the Vite production build. All 88 focused tests covering capture, result rendering, pair and word analysis, saving and continuation passed.

| Chrome 158.0.8127.38 on port 5366 | Result |
| --- | --- |
| Production native typing | 97 browser assertions passed, 104/104 including harness checks |
| Production General, Suggested and manual Pair flows | 62/62 checks passed |
| Production history and input regressions | 11/11 cases passed |
| Pair inspector and Progress | Three cases passed, one development-server component case and two production Progress cases |
| Word and correction details | Chromium fixture passed keyboard disclosure, pagination and 320px layout |

Native keyboard input produced an adjacent reversal followed by two Backspaces. The immediate result, reopened result and Progress showed the same word outcome, one repair and its 45 ms recovery under the accelerated test clock. An injected save failure preserved the letter, word and pair views. Retrying enabled follow-up for the selected pair and refreshed the coach from saved evidence. Older timed results retained their measured letters and pair intervals. The older timed and fixed-length results both showed unavailable word tracking.

The production checks used isolated browser profiles. [Browser runner](../typing-app/client/tests/browser/README.md)

## Production browser regressions · 25 November 2026

On **25 November 2026**, a clean `npm ci` and `npm run check` on `8e92a86` passed TypeScript checking and the production build. Of 209 client tests, 202 passed and seven eligibility fixtures were skipped because the browser input model cannot represent those cases. The pinned WSL Python suite passed all 71 tests.

| Windows production preview | Suggested coach | Native typing flow | P3 regressions |
| --- | ---: | ---: | ---: |
| Chrome 157.0.8103.80 (Chromium) | 34/34 | 46/46 assertions, 49/49 including harness checks | 11/11 |
| Firefox 156.0 | 34/34 | — | 10 passed, 1 skipped |
| Playwright WebKit 26.6 | 34/34 | — | 10 passed, 1 skipped |

The coach checks type General, Suggested and manual Pair blocks. They verify that drills leave the Lab readout unchanged and that both a suggestion and a poor-fit fallback survive a reload. P3 covers the database upgrade and saved-history regressions. The skipped P3 case checks Chromium’s handling of an empty Backspace and end-of-text Delete. Native typing flow ran on Chromium only. [Production browser commands](../typing-app/client/tests/browser/README.md)

## Pre-push repair checks — 5 October 2026

The user requested repairs and a push to `main`. Publishing does not waive the retained screen-reader/AT, OS IME, Firefox/Safari, physical-device or browser-UI zoom release gates. This section supersedes earlier local approval for the reviewed revision; historical evidence below remains dated.

- **Keyboard recovery:** stopped text remains read-only while native Tab/Shift+Tab, selection and copying remain available. Existing input guards still reject edits. Regression tests exercise the actual key handler and stopped edit guards.
- **Serialized capacity:** the engine and validator share a 1MiB stored-result cap. Cached committed-summary UTF-8 sizes plus bounded active summary/metadata/chart checks enforce it at passage commits and expiry. The shipped-model overflow fixture now stops at **7,488 accepted characters / 165 commits**, retaining a **1,043,434-byte** diagnostic rather than producing an unsaveable completed result. An escaped-byte final partial also stops at expiry and preserves accepted evidence. Its **1,052,226-byte** diagnostic is deliberately export-only, not a stored/progress result; diagnostics are not truncated to fit the stored-result cap. Restart resets the byte cache. Permanent validation errors retain export and do not offer retry; transient storage failures remain retryable.
- **Legacy fallback:** redirects preserve safely encoded original duration/layout/practice intent. Destination parsers show the existing fallback reasons rather than silently accepting rewritten defaults.
- **Correction reference:** the existing instruction region names the first wrong character or extra-character correction, without adding another input bar or changing native/mirror geometry.
- **Stopped-state messaging:** an additional independent review found that subsequent paints could replace a flagged stopped run's partial-only warning with ordinary save messaging. The generic warning now excludes stopped runs; a regression covers repeated paints and native Tab handling.

Fresh `npm run check` passed **97 client tests**, TypeScript checking and the production build (`app-DRnCp6G3.js`). Fresh offline Python verification passed **21 tests**. Whitespace checks passed; no lint script is configured. Sixteen capacity cases include the unchanged eight normal-envelope fixtures (**95,621–545,079 bytes**) plus engine-generated byte-overflow regressions. Source/test hashes were unchanged across the package check.

The committed [browser script and runner instructions](../typing-app/client/tests/browser/README.md) passed **39/39 assertions**, with **no page errors**, on Chromium **155.0.8059.12** against the final production build. Coverage includes native 600+1-character safety-stop input, Tab/Shift+Tab recovery, keyboard diagnostic export/restart, retained partial-only warnings after interruption, selection/correction hints, Space passage transitions, all four duration selectors, a single saved 15s result, transient quota failure/export/retry and visible legacy fallbacks. Contexts are isolated. Deadlines use an accelerated clock; the script is explicitly invoked through the existing Playwright MCP runner, not part of `npm test` or automatic CI. An initial long native-input setup exceeded the ordinary action timeout; that one action now has an explicit 120s budget, without retries or sleeps, and the full final suite was rerun. Independent post-repair code review is **APPROVE** with zero unresolved findings, and architecture is **CLEAR** after the stopped-warning repair. No platform certification or new deployment health is claimed here.

## Integrated rolling-flow checks — 4 October 2026

Status: **verified local implementation / RELEASE GATES PENDING**. On 4 October the user explicitly chose local completion while retaining real screen-reader/platform checks as release gates. Local verification and independent code/architecture reviews pass within their scope. Final workflow/native status is recorded separately in the ledger and goal snapshots; this document does not claim workflow closure or a new deployment. Manual screen-reader/AT acceptance is still unproved, not reported as passed. The approved flow contract replaces Enter-driven, 60s-only new runs with one integrated native textarea/feedback mirror, space-driven passage commits and 15/30/60/120s sessions. Editing remains passage-local; previous/current/next context and a finite cyclic corpus keep the surface bounded. Historical results retain their original Enter/60s contract and remain isolated from flow/different-duration calibration, trends and retests.

| Evidence | Recorded result |
| --- | --- |
| Client integration | Fresh resumed CLI package and `--test-isolation=none` runs each passed the same 88 named tests; typecheck, production build and diff check passed; earlier runs reported eight file wrappers |
| Capacity | 14 tests passed; eight measured JSON fixtures ranged from 95,621 to 545,079 bytes, below 1MiB |
| Scoped browser | Chromium 155.0.8059.12: 107 assertions passed (60 original + 41 targeted repair + six post-guard production) |
| Python | 21 offline tests passed; bundled experiment unchanged |
| 4 October code/architecture re-review | Code APPROVE / architecture CLEAR for the accepted local-completion boundary; earlier R2/R3 findings and reviews remain historical evidence; not accessibility/public-release approval |
| Lint | Not configured; TypeScript checking and production build are configured static checks |

The fresh `resumed-cli-verification.txt` run reproduced `app-DL-4yx8D.js` and the previously reviewed `app.ts` SHA256. The 107 scoped browser assertions and 21 Python tests in the table are retained earlier evidence, **not** fresh reruns. Local evidence lives under `.omx/ultragoal/evidence/typing-flow/`; the scope decision and fresh CLI log do not certify manual platforms or deployment.

Capacity fixtures include 200 short-passage commits, real shuffled banks/drills, shortest passages, corrected input up to 6,000 attempts and a retest with one fresh passage remaining. Exceptional cap overflow must produce a frozen partial diagnostic, not a completed result or assessment trend entry. The October suite also checked manual-choice metadata and the former Recommended mode’s observation, support and score thresholds.

Local, ignored `.omx/ultragoal/evidence/typing-flow/REPORT.md` records the independent browser checks, script filenames, raw JSON and reproduction through the available Playwright `browser_run_code_unsafe` tool. It is not a committed, standalone E2E suite. Core tests cover native editing/focus/selection, Space transitions, composition/repeat diagnostics, response-cap diagnostic export, save failure/retry and narrow/CSS-zoom display. Recommended/Manual journeys verify the shared cadence, metadata, settings and compatible fresh-retest lineage. The real-clock run saved a 15,000ms result/chart endpoint after three native commits and a partial passage. Recommendation history is an engine-generated fixture, not a physical assessment or benchmark observation.

Local `REVIEW-REPAIR-REPORT.md` records 41 additional passing assertions on `app-CVGc3X1G.js`: direct General/Manual/Recommended settings and round trips, changed-layout lineage clearing, and strict corrupt-result rejection while valid results survive corrupt optional origins. Initial corrupt-origin/layout findings and the later assessment/from restart-guard finding remain preserved as resolved findings. `postguard-safe-report.md` records six passing production assertions on current `app-DL-4yx8D.js`: an ordinary assessment with a compatible `from` origin survives Restart and duration/layout changes without fabricated lineage or a populated origin comparison. Safe browser tools used trusted browser-native keyboard automation and an accelerated clock; this is not hardware, real-clock or AT evidence. The earlier denied probe did not execute; the subsequent safe-tool regression supplies this bounded post-guard evidence, not a full suite rerun.

An additional production-preview rerun passed 27 native/composition/display assertions. Its safety/save cases were interrupted while dist was rebuilt; the report retains those failed harness runs rather than relabelling them as passes. The original scoped safety/save assertions passed. Complementary leader checks cover all four duration selectors/lock/restart, invalid-duration fallback, five mixed flow/legacy history rows and isolated trend/legacy links. A 120s synthetic bulk-input stress run completed 200 passage commits with at most 59 viewport descendants; unsupported bulk input is bounded-DOM evidence, not physical typing or eligible timing evidence. Groups overlap and must not be added into a unique-scenario total.

`capacity-final.txt` preserves measured capacity evidence. `cleanup-report.md` records the independently approved cleanup plan and two app branch expansions; cleanup approval is separate from product re-review. The original AC1 manual screen-reader/AT acceptance gate remains incomplete. Local `at-availability.md` establishes no usable live named browser/screen-reader pair: installed Windows Narrator is not functional proof, and installed AT-SPI infrastructure is not a screen reader. Earlier blocked audits correctly recorded the then-unanswered clarification. The user subsequently replied **1** to the explicit local-completion option; the accepted ledger event at **2026-10-04T17:55:05.366Z** records that boundary. `local-scope-decision.md` preserves the exact choice and retained requirements. Local verification and independent reviews pass within their scope; final workflow/native status is recorded separately in the ledger and goal snapshots. Synthetic composition does not establish OS IME behavior; CSS 200% zoom does not prove browser-UI zoom. Firefox/WebKit, physical devices and a complete accessibility audit remain untested. Current code/architecture approval does not satisfy these acceptance gaps.

## Historical reviewed slice — 30 September 2026

The 30 September local-first slice had passing checks and a genuine trained artifact. Initial independent reviews returned REQUEST CHANGES / WATCH; their findings were repaired and preserved. Independent re-review on that date returned **APPROVE** from the code reviewer (35 product files) and **CLEAR** from the architect, with zero unresolved findings in that repaired slice. These reviews do **not** approve the current rolling-flow diff. This record is not public-release approval, competitor feature parity or proof that coaching improves typing.

## Reproduce the offline checks

After the [frontend setup](product.md#run-locally) and [Python environment setup](../ml/README.md#reproduce), run from the repository root:

```sh
npm --prefix typing-app/client run check
.venv/bin/python -m unittest discover -s ml/tests -v
```

Windows uses `.venv/Scripts/python.exe`. Run the [production build/preview commands](product.md#run-locally) for browser checks. Full genuine acquisition → audit → training → evaluation → export commands and scientific constraints are in the [ML reproduction guide](../ml/README.md); they are not CI jobs.

| Evidence | Recorded result |
| --- | --- |
| Environment | Node 24.21.0; Python 3.14.4; pinned dependency files |
| Client (30 September) | 49 tests passed; TypeScript checking and Vite production build passed |
| Python | 21 offline tests pass; compilation diagnostics pass |
| Python/browser parity | All 682 feature values, actual fitted estimator versus exported predictions at relative tolerance 1e-6, baseline predictions, eligibility and rolling-history advancement |
| CI configuration | Frontend tests/typecheck/build, including bundled parity; offline Python tests; no acquisition/training |

The table records the 30 September baseline, not the current flow test count. Parity fixtures are explicitly synthetic tests, never benchmark observations. Coverage included corrected/native edits, deadline boundaries, malformed artifacts, legacy/extended records, missing or incompatible retest origins, exhausted fresh passages and immutable prediction/history snapshots. See [client tests](../typing-app/client/tests), [Python tests](../ml/tests/test_pipeline.py) and the [CI workflow](../.github/workflows/check.yml).

## Public static demo deployment

Historical publication evidence — **30 September 2026**. No new rolling-flow deployment has been verified in this record.

The [public HTTPS demo](https://typeforge-alpha.vercel.app) is live on Vercel. Initial publication deployed GitHub `OwenC05/TypeForge` branch `main` at [commit `935894392ce227dacefe729283c6e2fb5137aa6d`](https://github.com/OwenC05/TypeForge/commit/935894392ce227dacefe729283c6e2fb5137aa6d). [Check TypeForge run 36740164209](https://github.com/OwenC05/TypeForge/actions/runs/36740164209) succeeded for that revision.

Initial Vercel production deployment `dpl_5g6dcVhZ23b5ZoitZwmMvF1YdZfK` reached **READY** for that exact SHA. This records the initial publication, not a claim that later documentation commits leave the current production SHA unchanged. The project is linked to GitHub production branch `main`; settings are Node 24, root `typing-app/client`, install `npm ci`, build `npm run build`, output `dist`, with no SPA catch-all rewrite.

Anonymous HTTPS requests returned **200** for home, `practice.html`, `results.html`, `progress.html` and `lab.html`. At publication, the served JavaScript was the reviewed `app-BNbtYIKA.js`; model/report artifacts were unchanged.

Independent production-browser smoke on 30 September 2026 passed **39/39 assertions** at **1440×1000** and **390×1000**: all five supported routes loaded without horizontal overflow; the labelled native input and model/baseline became ready; typing `the` and Restart worked; results/progress showed honest empty states; and Lab displayed 61.3 ms versus 67.6 ms, 151 participants and experimental limitations. There were zero console/page errors, failed requests or HTTP errors on supported routes/assets. Fresh anonymous contexts were closed after testing. Extensionless URLs return 404 as expected for this multi-page deployment; application navigation uses `.html` routes.

This was a smoke test, not a completed assessment, persistence/export/deletion test or physical-device/cross-browser certification. The fuller browser evidence below remains local-preview evidence. Raw smoke output and screenshots are local, ignored evidence under `.omx/deploy/`, not a published test suite. Static publication completes the demo-hosting portion only, not accounts/private sync, a transfer pilot, full accessibility/device certification or the broader public release.

## Historical local browser evidence — 30 September 2026

Scoped automation used **Chromium 155.0.8059.12**, a production preview and isolated browser contexts. The review-repair follow-up verified production bundle `app-BNbtYIKA.js`. Synthetic history and storage/artifact fault injection stayed in those contexts, separate from real benchmark data and user history.

- Native middle insertion/selection replacement, blocked paste, blur notice, restart, idle focus/empty Enter and the 60-second deadline pass. Three successive Enter submissions also pass with a real clock, without clock mocking.
- Assessment → saved/reloaded result → general practice → reopened fresh retest preserves its assessment origin and excludes every original passage, including the partial final prompt. Missing/deleted origins explain the new-assessment fallback.
- An active run keeps its original snapshot after cross-tab deletion. Restart reloads a fresh bounded calibration snapshot with input disabled during loading. After cross-tab deletion, the new practice run drops the deleted focus; a restarted retest whose origin was deleted explains the new-assessment fallback and saves no stale origin. Undeclared QWERTY opens zero calibration cursors. The temporary newest-ten summary bound is supported by source/unit checks, not inferred from browser behaviour alone.
- A separately seeded supported-focus case verifies baseline targeting, two-target/one-general cadence and saved focus/origin. Both predictors remain matched to later eligible observations; the candidate stays experimental.
- IndexedDB v1→v2 retains 122 original records, including corrupt/unindexable records; validation exposes a warning. Pagination returns 120 valid unique descending rows across the 100-row boundary. Quota failure preserves the result, export and retry; unavailable storage is labelled.
- Isolated response mutations cover missing/malformed models and missing/mismatched reports. Cold missing-model runs remain explicitly unavailable; warm missing-model runs use only an observed-history baseline, never an invented population default. Typing works and Lab withholds unavailable or mismatched metrics. Each missing/report mutation asserts it changed the exact bundled entry; no static artifact files were removed.
- A stored finite prediction with unrepresentable log mean 10000 is visibly skipped, not rendered as Infinity/NaN. All 123 records remain stored, including invalid/unindexable entries; 120 valid records still render. The real Lab shows the shipped versions, counts, baseline comparison and uncertainty.
- A loaded session works offline; the typing journey makes no prediction API or guest-keystroke upload request. Offline reload is not supported.
- Core layout checks at **1440×900** and **390×900** find no page-level horizontal overflow. Additional result/progress/Lab checks pass at **390×844**. The leader visually inspected populated results/progress at 1440px/390px and actual home/practice/Lab desktop/narrow captures; no page-level overflow was found.
- Scoped label/focus, timer semantics, reduced-motion and CSS `zoom:2` checks pass. Nine static solid-palette colour pairs reach at least 4.5:1 contrast; this is not a complete rendered-state accessibility audit.
- Static subpath smoke checks for `/TypeForge/index.html`, `practice.html`, `progress.html` and `lab.html` load expected headings/assets with no page errors or HTTP responses ≥400. This is local subpath evidence, separate from the public Vercel deployment above.

Those review-repair groups contained **10 restart, 7 storage, 12 focus, 16 journey, 30 core and 18 artifact/storage passing assertions**, plus the real-clock Enter regression. The earlier final-Lab group recorded 12 passes. Groups overlap; their sum is **not** a count of independent scenarios. Browser QA found and preserved the initial monotonic-clock Enter failure and, later, a stale deleted-origin Restart failure; repairs passed fresh regressions. Initial review findings and failed raw runs remain recorded rather than relabelled as passes.

To repeat the historical Enter checks, use the 30 September revision. For the current production build, run the coach, native typing and P3 suites. They use isolated browser profiles and an accelerated clock. [Browser runner instructions](../typing-app/client/tests/browser/README.md)

The original automation scripts and raw outputs live under **local, ignored** `.omx/ultragoal/evidence/browser/`; they use the Playwright MCP `browser_run_code_unsafe` tool and are not a standalone published npm test suite. Local `REPORT.md` and `REVIEW-REPAIR-REPORT.md` explain execution and preserve initial failures as well as successful reruns. This public document summarizes those results; it does not imply the ignored logs ship with the repository. [Home](https://github.com/OwenC05/TypeForge/blob/9b2a6605b3e9aa7c0c0e93d3c8b52bee7d0918d7/docs/screenshots/home-desktop.png), [practice](https://github.com/OwenC05/TypeForge/blob/9b2a6605b3e9aa7c0c0e93d3c8b52bee7d0918d7/docs/screenshots/practice-desktop.png) and [ML Lab](https://github.com/OwenC05/TypeForge/blob/9b2a6605b3e9aa7c0c0e93d3c8b52bee7d0918d7/docs/screenshots/ml-lab-desktop.png) screenshots remain historical 30 September captures, not rolling-flow screenshots.

## Genuine data and frozen result — 30 September 2026

Acquisition obtained **2,000 participants**, split before eligibility into 1,400 train / 300 validation / 300 test. Conservative eligibility retained **1,386 participants, 5,812 trials and 117,653 transitions**, including reserved prompts. Nonreserved train/validation/test coverage is respectively 936/193/198 participants and 65,777/13,585/13,555 transitions.

The preregistered primary test/nonreserved/warm slice contains **151 participants / 9,595 transitions**. Participant-macro MAE is **61.297886 ms** for Ridge and **67.552904 ms** for the validation-selected smoothed-pair baseline (k=1). The paired Ridge-minus-baseline difference is **−6.255018 ms**, with participant-bootstrap 95% interval **[−7.761162, −4.893577] ms**. Ranking is unavailable: no participant meets the pair-support thresholds. Secondary slices, exclusions and limitations remain visible in the [generated benchmark](../typing-app/client/src/generated/benchmark.json).

Cached preprocessing, unchanged frozen training and seeded evaluation reproduced the same canonical hashes; this was not a second model-selection round. [ML verification](../ml/VERIFICATION.md) records acquisition/reproduction evidence and limitations. Model `aalto-ridge-83f562c419d5` links to report `benchmark-92947653a001`.

| Canonical JSON SHA256 | Value |
| --- | --- |
| Source manifest | `3a756f95c07305c99179bbf1679639e9ec111d5c8e5aa2235df403bac404c30e` |
| Derived rows | `eceba5f18baa5701eee86299dd87443bd851205e775a29d969da617779a28c6c` |
| Frozen config | `83f562c419d5469f6da2888bc1608312947a4e20d67038e79759dee07aa90324` |
| Evaluation | `92947653a001eb99842695cbccbcc4b4ebb71e866b885115a15087f5fd79226e` |
| Model | `d0031abe000896fb8e2a110367bc0c045151213fafb348b431713cba3fef9e21` |

Actual file-byte SHA256 differs from canonical JSON hashing:

- [model.json](../typing-app/client/src/generated/model.json): `7ffce48105ac2dc9c9915d01f9277a7f4b7cfeca6d0377ce8d44a8d70536a836`
- [benchmark.json](../typing-app/client/src/generated/benchmark.json): `3774d21303ec1c56b4467a333d4a759e64b521417dc2d4e44e04f3793e7bcef3`

Raw/participant-level data stays ignored. The Aalto source requires **non-commercial use with attribution**; see the [source and license notes](../ml/README.md#source-and-acquisition). Public instrumentation lacks browser focus/composition/repeat flags; conservative correct-copy selection is not proof of equivalent measurement. These results establish neither TypeForge transfer nor causal typing improvement. The September version used the historical baseline to choose practice targets.

## Remaining gates and compatibility

- The November suites cover Chrome, Firefox and Playwright WebKit on Windows. Safari, physical devices, OS input methods, screen-reader interaction and human usability still need separate testing.
- The 30 September responsive result/progress automation used empty states; separate populated result/progress visual inspection passed, but a populated five-assessment trend did not receive equivalent visual certification. Historical artifact/report coverage used exact isolated response mutations, not separately built artifact-free apps; incompatible/exhausted and legacy-origin coverage was limited.
- Storage checks cover the tested upgrade/pagination boundary, not arbitrarily large databases or eviction durability.
- The practice trial still awaits a design decision. [Draft trial protocol](pilot/preregistration.md)
- P3 exercises the IndexedDB version 2→3 upgrade. Existing records stay in place and eligible assessment and General timings count as coach evidence. Earlier Suggested blocks remain readable and exportable. **Export before downgrading** to an app that opens an older database version.

New optional `settings.inputMode: 'flow-v1'` and separate manual-choice metadata retain schemaVersion/metricVersion 1. Absence of inputMode keeps the original Enter/60s contract; it is not rewritten into flow. Current comparisons require matching interaction, duration, keyboard declaration, language, corpus and metric/schema versions. Practice does not feed assessment calibration or headline trends; incompatible legacy retests become explained new assessments.

See the [roadmap](../PLAN.md) for broader release gates. The 30 September independent reviews passed and the static demo was published. Current checks, bounded post-guard browser regression and code/architecture re-review pass within their scope. The user-approved local-completion boundary retains the unproved manual AT/platform checks as release gates. Final workflow/native status is recorded separately in the ledger and goal snapshots. Accounts, cloud sync, the consented pilot and full public-release gates remain unfinished. Review reports remain local evidence, not a published browser-test suite or approval of those subsequent milestones.
