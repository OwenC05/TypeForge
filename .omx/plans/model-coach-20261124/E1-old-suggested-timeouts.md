# E1 · Keep PR #1's timed-out Suggested blocks out of coach evidence

Read `common.md` and `plan.md` (D13) in this folder first. Port **5348**.

## Why

PR #1 (live 19–25 Nov 2026, merged as `9b2a660` on `main`) ran Suggested as a finite plan of 12 General prompts under a 30-second cap.

- **How they were saved.** When time ran out, the finite adapter returned the engine's plain timed result: `finite-practice.ts` at `9b2a660`, `result()`: `if (engine.state === 'completed') return engine.result(completedAt);`. `finish()` in `app.ts` then saved it. The record has no `schemaId`, `practiceFocus` or `manualDrill`. At about 45 characters per sentence, 12 sentences need about 34 s even at 190 WPM, so this was the usual outcome.
- **The defect.** Today's coach excludes drills (D13), yet counts these drill sentences as General evidence.
- **The commitment.** PR #2's description promised a follow-up that excludes them. This is that follow-up.

## Rule

A saved result is an old Suggested block, and contributes no coach evidence, when both hold:

1. `mode === 'practice'`, and it has no `practiceFocus`, `manualDrill` or `schemaId`.
2. Its `sentences[].promptId` values, in saved order, form a non-empty prefix of one of PR #1's four plans. This includes a final unsubmitted sentence if the record keeps one.

IDs are `practice-NNN`. The source is `typing-app/client/src/coach-catalogue.json` at `9b2a660`, which PR #2 deleted.

| Plan | Prompt numbers, in order |
| --- | --- |
| `he` | 003 019 048 013 078 028 001 036 054 002 047 074 |
| `in` | 007 012 058 079 042 022 045 032 037 039 054 047 |
| `le` | 041 063 075 015 027 028 003 010 026 056 034 007 |
| `th` | 002 072 053 003 036 054 034 047 074 077 058 062 |

- **Where it goes.** Put the four sequences in `coach.ts` as a frozen constant with a one-line comment naming that source. Apply the rule where `coachSentences` already rejects drills.
- **Accepted false positives.** A General run matches only if its whole prompt sequence follows a plan, which is about 1 in 1,600 for two sentences. Single-sentence runs carry little or no evidence.
- **Unchanged.** Make no other behaviour change: no migration, no relabelling in history or Progress, and no export changes.

## Tests

- **Unit** (`tests/`):
  - **Excluded:**
    - a PR #1-style block of five sentences on the `he` plan, with valid pair data;
    - the full 12-entry `th` sequence.
  - **Still counted:**
    - the same five sentences reordered;
    - the same block with one ID off the plan;
    - a General run that starts on a plan's first prompt and then leaves the plan.
  - **Behaving as before:** assessments, Pair drills and new Suggested blocks. Add only cases not already covered.
- **Browser:**
  - In `tests/browser/coach-app.mjs`'s real phase, seed one PR #1-style block among saved General results. Assert something that proves it is excluded, for example the evidence or sentence count the app shows.
  - Run the real phase in Chromium, Firefox and WebKit.
  - Run `p3-regressions.mjs` in Chromium.
- **Build:** run `npm run check`.

## Scope and process

- **Owned paths:** `typing-app/client/src/coach.ts` and `typing-app/client/tests/**`. Everything else is read-only.
- **Do not touch:** `ml/**`, docs, generated files or `.omx/**`.
- **Asking:** no survey ask is needed. Ask me only if a fact in this brief proves wrong, for example if PR #1 records lack `promptId` or a sequence differs from the catalogue.
- **Finishing:**
  1. Commit on your branch (`fix(coach): ...`).
  2. Write `artifacts/E1.md`: what changed, test counts per browser, and anything surprising. Never commit it.
  3. Send `worker_done`.
