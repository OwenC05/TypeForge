# TypeForge design

## Purpose and surfaces

TypeForge opens on a focused passage. A typist should be able to choose what to practise, understand the result and follow a pair back into ordinary typing. Assessment has its own page. Progress holds journeys, the optional experiment and history. The Lab serves readers who want to inspect the models. [Product rules](docs/product.md) · [Original paper and ink direction](https://github.com/OwenC05/TypeForge/blob/9b2a6605b3e9aa7c0c0e93d3c8b52bee7d0918d7/docs/implementation/2026-11-15/direct-practice/direction.md)

## Paper, ink and type

Use the custom properties in `src/style.css`. The page is paper `#F3F0E8`, raised keys `#E9E5DB` and hover `#E1DCD0`. Ink `#17160F` carries primary text, graphite `#6F6A5F` and muted `#5E5A51` carry secondary text. Context `#8C877B` is for large background passage text. Rules use `#D5D0C4`. Cobalt `#2440C8` marks the caret and focus. Vermilion `#C2410C` and deep vermilion `#A3360A` identify errors or unsaved work. Shape, text or line style must communicate each state independently of colour.

Use system sans for instructions and local monospace for the passage, target glyphs and uppercase, letter-spaced micro labels. Keys have a 1px edge, 6px corners and a bottom shadow. Use the 8px spacing rhythm. The main column is at most 960px wide. Motion is optional and respects reduced motion. Keep assets local.

## The practice rail and stage

- The rail contains duration keys, practice kinds and the applicable text or pair control. It disappears during typing and returns at completion. **Add nothing inside the rail.** At 320px it occupies two rows. Durations sit above the practice kinds. The real-text key or pair picker uses the upper-right space. Keep the entire Suggested pair suffix visible, including when Word adds a fourth key.
- A pressed real-text key uses ink fill. Targeted drills disable the control and small screens hide the disabled key. Personal text opens from Why in a native dialog. Focus the editor, announce the normalised character and passage counts politely, and restore focus to the invoking control on close.
- Place the experiment notice immediately outside the rail. Show it only when a practice block or second check is due. Its compact phone version takes one line. The separate held-back warning offers a different pair or an explicit choice to continue.
- The countdown, stage label and Why share a row. The label identifies the actual exercise, focus or text kind, and duration. Keep a no-break space before each middle dot so a wrapped line starts with a word. Keep a number with its unit. A long Why explanation may cover the typing surface. Reserve its height to leave at least 8px above Restart and restore the passage on return to typing.
- The native textarea remains the input. Its aria-hidden mirror, previous line and preview share wrap metrics. Underline every occurrence of the target pair in Pair or issued Suggested. Word practice marks whole-word matches. Use a 2px solid underline with a 0.2em offset, ink for untyped targets, edge for correct targets and context for surrounding passages. An error takes precedence, with its wavy underline and expected glyph. The target also appears in the accessible passage description.
- The word warm-up occupies the normal active passage. Space advances to the first whole sentence. Keep the first-visit welcome, readiness explanation and timer outside the passage. Preallocate the Suggested key suffix and the welcome/activity area so an asynchronous read cannot move the active line.
- Keep one polite feedback slot below the passage. On phones its text uses the full width below the raised Restart key. Touch targets must be at least **44 × 44 CSS pixels** at 320px and 390px. Verify actual button rectangles, including the smaller recovery actions. The saved-result keyboard is the one exception. Its keys keep the keyboard's own layout, so a letter key on a phone is about 26–33 × 38px: above the 24px minimum, and **All keys and counts** lists the same figures without tapping a key. Long notices can extend or scroll below the active line.
- The first accepted character starts the timer. Tab restarts once per press. Shift+Tab, or Escape then Tab, leaves the passage. Settings lock during a run. An interruption explains the scoring consequence in the slot. Reserve live announcements for changes of state.

## Results

General and Assessment give speed and accuracy first. Pair, issued Suggested and word drills give the practised target first, in 48px mono on desktop and 36px on phones. Their speed and accuracy figures use 56px and 40px respectively. At 320px the figures sit above their captions. Keep the target visible when Again receives focus.

Pair readings use a filled dot for this drill, a diamond for the typist’s earlier ordinary timing and a hollow ring for the model expectation. The ruler is decorative. The labelled rows carry values, counts and missing-data explanations. Word results lead with observed first tries and repairs. A short run can have no qualifying finding. Only show claims the run supports.

The result inspector uses a mono label column, with the most relevant rows ahead of the full lists. Give a timing in milliseconds with its count and keep model estimates labelled. Put graduation above the first finding as a plain ink sentence. Save failures use a ruled notice with retry or export below it. Continuing practice keeps unsaved results available while the page remains open.

## Progress and journeys

Place a single activity line below the page heading. Lead the evidence ledger with Pairs, then show an eligible or active experiment card, Speed, Mistakes and Sessions. Group earlier journeys and long lists in labelled disclosures. Keep the full history reachable from the preview. Use day–month order on charts and in history, and local 24-hour time for saved sessions and experiment deadlines.

A journey card pairs the large mono glyph with an uppercase state label, a plain-language reading, evidence counts and one practice action. Show the hollow selection marker at Suggested’s estimate and filled daily markers at actual ordinary measurements. The dashed horizontal reference marks the expected time at the typist’s speed. **Below 20 later timings draw points only.** From 20, connect the observed points. Leave unmeasured days without a marker. Give the chart a text summary and a **Chart values** table with an **Estimate** row, dates, sample counts and ratios. Show the likely range alongside an evidenced change.

Suggested’s Why panel gives one current gap estimate. Where a journey reading exists, a separate sentence gives its state, timing count and Progress link. The full before-and-after comparison belongs on the journey card.

## Experiment

Give each step a single primary action. Show the matched pairs and the time commitment before opt-in. The first check uses ordinary unmarked text with one progress bar. Its accessible name is **Check progress** and its value describes the whole check. Leave both pair names off the bar. Pause keeps the saved opportunity to resume. A failed write leaves one recovery action.

Reveal the assignment only after the saved first check and an explicit **Flip the coin** action. Keep the revealed assignment across reloads. Two block marks and five day marks each have a count in text. Give due or late checks a local date and time. General stays available between checks.

The round result leads with the comparison in words. Centre the range bar on zero and label the slower and quicker directions. The slope chart directly labels both endpoints in milliseconds. The practised pair has a solid ink line and the held-back pair a dashed neutral line. Provide a values table. For two or more complete rounds, show one dot per round and a diamond for the average. Stack nearby dots vertically and keep round estimates available in a table. Six completed rounds are the earliest pooled verdict. Incomplete results explain the missing evidence.

## Lab and accessibility

The Lab starts with the personal evidence ledger, then the L5 prediction comparison. Keep the speed-band table readable with all five columns visible at 390px. At 320px its focusable scroll region keeps the speed labels pinned. Show the scrolling hint only when the columns need it. Keep the Ridge assessment benchmark behind a heading-level disclosure.

Use real buttons, links, labelled controls, headings, table captions and header cells. Keep focus visible in cobalt and in forced-colour modes. Suppress per-glyph and per-tick announcements. Use the navigation menu on narrow screens. Check for horizontal page overflow at 320px and real 200% browser zoom. A wrapped partly typed word can move in the mirror before it wraps in the native textarea, affecting click placement on that word. Physical keyboards, operating-system IMEs and assistive technology need hands-on verification. [Browser verification](docs/verification.md)
