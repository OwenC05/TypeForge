# E2 · Detect a physical QWERTY keyboard instead of asking for it

Read `common.md` and `plan.md` (D13, D14) in this folder first. Port **5349**.

## Why

Owen, 25 Nov 2026: "qwerty keyboard should be automatically detected or default. from a experience perspective having to select that is bad".

Today a run counts as QWERTY only if the typist finds and switches on the small `qwerty` key toggle on the practice page, which is off by default. An undeclared run:

- is flagged `unsupported-layout` (`engine.ts:366`);
- stays out of Progress trends;
- gets no Ridge predictions;
- cannot feed or start Suggested.

## Product rules (decided; D14)

1. **Nothing to select.**
   - Remove the toggle.
   - Stop writing the `qwerty` URL parameter in links the app creates, and stop saving or reading the remembered `qwerty` preference.
   - Old links and stored preferences that carry either must keep working; ignore the value.
2. **Each run detects its own keyboard from its keystrokes.**
   - A *letter keystroke* is a keydown in the typing input whose `key` is a single letter a–z in either case, with no Ctrl, Meta or Alt, and not composing.
   - The run is QWERTY when it has at least one letter keystroke and every letter keystroke's `code` is `Key` followed by that letter in upper case. Any other code (a different letter, empty, `Unidentified`) makes the run not QWERTY.
   - A letter that reaches the text without a qualifying keydown (insertText, autocorrect, dictation, on-screen keyboards) also makes the run not QWERTY. Paste is already handled; leave it as is.
   - Need no threshold. The rule says every letter was typed at its QWERTY position on a keyboard that reports positions, which is what the models assume. It accepts US, UK and international QWERTY, and it rejects AZERTY, Dvorak, Colemak, touch keyboards and QWERTZ. A QWERTZ run is rejected once a `y` or `z` is typed; one without either already placed every letter at its QWERTY position.
3. **Saved record.**
   - `settings.qwerty` records the run's detection. Keep the record shape: no new field and no migration.
   - A non-QWERTY run behaves as an undeclared run does today: it gets the `unsupported-layout` flag and no saved predictions, since `storage.ts:179` requires QWERTY for them.
   - Records saved before this change keep their declared value.
4. **Predictions.**
   - Ridge predictions keep freezing before each sentence, computed while the run has shown no non-QWERTY keystroke.
   - A run that ends non-QWERTY saves none.
   - When a run shows a non-QWERTY keystroke, the status line under the passage reads: **Timing predictions need a physical QWERTY keyboard.**
5. **Calibration, evidence and retests.**
   - Load calibration and evidence as for a QWERTY run; nothing waits for a declaration.
   - Start-time retest compatibility treats the new run as QWERTY.
   - A retest that ends non-QWERTY simply drops out of comparisons, as `profile.ts` already filters on `settings.qwerty`.
   - Key the in-session history on duration alone.
6. **Suggested.**
   - Remove the declaration gate.
   - When Suggested runs General, choose the reason in this order:
     1. the fit check has stopped;
     2. there is no saved evidence and the latest saved run was not QWERTY: **Your last run wasn't on a physical QWERTY keyboard, so Suggested can't use it. This block is general.**
     3. today's evidence reasons.
7. **Lab.** When the latest saved run was not QWERTY, add one line to "Your typing": **Your last run wasn't on a physical QWERTY keyboard, so it isn't used here.**
8. **Other copy.** Any remaining copy that tells people to declare a keyboard, such as the result page's flag text, must describe detection instead. Propose that wording in your survey.
9. **Docs.**
   - Rewrite the QWERTY sentence in `README.md` line 3, and `docs/product.md` line 32 and its Suggested evidence paragraph, to describe detection in one sentence.
   - Retake `docs/screenshots/practice-desktop.png` only if it shows the toggle.

## Process

1. **Survey, then one `ask`.** Read every path that uses the declaration: `app.ts` (lines 23, 38–41, 56, 172–183, 218, 256–293, 528–556, 602, 841–906, 926–940, 1110–1141), `engine.ts` (90, 169, 366), `storage.ts` (117–121, 179), `profile.ts`, `preferences.ts`, `TypingDrill.html` and the tests. Send me:
   - the change list per file;
   - how detection reaches the engine and the saved record;
   - how predictions, retests and the history key adapt;
   - proposed wording for rule 8;
   - the test plan.

   Then end your turn and wait for my reply.
2. **Implement** after I approve, then commit (`feat(practice): detect a physical QWERTY keyboard`).
3. **Before final verification**, merge `feature/daily-practice` into your branch if it has moved; E1 may have landed, and it touches the coach tests. Then:
   - Unit tests for the detector: match; mismatches for AZERTY (`KeyQ`→`a`), QWERTZ (`KeyZ`→`y`) and Dvorak; empty and `Unidentified` codes; a letter with no keydown; Shift and Caps Lock capitals; modifier keys ignored. Update the app, preferences and engine tests.
   - Browser: the coach real phase with native typing and no declaration, in Chromium, Firefox and WebKit.
   - Browser: a run with mismatched codes (synthetic keydowns) and a run typed by insertText. Both must save `qwerty: false`, get the flag and show the rule 6 and 7 lines.
   - Browser: typing-flow in Chromium, and P3 in all three.
   - `npm run check`.
4. **Screenshots for my review**, in `artifacts/E2/` (uncommitted), each at 1280 and 390 px wide:
   - the practice page;
   - Suggested with the keyboard reason;
   - the Lab line;
   - a non-QWERTY result page.
5. **Report.** Write `artifacts/E2.md` (uncommitted) with the changes, test counts per browser and anything surprising, then send `worker_done`.

## Scope

- **Owned:**
  - `typing-app/client/src/**` except `coach.ts` and `coach-model.ts`; ask if you need either;
  - `typing-app/client/tests/**`;
  - `typing-app/client/*.html`;
  - the QWERTY sentences in `README.md` and `docs/product.md`;
  - `docs/screenshots/practice-desktop.png`.
- **Read-only:** everything else, including `ml/**` and `.omx/**`.
